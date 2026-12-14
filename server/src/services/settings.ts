import type { Db } from '../lib/prisma.js';

export interface PlatformSettings {
  /** Student Pass price in Rupiah. */
  subscriptionPrice: number;
  subscriptionDays: number;
  /** Share of each premium note sale kept by BombaNotes (0..1). */
  commissionRate: number;
  minNotePrice: number;
  maxNotePrice: number;
}

export const DEFAULT_SETTINGS: PlatformSettings = {
  subscriptionPrice: 25_000,
  subscriptionDays: 30,
  commissionRate: 0.15,
  minNotePrice: 10_000,
  maxNotePrice: 500_000,
};

export async function getSettings(db: Pick<Db, 'platformSetting'>): Promise<PlatformSettings> {
  const rows = await db.platformSetting.findMany();
  const out: PlatformSettings = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key in out && typeof r.value === 'number') (out as unknown as Record<string, number>)[r.key] = r.value;
  }
  return out;
}

export function splitSale(amount: number, commissionRate: number) {
  const platformFee = Math.round(amount * commissionRate);
  return { platformFee, creatorEarning: amount - platformFee };
}
