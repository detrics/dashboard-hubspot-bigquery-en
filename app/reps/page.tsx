import { Suspense } from "react";
import { CategoryBarChart } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, DEALS } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";

const PATH = "/reps";

type Row = {
  owner: string;
  portal: string;
  deals: number;
  won: number;
  lost: number;
  revenue: number;
  avg_days: number;
};

// v_deals already carries the pinned snapshot, so it can be aggregated directly here.
// The range filters on create_date: "deals this rep opened during the period".
const QUERY = (portalIn: string) => `
  SELECT owner, portal,
         COUNT(*) deals,
         COUNTIF(is_won) won,
         COUNTIF(is_lost) lost,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue,
         AVG(IF(is_won, days_to_close, NULL)) avg_days
  FROM ${DEALS}
  WHERE owner IS NOT NULL
    AND create_date BETWEEN @from AND @to
    AND ${portalIn}
  GROUP BY 1, 2
  ORDER BY revenue DESC`;

export default async function Reps({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Sales reps" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [rows] = (await bq.query({
    query: QUERY(range.portalIn),
    params: range.params,
  })) as unknown as [Row[]];

  const winRate = (r: Row) => (r.won + r.lost ? r.won / (r.won + r.lost) : NaN);

  return (
    <div className="space-y-6">
      <CategoryBarChart
        title="Revenue won by rep"
        unit="money"
        data={rows.slice(0, 12).map((r) => ({ name: r.owner, value: r.revenue || 0 }))}
      />
      <DataTable
        title="Detail by rep"
        columns={["Rep", "Portal", "Deals", "Won", "Lost", "Win rate", "Revenue", "Cycle"]}
        rows={rows.map((r) => [
          r.owner,
          r.portal,
          num(r.deals),
          num(r.won),
          num(r.lost),
          pct(winRate(r)),
          money(r.revenue || 0),
          r.avg_days == null ? "–" : Math.round(r.avg_days) + "d",
        ])}
      />
    </div>
  );
}
