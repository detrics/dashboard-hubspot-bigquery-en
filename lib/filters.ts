import { PORTALS, PORTAL_IDS, MULTI_PORTAL, portalById } from "./portals";

// The dashboard's date machinery: presets, custom range, comparison against the
// previous period or against the previous year, and automatic bucketing of the
// series. The categorical axis is the HubSpot portal.

export type SP = {
  days?: string;
  from?: string;
  to?: string;
  agg?: string;
  /** selected portals (slug ids), comma-separated. Absent = all. */
  pt?: string;
  /** comparison: "prev" (contiguous previous period) | "yoy" (same period, previous year) */
  pp?: string;
};

// SQL IN list. The values come from lib/portals.ts, which the repo owner edits,
// not the visitor: they are not user input. Quotes are escaped anyway.
const inList = (col: string, vals: readonly string[]) =>
  `${col} IN (${vals.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")})`;

const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

const shiftDays = (iso: string, days: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// -1 calendar year. If the day doesn't exist in the target year (Feb 29) JS
// overflows to Mar 1, which is acceptable for a comparison label.
const shiftYears = (iso: string, years: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
};

const daysInclusive = (from: string, to: string) =>
  Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (iso: string) => [+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10)] as const;

// "Jun 7–15" · "Jan 5 – Jun 9" · "Dec 28, 2024 – Jan 3, 2025".
// The year shows up only if the range crosses years or differs from the
// reference year.
function fmtRange(from: string, to: string, refYear: number) {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  const M = (m: number) => MONTHS[m - 1];
  if (y1 !== y2) return `${M(m1)} ${d1}, ${y1} – ${M(m2)} ${d2}, ${y2}`;
  const yr = y2 !== refYear ? `, ${y2}` : "";
  if (m1 === m2) return `${M(m2)} ${d1}–${d2}${yr}`;
  return `${M(m1)} ${d1} – ${M(m2)} ${d2}${yr}`;
}

export function parseRange(sp: SP) {
  const custom = isDate(sp.from) && isDate(sp.to);
  // Default 12 months: CRM sales cycles are long and a 90-day window leaves half
  // the deals out of the chart.
  const days = Number(sp.days) || 365;
  const agg: "q" | undefined = sp.agg === "q" ? "q" : undefined;
  const pp: "prev" | "yoy" = sp.pp === "yoy" ? "yoy" : "prev";

  // The URL carries slug ids; the SQL uses the real BigQuery `name` values.
  const portalsParam = sp.pt?.split(",").filter((x) => PORTAL_IDS.includes(x)) ?? [];
  const portals = portalsParam.length ? portalsParam : [...PORTAL_IDS];

  // Current window as concrete dates. The presets end YESTERDAY: today is
  // incomplete and it dirties both the series and the deltas.
  const today = new Date().toISOString().slice(0, 10);
  const curTo = custom ? sp.to! : shiftDays(today, -1);
  const curFrom = custom ? sp.from! : shiftDays(today, -days);
  const lenDays = daysInclusive(curFrom, curTo);

  const prevFrom = pp === "yoy" ? shiftYears(curFrom, -1) : shiftDays(curFrom, -lenDays);
  const prevTo = pp === "yoy" ? shiftYears(curTo, -1) : shiftDays(curFrom, -1);

  const baseParams: Record<string, string> = custom
    ? { from: sp.from!, to: sp.to! }
    : { days: String(days) };
  if (agg) baseParams.agg = "q";
  if (pp === "yoy") baseParams.pp = "yoy";
  if (portalsParam.length) baseParams.pt = portals.join(",");

  // Series bucket: quarter if asked for, or automatic based on range length
  // (>1 year → by year, >4 months → by month, otherwise daily).
  const bucketOf = (iso: string) => {
    if (agg === "q") return iso.slice(0, 4) + " Q" + Math.ceil(+iso.slice(5, 7) / 3);
    if (lenDays > 366) return iso.slice(0, 4);
    if (lenDays > 120) return iso.slice(0, 7);
    return iso;
  };

  return {
    custom,
    days,
    from: sp.from,
    to: sp.to,
    agg,
    pp,
    portals,
    allPortals: portalsParam.length === 0,
    lenDays,
    bucketOf,
    // The two queries (current and previous) use @from/@to with their own params.
    where: "date BETWEEN @from AND @to",
    params: { from: curFrom, to: curTo } as Record<string, string>,
    prevWhere: "date BETWEEN @from AND @to",
    prevParams: { from: prevFrom, to: prevTo } as Record<string, string>,
    /**
     * SQL fragment to filter by the selected portals.
     * With a single portal it filters nothing: the dashboard aggregates whatever
     * is in the dataset, which is what makes a fresh clone run unconfigured.
     */
    portalIn: MULTI_PORTAL
      ? inList(
          "portal",
          portals.map((id) => portalById(id)?.name ?? id)
        )
      : "TRUE",
    rangeLabel: custom ? `${sp.from} → ${sp.to}` : `last ${days} days`,
    /** Comparison-period text, e.g. "Jun 7–15, 2025". */
    compareLabel: fmtRange(prevFrom, prevTo, +curTo.slice(0, 4)),
    qs: "?" + new URLSearchParams(baseParams).toString(),
    /** qs with overrides: agg, portals, range (days) or comparison mode (pp). */
    qsWith(over: { agg?: boolean; portals?: string[]; days?: number; pp?: "prev" | "yoy" }) {
      const p = { ...baseParams };
      if (over.days !== undefined) {
        delete p.from;
        delete p.to;
        p.days = String(over.days);
      }
      if (over.agg !== undefined) {
        if (over.agg) p.agg = "q";
        else delete p.agg;
      }
      if (over.pp !== undefined) {
        if (over.pp === "yoy") p.pp = "yoy";
        else delete p.pp;
      }
      if (over.portals !== undefined) {
        if (over.portals.length && over.portals.length < PORTALS.length)
          p.pt = over.portals.join(",");
        else delete p.pt;
      }
      return "?" + new URLSearchParams(p).toString();
    },
  };
}

export type Range = ReturnType<typeof parseRange>;
