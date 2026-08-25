import { Suspense } from "react";
import { CategoryBarChart } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, MASTER } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";

const PATH = "/sources";

type Row = {
  source: string;
  deals_created: number;
  deals_won: number;
  deals_lost: number;
  revenue_won: number;
  cost: number | null;
};

// The cost/CAC columns already exist in the model but come back NULL: they fill in
// once the ads branch lands. They are shown anyway so it is clear what is missing.
const QUERY = (where: string, portalIn: string) => `
  SELECT COALESCE(source, '(no source)') source,
         SUM(deals_created) deals_created,
         SUM(deals_won) deals_won,
         SUM(deals_lost) deals_lost,
         SUM(revenue_won) revenue_won,
         SUM(cost) cost
  FROM ${MASTER}
  WHERE ${where} AND ${portalIn}
  GROUP BY 1
  ORDER BY revenue_won DESC`;

export default async function Sources({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Sources" range={range}>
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

  const winRate = (r: Row) =>
    r.deals_won + r.deals_lost ? r.deals_won / (r.deals_won + r.deals_lost) : NaN;
  const cac = (r: Row) => (r.cost && r.deals_won ? r.cost / r.deals_won : NaN);

  return (
    <div className="space-y-6">
      <CategoryBarChart
        title="Revenue won by source"
        unit="money"
        data={rows.slice(0, 12).map((r) => ({ name: r.source, value: r.revenue_won || 0 }))}
      />
      <DataTable
        title="Detail by source"
        columns={["Source", "Deals created", "Won", "Win rate", "Revenue", "Spend", "CAC"]}
        rows={rows.map((r) => [
          r.source,
          num(r.deals_created),
          num(r.deals_won),
          pct(winRate(r)),
          money(r.revenue_won || 0),
          r.cost == null ? "–" : money(r.cost),
          isFinite(cac(r)) ? money(cac(r)) : "–",
        ])}
      />
      <p className="text-sm text-muted-foreground">
        Spend and CAC fill in once the paid media section lands. The source comes from the HubSpot
        field, so that is where the join with ad campaigns runs.
      </p>
    </div>
  );
}
