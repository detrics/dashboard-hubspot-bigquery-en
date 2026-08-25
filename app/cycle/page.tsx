import { Suspense } from "react";
import { CategoryBarChart, PortalLineChart } from "@/components/charts";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, DEALS } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { num } from "@/lib/format";
import { idOfName } from "@/lib/portals";

const PATH = "/cycle";

// The sales cycle is measured on WON deals: days between creation and close.
// This portal's stage labels are anonymization placeholders, so a funnel by stage
// would say nothing. The dates are real, and this comes from them.
type Bucket = { bucket: string; deals: number };
type Trend = { date: string; portal: string; avg_days: number; won: number };

const BUCKETS = `
  SELECT CASE
           WHEN days_to_close <= 7   THEN '0-7d'
           WHEN days_to_close <= 30  THEN '8-30d'
           WHEN days_to_close <= 60  THEN '31-60d'
           WHEN days_to_close <= 90  THEN '61-90d'
           WHEN days_to_close <= 180 THEN '91-180d'
           ELSE '180d+' END bucket,
         COUNT(*) deals
  FROM ${DEALS}
  WHERE is_won AND days_to_close IS NOT NULL
    AND close_date BETWEEN @from AND @to AND PORTAL_IN
  GROUP BY 1`;

const TREND = `
  SELECT FORMAT_DATE('%Y-%m-%d', close_date) date, portal,
         AVG(days_to_close) avg_days, COUNT(*) won
  FROM ${DEALS}
  WHERE is_won AND days_to_close IS NOT NULL
    AND close_date BETWEEN @from AND @to AND PORTAL_IN
  GROUP BY 1, 2 ORDER BY 1`;

// Explicit order: the buckets are ordinal, not alphabetical.
const ORDER = ["0-7d", "8-30d", "31-60d", "61-90d", "91-180d", "180d+"];

export default async function Cycle({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Sales cycle" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const sub = (q: string) => q.replace(/PORTAL_IN/g, range.portalIn);
  const [[buckets], [trend]] = await Promise.all([
    bq.query({ query: sub(BUCKETS), params: range.params }),
    bq.query({ query: sub(TREND), params: range.params }),
  ]);

  const bs = buckets as Bucket[];
  const ts = trend as Trend[];

  const totalWon = ts.reduce((t, r) => t + (r.won || 0), 0);
  const weighted = ts.reduce((t, r) => t + (r.avg_days || 0) * (r.won || 0), 0);
  const avgCycle = totalWon ? weighted / totalWon : NaN;

  const median = (() => {
    // Approximate median by bucket: good enough for a demo and avoids pulling 25k rows.
    const sorted = ORDER.map((b) => bs.find((x) => x.bucket === b)?.deals ?? 0);
    const total = sorted.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let i = 0; i < sorted.length; i++) {
      acc += sorted[i];
      if (acc >= total / 2) return ORDER[i];
    }
    return "–";
  })();

  const kpis: Kpi[] = [
    {
      label: "Average cycle",
      value: isFinite(avgCycle) ? Math.round(avgCycle) + " days" : "–",
      tone: "down-good",
    },
    { label: "Most frequent range", value: median, tone: "neutral" },
    { label: "Deals won", value: num(totalWon) },
    {
      label: "Closed in 30 days or less",
      value:
        bs.length && totalWon
          ? Math.round(
              (100 * (bs.filter((b) => b.bucket === "0-7d" || b.bucket === "8-30d").reduce((t, b) => t + b.deals, 0))) /
                bs.reduce((t, b) => t + b.deals, 0)
            ) + "%"
          : "–",
    },
  ];

  // Average-cycle series per portal.
  const agg = new Map<string, Record<string, { sum: number; n: number }>>();
  for (const r of ts) {
    const b = range.bucketOf(r.date);
    const id = idOfName(r.portal);
    const row = agg.get(b) ?? {};
    const cur = row[id] ?? { sum: 0, n: 0 };
    cur.sum += (r.avg_days || 0) * (r.won || 0);
    cur.n += r.won || 0;
    row[id] = cur;
    agg.set(b, row);
  }
  const data = [...agg.entries()].map(([date, row]) => {
    const out: Record<string, number | string> = { date };
    for (const c of range.portals) out[c] = row[c]?.n ? row[c].sum / row[c].n : 0;
    return out;
  });

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />
      <CategoryBarChart
        title="Deals won by time to close"
        unit="number"
        data={ORDER.map((b) => ({ name: b, value: bs.find((x) => x.bucket === b)?.deals ?? 0 }))}
      />
      <PortalLineChart
        title="Average cycle by portal"
        data={data}
        unit="days"
        portals={range.portals}
      />
    </div>
  );
}
