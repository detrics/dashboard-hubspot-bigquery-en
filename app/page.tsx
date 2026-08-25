import { Suspense } from "react";
import { PortalLineChart, WonLostChart } from "@/components/charts";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, MASTER } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";
import { idOfName } from "@/lib/portals";

type Row = {
  date: string;
  /** The real value of the `portal` column; mapped to a slug id before reaching the chart. */
  portal: string;
  deals_created: number;
  deals_won: number;
  deals_lost: number;
  revenue_won: number;
  revenue_lost: number;
  pipeline_created: number;
};

const DAILY = (where: string, portalIn: string) => `
  SELECT FORMAT_DATE('%Y-%m-%d', date) date, portal,
         SUM(deals_created) deals_created, SUM(deals_won) deals_won, SUM(deals_lost) deals_lost,
         SUM(revenue_won) revenue_won, SUM(revenue_lost) revenue_lost,
         SUM(pipeline_created) pipeline_created
  FROM ${MASTER}
  WHERE ${where} AND ${portalIn}
  GROUP BY 1, 2 ORDER BY 1`;

const ZERO = {
  deals_created: 0,
  deals_won: 0,
  deals_lost: 0,
  revenue_won: 0,
  revenue_lost: 0,
  pipeline_created: 0,
};

const totalsOf = (rows: Row[]) =>
  rows.reduce(
    (t, r) => ({
      deals_created: t.deals_created + (r.deals_created || 0),
      deals_won: t.deals_won + (r.deals_won || 0),
      deals_lost: t.deals_lost + (r.deals_lost || 0),
      revenue_won: t.revenue_won + (r.revenue_won || 0),
      revenue_lost: t.revenue_lost + (r.revenue_lost || 0),
      pipeline_created: t.pipeline_created + (r.pipeline_created || 0),
    }),
    { ...ZERO }
  );

const delta = (cur: number, prev: number) => (prev ? (cur - prev) / prev : null);
const winRate = (t: ReturnType<typeof totalsOf>) =>
  t.deals_won + t.deals_lost ? t.deals_won / (t.deals_won + t.deals_lost) : NaN;

export default async function Home({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path="/" title="CRM · HubSpot" range={range}>
      <PortalFilter range={range} path="/" />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [[curRaw], [prevRaw]] = await Promise.all([
    bq.query({ query: DAILY(range.where, range.portalIn), params: range.params }),
    bq.query({ query: DAILY(range.prevWhere, range.portalIn), params: range.prevParams }),
  ]);
  const rows = curRaw as Row[];
  const t = totalsOf(rows);
  const p = totalsOf(prevRaw as Row[]);

  const avgDeal = t.deals_won ? t.revenue_won / t.deals_won : NaN;
  const prevAvgDeal = p.deals_won ? p.revenue_won / p.deals_won : NaN;

  const kpis: Kpi[] = [
    {
      label: "Revenue won",
      value: money(t.revenue_won),
      delta: delta(t.revenue_won, p.revenue_won),
    },
    { label: "Deals won", value: num(t.deals_won), delta: delta(t.deals_won, p.deals_won) },
    {
      label: "Win rate",
      value: pct(winRate(t)),
      delta: delta(winRate(t), winRate(p)),
    },
    {
      label: "Average deal size",
      value: money(avgDeal),
      delta: delta(avgDeal, prevAvgDeal),
    },
    {
      label: "Deals created",
      value: num(t.deals_created),
      delta: delta(t.deals_created, p.deals_created),
      tone: "neutral",
    },
    {
      label: "Pipeline created",
      value: money(t.pipeline_created),
      delta: delta(t.pipeline_created, p.pipeline_created),
      tone: "neutral",
    },
    {
      label: "Deals lost",
      value: num(t.deals_lost),
      delta: delta(t.deals_lost, p.deals_lost),
      tone: "down-good",
    },
    {
      label: "Revenue lost",
      value: money(t.revenue_lost),
      delta: delta(t.revenue_lost, p.revenue_lost),
      tone: "down-good",
    },
  ];

  // Series per portal, grouped into the bucket that matches the range length.
  const buckets = new Map<string, Record<string, number | string>>();
  const outcome = new Map<string, { date: string; won: number; lost: number }>();
  for (const r of rows) {
    const b = range.bucketOf(r.date);
    const id = idOfName(r.portal);

    const row = buckets.get(b) ?? { date: b };
    row[`${id}_revenue`] = ((row[`${id}_revenue`] as number) || 0) + (r.revenue_won || 0);
    row[`${id}_created`] = ((row[`${id}_created`] as number) || 0) + (r.deals_created || 0);
    buckets.set(b, row);

    const o = outcome.get(b) ?? { date: b, won: 0, lost: 0 };
    o.won += r.revenue_won || 0;
    o.lost += r.revenue_lost || 0;
    outcome.set(b, o);
  }

  const pick = (suffix: string) =>
    [...buckets.values()].map((d) => {
      const out: Record<string, number | string> = { date: d.date as string };
      for (const c of range.portals) out[c] = (d[`${c}_${suffix}`] as number) ?? 0;
      return out;
    });

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />
      <PortalLineChart
        title="Revenue won by portal"
        data={pick("revenue")}
        unit="money"
        portals={range.portals}
      />
      <WonLostChart title="Won vs lost" data={[...outcome.values()]} unit="money" />
      <PortalLineChart
        title="Deals created by portal"
        data={pick("created")}
        unit="number"
        portals={range.portals}
      />
    </div>
  );
}
