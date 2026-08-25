export const money = (v: number) =>
  !isFinite(v)
    ? "–"
    : v && Math.abs(v) < 10
      ? "$" + v.toFixed(2)
      : "$" + Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v || 0);

export const num = (v: number) =>
  isFinite(v)
    ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v || 0)
    : "–";

export const pct = (v: number) =>
  isFinite(v) ? (v * 100).toFixed(1) + "%" : "–";

export const ratio = (v: number) => (isFinite(v) ? v.toFixed(2) + "x" : "–");

/** One decimal. For Search Console average position and times in minutes. */
export const dec = (v: number, d = 1) => (isFinite(v) ? v.toFixed(d) : "–");

/** Seconds → "2m 30s". For GA4 engagement time. */
export const dur = (v: number) => {
  if (!isFinite(v) || v <= 0) return "–";
  const m = Math.floor(v / 60);
  const s = Math.round(v % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
};
