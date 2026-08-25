import { Suspense } from "react";
import { DataTable } from "@/components/data-table";
import { PortalLineChart } from "@/components/charts";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, MASTER } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";
import { idOfName, MULTI_PORTAL } from "@/lib/portals";

const PATH = "/portals";

type Row = {
  date: string;
  portal: string;
  deals_created: number;
  deals_won: number;
  deals_lost: number;
  revenue_won: number;
  pipeline_created: number;
};

const QUERY = (where: string, portalIn: string) => `
  SELECT FORMAT_DATE('%Y-%m-%d', date) date, portal,
         SUM(deals_created) deals_created, SUM(deals_won) deals_won,
         SUM(deals_lost) deals_lost, SUM(revenue_won) revenue_won,
         SUM(pipeline_created) pipeline_created
  FROM ${MASTER}
  WHERE ${where} AND ${portalIn}
  GROUP BY 1, 2 ORDER BY 1`;

export default async function Portals({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Portals" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [rows] = (await bq.query({
    query: QUERY(range.where, range.portalIn),
    params: range.params,
  })) as unknown as [Row[]];

  // Totals per portal, for the side-by-side comparison.
  const byPortal = new Map<string, Omit<Row, "date" | "portal">>();
  const buckets = new Map<string, Record<string, number | string>>();
  for (const r of rows) {
    const t = byPortal.get(r.portal) ?? {
      deals_created: 0,
      deals_won: 0,
      deals_lost: 0,
      revenue_won: 0,
      pipeline_created: 0,
    };
    t.deals_created += r.deals_created || 0;
    t.deals_won += r.deals_won || 0;
    t.deals_lost += r.deals_lost || 0;
    t.revenue_won += r.revenue_won || 0;
    t.pipeline_created += r.pipeline_created || 0;
    byPortal.set(r.portal, t);

    const b = range.bucketOf(r.date);
    const id = idOfName(r.portal);
    const row = buckets.get(b) ?? { date: b };
    row[id] = ((row[id] as number) || 0) + (r.revenue_won || 0);
    buckets.set(b, row);
  }

  const data = [...buckets.values()].map((d) => {
    const out: Record<string, number | string> = { date: d.date as string };
    for (const c of range.portals) out[c] = (d[c] as number) ?? 0;
    return out;
  });

  const table = [...byPortal.entries()].sort((a, b) => b[1].revenue_won - a[1].revenue_won);

  return (
    <div className="space-y-6">
      <PortalLineChart
        title="Revenue won by portal"
        data={data}
        unit="money"
        portals={range.portals}
      />
      <DataTable
        title="Portal comparison"
        note={
          MULTI_PORTAL ? undefined : (
            <>
              The first column carries the real <code>portal</code> values present in your
              dataset. If you sync more than one portal and want to compare them with their own
              name and color, copy those values into the <code>name</code> field in{" "}
              <code>lib/portals.ts</code>.
            </>
          )
        }
        columns={["Portal", "Deals created", "Won", "Lost", "Win rate", "Pipeline", "Revenue", "Average deal size"]}
        rows={table.map(([portal, t]) => [
          portal,
          num(t.deals_created),
          num(t.deals_won),
          num(t.deals_lost),
          pct(t.deals_won + t.deals_lost ? t.deals_won / (t.deals_won + t.deals_lost) : NaN),
          money(t.pipeline_created),
          money(t.revenue_won),
          money(t.deals_won ? t.revenue_won / t.deals_won : NaN),
        ])}
      />
    </div>
  );
}
