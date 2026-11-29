import type { EntrySide } from "@/lib/alerts";

/** Persisted buy/sell signal notice for the お知らせ feed. */
export type SignalNotice = {
  id: string;
  side: EntrySide;
  labelJa: "買い" | "売り";
  title: string;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  rewardR: number;
  strength: number;
  reasons: string[];
  /** Bar time (unix seconds). */
  at: number;
  /** When the notice landed in the feed (ms). */
  receivedAt: number;
  read: boolean;
};

export const NOTICE_STORAGE_KEY = "enmyaku.notices.v1";
export const NOTICE_MAX_ITEMS = 40;
