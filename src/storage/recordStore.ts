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
