import { Suspense } from "react";
import { DataTable } from "@/components/data-table";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, DEALS } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";
import { MULTI_PORTAL } from "@/lib/portals";

// The raw detail: one row per deal, unaggregated.
//
// This is the view everyone who already has a CRM asks for, so they can slice it
// their own way: `v_deals` comes from the table Detrics syncs at the same grain as
// HubSpot, so any analysis you can run in the portal you can run here, plus the
// joins the portal will not let you do.
//
// The table shows the last 200 rows of the range. The point is not to read 200
// rows on screen, it is to show WHAT is available per deal to query with SQL.

const PATH = "/deals";
const LIMIT = 200;

type Row = {
  deal_id: string;
  deal_name: string | null;
  portal: string;
  pipeline: string | null;
  stage: string | null;
  owner: string | null;
  source: string | null;
  create_date: { value: string } | string | null;
  close_date: { value: string } | string | null;
  amount: number | null;
  days_to_close: number | null;
  is_won: boolean;
  is_open: boolean;
};

// The date that sorts and filters is the create date: it is the only one every deal
// has. Filtering by close date would hide exactly the open deals, which are the ones
// you want to look at.
const LIST = (portalIn: string) => `
  SELECT deal_id, deal_name, portal, pipeline, stage, owner, source,
         create_date, close_date, amount, days_to_close, is_won, is_open
  FROM ${DEALS}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}
  ORDER BY create_date DESC, amount DESC
  LIMIT ${LIMIT}`;

const SUMMARY = (portalIn: string) => `
  SELECT COUNT(*) deals,
         COUNTIF(is_open) open_deals,
         COUNTIF(is_won) won,
         COUNTIF(is_lost) lost,
         SUM(COALESCE(amount, 0)) pipeline,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue_won,
         AVG(IF(is_won, days_to_close, NULL)) avg_days
  FROM ${DEALS}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}`;

const d = (v: Row["create_date"]) =>
  v == null ? "–" : typeof v === "string" ? v.slice(0, 10) : v.value.slice(0, 10);

export default async function Deals({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Deals" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [[rowsRaw], [sumRaw]] = await Promise.all([
    bq.query({ query: LIST(range.portalIn), params: range.params }),
    bq.query({ query: SUMMARY(range.portalIn), params: range.params }),
  ]);
  const rows = rowsRaw as Row[];
  const s = (sumRaw[0] ?? {}) as {
    deals: number;
    open_deals: number;
    won: number;
    lost: number;
    pipeline: number;
    revenue_won: number;
    avg_days: number;
  };

  const closed = (s.won || 0) + (s.lost || 0);
  const kpis: Kpi[] = [
    { label: "Deals created", value: num(s.deals), tone: "neutral" },
    { label: "Open today", value: num(s.open_deals), tone: "neutral" },
    { label: "Pipeline generated", value: money(s.pipeline), tone: "neutral" },
    { label: "Revenue won", value: money(s.revenue_won), tone: "neutral" },
    { label: "Win rate", value: pct(closed ? (s.won || 0) / closed : NaN), tone: "neutral" },
    {
      label: "Average cycle",
      value: isFinite(s.avg_days) && s.avg_days ? Math.round(s.avg_days) + "d" : "–",
      tone: "neutral",
    },
  ];

  const state = (r: Row) => (r.is_open ? "Open" : r.is_won ? "Won" : "Lost");

  const columns = [
    "Deal",
    ...(MULTI_PORTAL ? ["Portal"] : []),
    "Stage",
    "Source",
    "Owner",
    "Created",
    "Closed",
    "Status",
    "Amount",
  ];

  const table = rows.map((r) => [
    r.deal_name ?? r.deal_id,
    ...(MULTI_PORTAL ? [r.portal] : []),
    r.stage ?? "–",
    r.source ?? "–",
    r.owner ?? "–",
    d(r.create_date),
    d(r.close_date),
    state(r),
    r.amount == null ? "–" : money(r.amount),
  ]);

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />
      <DataTable
        title={`Deals created in the period`}
        note={
          <>
            One row per deal, the same grain as HubSpot. Showing the{" "}
            <strong>{LIMIT}</strong> most recent of {num(s.deals)} in the range, sorted by create
            date. The date filter runs on the <strong>create date</strong>, not the close date, so
            open deals stay in view.
          </>
        }
        columns={columns}
        rows={table}
      />
      <RawFields />
    </div>
  );
}

/**
 * What fields the deal carries, beyond the ones that fit in the table.
 *
 * It lives on the page on purpose: the question that always comes up in a
 * technical evaluation is "can I get the raw deal with my own fields?", and the
 * clearest answer is to show the detail on screen instead of describing it.
 */
function RawFields() {
  const groups: { title: string; body: string }[] = [
    {
      title: "Identity and status",
      body: "deal_id · deal_name · pipeline · stage · owner · portal",
    },
    {
      title: "Dates",
      body: "create_date · close_date · won_date · days_to_close",
    },
    {
      title: "Money",
      body: "amount · amount_won · amount_lost · forecast_amount",
    },
    {
      title: "Origin",
      body: "source · source_detail · lost_reason",
    },
    {
      title: "Custom properties",
      body:
        "Anything you define in your portal travels as its own column. A utm_source " +
        "from a form arrives as one more column on the deal, so attribution is " +
        "resolved in SQL without exporting anything by hand.",
    },
    {
      title: "Associations",
      body:
        "Each deal s contacts come in three shapes: the primary one only, all of them " +
        "concatenated into one column, or one row per deal-contact pair. The first two " +
        "keep the one-row-per-deal grain; the third changes it on purpose, for when you " +
        "want to analyse at contact level.",
    },
  ];

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="text-base font-semibold">What else comes with each deal</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The table above shows the dashboard columns. In BigQuery the whole deal lands.
      </p>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <dt className="text-sm font-semibold">{g.title}</dt>
            <dd className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{g.body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
