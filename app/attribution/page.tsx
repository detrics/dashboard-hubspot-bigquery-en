import { Suspense } from "react";
import { SeriesLineChart } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, DEALS } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";

// Attribution with long sales cycles.
//
// The problem this page solves: when months pass between a deal being created
// and being closed, "July revenue" is ambiguous, and the two possible readings
// give very different numbers.
//
//   · By CLOSE date: what accounting says. Money that came in during July.
//   · By CREATION COHORT: what July's marketing generated, collected whenever.
//
// To compute cost per sale you have to use the second one, because ad spend also
// happens in the month of creation. Dividing July spend by revenue closed in July
// compares two different populations of deals.
//
// The trap with cohorts is MATURITY: a recent cohort always looks bad because its
// deals have not had time to close yet. The page marks that explicitly instead of
// letting someone read a drop where there isn't one.

const PATH = "/attribution";

type Cohort = {
  month: string;
  deals: number;
  pipeline: number;
  won: number;
  revenue: number;
  open_deals: number;
  cycle: number | null;
};

type Closed = { month: string; revenue: number };

type Source = {
  source: string;
  deals: number;
  won: number;
  revenue: number;
  cycle: number | null;
  p90: number | null;
  open_deals: number;
};

// Cohorts by month of CREATION: what that month's marketing generated, no matter
// when it was collected.
const COHORTS = (portalIn: string) => `
  SELECT FORMAT_DATE('%Y-%m', create_date) month,
         COUNT(*) deals,
         SUM(COALESCE(amount, 0)) pipeline,
         COUNTIF(is_won) won,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue,
         COUNTIF(is_open) open_deals,
         AVG(IF(is_won, days_to_close, NULL)) cycle
  FROM ${DEALS}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}
  GROUP BY 1 ORDER BY 1`;

// The other reading: revenue by month of CLOSE. This is what accounting sees.
const CLOSES = (portalIn: string) => `
  SELECT FORMAT_DATE('%Y-%m', COALESCE(won_date, close_date)) month,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue
  FROM ${DEALS}
  WHERE COALESCE(won_date, close_date) BETWEEN @from AND @to
    AND is_won AND ${portalIn}
  GROUP BY 1 ORDER BY 1`;

// By source, with the cycle. p90 matters more than the average: it tells you how
// long to wait before declaring a source dead.
const SOURCES = (portalIn: string) => `
  SELECT COALESCE(source, '(no source)') source,
         COUNT(*) deals,
         COUNTIF(is_won) won,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue,
         AVG(IF(is_won, days_to_close, NULL)) cycle,
         APPROX_QUANTILES(IF(is_won, days_to_close, NULL), 10)[SAFE_OFFSET(9)] p90,
         COUNTIF(is_open) open_deals
  FROM ${DEALS}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}
  GROUP BY 1 ORDER BY revenue DESC`;

const CYCLE = (portalIn: string) => `
  SELECT AVG(days_to_close) avg_days,
         APPROX_QUANTILES(days_to_close, 10)[SAFE_OFFSET(9)] p90,
         MAX(days_to_close) max_days,
         COUNTIF(days_to_close > 180) over_6m,
         COUNT(*) total
  FROM ${DEALS}
  WHERE is_won AND create_date BETWEEN @from AND @to AND ${portalIn}`;

const days = (v: number | null) =>
  v == null || !isFinite(v) ? "–" : Math.round(v) + "d";

export default async function Attribution({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Attribution and cohorts" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [[cohRaw], [cloRaw], [srcRaw], [cycRaw]] = await Promise.all([
    bq.query({ query: COHORTS(range.portalIn), params: range.params }),
    bq.query({ query: CLOSES(range.portalIn), params: range.params }),
    bq.query({ query: SOURCES(range.portalIn), params: range.params }),
    bq.query({ query: CYCLE(range.portalIn), params: range.params }),
  ]);

  const cohorts = cohRaw as Cohort[];
  const closes = cloRaw as Closed[];
  const sources = srcRaw as Source[];
  const c = (cycRaw[0] ?? {}) as {
    avg_days: number;
    p90: number;
    max_days: number;
    over_6m: number;
    total: number;
  };

  // A cohort counts as mature once more time has passed than the cycle p90: by
  // then 90% of what will close has closed. Before that its revenue is incomplete
  // and comparing it against an older one compares apples to oranges.
  const p90 = isFinite(c.p90) ? c.p90 : 90;
  const today = new Date();
  const ageDays = (month: string) => {
    const [y, m] = month.split("-").map(Number);
    // Measured from the end of the month, which is the most conservative case.
    const end = new Date(Date.UTC(y, m, 0));
    return Math.round((today.getTime() - end.getTime()) / 86400000);
  };
  const mature = (month: string) => ageDays(month) >= p90;
  const immature = cohorts.filter((r) => !mature(r.month)).length;

  const kpis: Kpi[] = [
    { label: "Average cycle", value: days(c.avg_days), tone: "neutral" },
    { label: "Cycle p90", value: days(c.p90), tone: "neutral" },
    { label: "Longest cycle", value: days(c.max_days), tone: "neutral" },
    {
      label: "Close after 6+ months",
      value: pct(c.total ? (c.over_6m || 0) / c.total : NaN),
      tone: "neutral",
    },
  ];

  // The two readings on the same month axis.
  const months = [
    ...new Set([...cohorts.map((r) => r.month), ...closes.map((r) => r.month)]),
  ].sort();
  const byClose = new Map(closes.map((r) => [r.month, r.revenue || 0]));
  const byCohort = new Map(cohorts.map((r) => [r.month, r.revenue || 0]));
  const series = months.map((m) => ({
    date: m,
    closed: byClose.get(m) ?? 0,
    cohort: byCohort.get(m) ?? 0,
  }));

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-base font-semibold">Why &ldquo;July revenue&rdquo; is two numbers</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          With a sales cycle averaging{" "}
          <strong className="text-foreground">{days(c.avg_days)}</strong>, and 10% of deals taking
          more than <strong className="text-foreground">{days(c.p90)}</strong>, the money that lands
          in a month was almost never generated by that month&rsquo;s marketing.
        </p>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm font-semibold">By close date</dt>
            <dd className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
              What accounting says: money that came in that month. Useful for cash flow,{" "}
              <strong className="text-foreground">not</strong> for judging a campaign.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold">By creation cohort</dt>
            <dd className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
              What that month&rsquo;s marketing generated, collected whenever. This is the reading
              to use for cost per sale, because the spend happened there too.
            </dd>
          </div>
        </dl>
      </section>

      <SeriesLineChart
        title="Revenue: closed in the month against generated by the month"
        data={series}
        unit="money"
        series={[
          { key: "closed", label: "By close date", color: "var(--chart-1)" },
          { key: "cohort", label: "By creation cohort", color: "var(--chart-2)" },
        ]}
      />

      <DataTable
        title="Cohorts by month of creation"
        note={
          <>
            Each row is the deals <strong>created</strong> that month, and the revenue they have
            closed <strong>to date</strong>.{" "}
            {immature > 0 ? (
              <>
                The <strong>{immature}</strong> cohorts marked <em>in progress</em> are less than{" "}
                {days(p90)} old, so they still have deals left to close: their revenue will rise
                and they cannot be compared against the mature ones.
              </>
            ) : (
              <>
                Every cohort in the range has passed the cycle p90, so they are comparable to each
                other.
              </>
            )}
          </>
        }
        columns={[
          "Cohort",
          "Status",
          "Deals",
          "Pipeline generated",
          "Won",
          "Open",
          "Revenue to date",
          "% of pipeline",
          "Cycle",
        ]}
        rows={cohorts.map((r) => [
          r.month,
          mature(r.month) ? "Mature" : "In progress",
          num(r.deals),
          money(r.pipeline || 0),
          num(r.won),
          num(r.open_deals),
          money(r.revenue || 0),
          pct(r.pipeline ? (r.revenue || 0) / r.pipeline : NaN),
          days(r.cycle),
        ])}
      />

      <DataTable
        title="Sources, with how long they take to close"
        note={
          <>
            The <strong>p90</strong> is the operational number: it tells you how long to wait
            before declaring a source dead. A source with a high p90 and many open deals looks weak
            today and may well not be.
          </>
        }
        columns={[
          "Source",
          "Deals created",
          "Won",
          "Win rate",
          "Revenue",
          "Avg. cycle",
          "Cycle p90",
          "Still open",
        ]}
        rows={sources.map((f) => [
          f.source,
          num(f.deals),
          num(f.won),
          pct(f.deals ? f.won / f.deals : NaN),
          money(f.revenue || 0),
          days(f.cycle),
          days(f.p90),
          num(f.open_deals),
        ])}
      />

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-base font-semibold">What is missing for cost per sale</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Everything above comes from the CRM. To close the loop you need ad spend against each
          cohort&rsquo;s <strong className="text-foreground">month of creation</strong>, and with
          that cost per sale is a division. The model already leaves the{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            cost
          </code>
          ,{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            clicks
          </code>{" "}
          and{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            impressions
          </code>{" "}
          columns waiting for that branch.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          The join key is the deal&rsquo;s origin. If your portal stores{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            utm_source
          </code>{" "}
          as a deal property, it reaches BigQuery as one more column and the join is resolved in
          SQL, without exporting anything by hand.
        </p>
      </section>
    </div>
  );
}
