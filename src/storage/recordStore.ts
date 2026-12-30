import { RECORDS_STORE, hasIndexedDb, openFretPulseDb } from './db';

export interface PracticeRecord {
  id: string;
  chartId: string;
  chartTitle: string;
  trackName: string;
  score: number;
  accuracyPct: number;
  maxCombo: number;
  speed: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
  durationSec: number;
  playedAt: string;
}

export interface ChartBestRecord {
  chartId: string;
  chartTitle: string;
  bestScore: number;
  bestAccuracyPct: number;
  bestCombo: number;
  playCount: number;
  totalDurationSec: number;
  lastPlayedAt: string;
}

const memoryRecords = new Map<string, PracticeRecord>();

export async function savePracticeRecord(record: PracticeRecord): Promise<void> {
  if (!hasIndexedDb()) {
    memoryRecords.set(record.id, record);
    return;
  }
  const db = await openFretPulseDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      tx.objectStore(RECORDS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save practice record'));
    });
  } finally {
    db.close();
  }
}

export async function listPracticeRecords(): Promise<PracticeRecord[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryRecords.values()).sort((a, b) =>
      b.playedAt.localeCompare(a.playedAt),
    );
  }
  const db = await openFretPulseDb();
  try {
    const list = await new Promise<PracticeRecord[]>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readonly');
      const req = tx.objectStore(RECORDS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as PracticeRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to list practice records'));
    });
    return list.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  } finally {
    db.close();
  }
}

export async function clearPracticeRecords(): Promise<void> {
  if (!hasIndexedDb()) {
    memoryRecords.clear();
    return;
  }
  const db = await openFretPulseDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      tx.objectStore(RECORDS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear practice records'));
    });
  } finally {
    db.close();
  }
}

export function computeChartBests(records: readonly PracticeRecord[]): ChartBestRecord[] {
  const map = new Map<string, ChartBestRecord>();

  for (const r of records) {
    const key = r.chartTitle;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, {
        chartId: r.chartId,
        chartTitle: r.chartTitle,
        bestScore: r.score,
        bestAccuracyPct: r.accuracyPct,
        bestCombo: r.maxCombo,
        playCount: 1,
        totalDurationSec: r.durationSec,
        lastPlayedAt: r.playedAt,
      });
    } else {
      prev.bestScore = Math.max(prev.bestScore, r.score);
      prev.bestAccuracyPct = Math.max(prev.bestAccuracyPct, r.accuracyPct);
      prev.bestCombo = Math.max(prev.bestCombo, r.maxCombo);
      prev.playCount += 1;
      prev.totalDurationSec += r.durationSec;
      if (r.playedAt > prev.lastPlayedAt) prev.lastPlayedAt = r.playedAt;
    }
  }

  return Array.from(map.values()).sort((a, b) => b.bestScore - a.bestScore);
}

export interface PracticeDayBucket {
  dateKey: string;
  label: string;
  minutes: number;
  sessions: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface PracticeStreakStats {
  currentStreak: number;
  bestStreak: number;
  todayMinutes: number;
  totalDaysActive: number;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function aggregateRecordsByDay(
  records: readonly PracticeRecord[],
): Map<string, { durationSec: number; sessions: number }> {
  const map = new Map<string, { durationSec: number; sessions: number }>();
  for (const r of records) {
    const dt = new Date(r.playedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(dt);
    const prev = map.get(key) ?? { durationSec: 0, sessions: 0 };
    prev.durationSec += Math.max(0, r.durationSec);
    prev.sessions += 1;
    map.set(key, prev);
  }
  return map;
}

function minutesToHeatLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0;
  if (minutes < 5) return 1;
  if (minutes < 15) return 2;
  if (minutes < 30) return 3;
  return 4;
}

export function computePracticeHeatmap(
  records: readonly PracticeRecord[],
  days = 28,
  now: Date = new Date(),
): PracticeDayBucket[] {
  const safeDays = Math.max(7, Math.min(84, Math.round(days)));
  const byDay = aggregateRecordsByDay(records);
  const buckets: PracticeDayBucket[] = [];

  for (let offset = safeDays - 1; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = toLocalDateKey(d);
    const entry = byDay.get(key);
    const minutes = entry ? Math.round((entry.durationSec / 60) * 10) / 10 : 0;
    buckets.push({
      dateKey: key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      minutes,
      sessions: entry?.sessions ?? 0,
      level: minutesToHeatLevel(minutes),
    });
  }

  return buckets;
}

export function computePracticeStreak(
  records: readonly PracticeRecord[],
  now: Date = new Date(),
): PracticeStreakStats {
  const byDay = aggregateRecordsByDay(records);
  const activeKeys = Array.from(byDay.keys()).sort();
  const todayKey = toLocalDateKey(now);
  const todayEntry = byDay.get(todayKey);
  const todayMinutes = todayEntry ? Math.round((todayEntry.durationSec / 60) * 10) / 10 : 0;

  if (activeKeys.length === 0) {
    return {
      currentStreak: 0,
      bestStreak: 0,
      todayMinutes: 0,
      totalDaysActive: 0,
    };
  }

  // Current streak walks backwards from today (or yesterday if today hasn't been practiced yet)
  let currentStreak = 0;
  const startOffset = byDay.has(todayKey) ? 0 : 1;
  for (let i = startOffset; i < 3650; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (byDay.has(toLocalDateKey(d))) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  // Best streak over all recorded local dates
  let bestStreak = 1;
  let run = 1;
  for (let i = 1; i < activeKeys.length; i += 1) {
    const prevParts = activeKeys[i - 1].split('-').map(Number);
    const curParts = activeKeys[i].split('-').map(Number);
    const prevMs = new Date(prevParts[0], prevParts[1] - 1, prevParts[2]).getTime();
    const curMs = new Date(curParts[0], curParts[1] - 1, curParts[2]).getTime();
    const diffDays = Math.round((curMs - prevMs) / 86400000);
    if (diffDays === 1) {
      run += 1;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 1;
    }
  }

  return {
    currentStreak,
    bestStreak: Math.max(bestStreak, currentStreak),
    todayMinutes,
    totalDaysActive: activeKeys.length,
  };
}
