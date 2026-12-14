/**
 * Soft ceiling for 固定仮損益 history (server + localStorage).
 * Large enough that Asia/Tokyo day cells / 合計 do not silently rewrite
 * when new freezes arrive. Former MAX=60 sliding window caused day-net drift.
 */
export const FIXED_PNL_HISTORY_MAX = 500;
