import type { ChartDocument } from '../chart/types';
import { CHARTS_STORE, hasIndexedDb, openFretPulseDb } from './db';

const memoryFallback = new Map<string, ChartDocument>();

export async function saveChart(chart: ChartDocument): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.set(chart.id, chart);
    return;
  }
  const db = await openFretPulseDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHARTS_STORE, 'readwrite');
      tx.objectStore(CHARTS_STORE).put(chart);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save chart'));
    });
  } finally {
    db.close();
  }
}

export async function listSavedCharts(): Promise<ChartDocument[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).sort((a, b) =>
      b.meta.createdAt.localeCompare(a.meta.createdAt),
    );
  }
  const db = await openFretPulseDb();
  try {
    const list = await new Promise<ChartDocument[]>((resolve, reject) => {
      const tx = db.transaction(CHARTS_STORE, 'readonly');
      const req = tx.objectStore(CHARTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as ChartDocument[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to list charts'));
    });
    return list.sort((a, b) => b.meta.createdAt.localeCompare(a.meta.createdAt));
  } finally {
    db.close();
  }
}

export async function getChart(id: string): Promise<ChartDocument | null> {
  if (!hasIndexedDb()) {
    return memoryFallback.get(id) ?? null;
  }
  const db = await openFretPulseDb();
  try {
    return await new Promise<ChartDocument | null>((resolve, reject) => {
      const tx = db.transaction(CHARTS_STORE, 'readonly');
      const req = tx.objectStore(CHARTS_STORE).get(id);
      req.onsuccess = () => resolve((req.result as ChartDocument) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read chart'));
    });
  } finally {
    db.close();
  }
}

export async function deleteChart(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.delete(id);
    return;
  }
  const db = await openFretPulseDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHARTS_STORE, 'readwrite');
      tx.objectStore(CHARTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete chart'));
    });
  } finally {
    db.close();
  }
}
