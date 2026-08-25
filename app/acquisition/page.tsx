import { Suspense } from "react";
import { DualMetricChart } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, FUNNEL } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num } from "@/lib/format";

// Cost of acquisition: ad spend against CRM results.
//
// This is the only page that crosses the two sources. It reads `master_funnel`,
// which joins the two sides at DATE grain and nothing finer, because that is the
// only grain they share (see sql/funnel.sql).
//
// Everything here is BLENDED: the denominator is ALL deals, not only the ones
// that came from ads. Without `utm_campaign` on the deal there is no way to know
// which came from where, and pretending otherwise would be inventing attribution.
// The page says so on screen instead of letting someone quote the number as if it
// were a paid CPA.

const PATH = "/acquisition";

type Row = {
  date: string;
  deals_created: number | null;
  deals_won: number | null;
  revenue_won: number | null;
  spend: number | null;
  platform_conversions: number | null;
};

const SERIES = `
  SELECT FORMAT_DATE('%Y-%m-%d', date) date,
         deals_created, deals_won, revenue_won, spend, platform_conversions
  FROM ${FUNNEL}
  WHERE date BETWEEN @from AND @to
  ORDER BY date`;

const n = (v: number | null | undefined) => v ?? 0;

export default async function Acquisition({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Cost of acquisition" range={range}>
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [[curRaw], [prevRaw]] = await Promise.all([
    bq.query({ query: SERIES, params: range.params }),
    bq.query({ query: SERIES, params: range.prevParams }),
  ]);

  const totals = (rows: Row[]) =>
    rows.reduce(
      (t, r) => ({
        leads: t.leads + n(r.deals_created),
        sales: t.sales + n(r.deals_won),
        revenue: t.revenue + n(r.revenue_won),
        spend: t.spend + n(r.spend),
        conv: t.conv + n(r.platform_conversions),
        // Days with reported spend. This is what tells you whether the comparison
        // period has ad coverage at all.
        adDays: t.adDays + (r.spend == null ? 0 : 1),
      }),
      { leads: 0, sales: 0, revenue: 0, spend: 0, conv: 0, adDays: 0 }
    );

  const rows = curRaw as Row[];
  const t = totals(rows);
  const p = totals(prevRaw as Row[]);

  const cpl = (x: typeof t) => (x.leads ? x.spend / x.leads : NaN);
  const cpa = (x: typeof t) => (x.sales ? x.spend / x.sales : NaN);
  const delta = (cur: number, prev: number) =>
    isFinite(cur) && isFinite(prev) && prev ? (cur - prev) / prev : null;

  // The sources almost never start on the same day: the normal case is connecting
  // ads long after the CRM. When the previous period has much less ad coverage
  // than the current one, the change measures the day data started rather than an
  // improvement, so it isn't shown. A "+8,591%" is worse than showing nothing: it
  // looks like a result.
  const adsComparable = p.adDays >= t.adDays * 0.5;
  const dAds = (cur: number, prev: number) => (adsComparable ? delta(cur, prev) : null);

  const kpis: Kpi[] = [
    {
      label: "Ad spend",
      value: money(t.spend),
      delta: dAds(t.spend, p.spend),
      tone: "neutral",
    },
    { label: "Deals created", value: num(t.leads), delta: delta(t.leads, p.leads) },
    { label: "Deals won", value: num(t.sales), delta: delta(t.sales, p.sales) },
    // Bringing cost down is good, so the arrow is inverted.
    { label: "Blended CPL", value: money(cpl(t)), delta: dAds(cpl(t), cpl(p)), tone: "down-good" },
    { label: "Blended CPA", value: money(cpa(t)), delta: dAds(cpa(t), cpa(p)), tone: "down-good" },
    { label: "Revenue won", value: money(t.revenue), delta: delta(t.revenue, p.revenue) },
  ];

  // Series grouped into the bucket that matches the range length.
  const buckets = new Map<
    string,
    { date: string; spend: number; leads: number; sales: number; conv: number }
  >();
  for (const r of rows) {
    const b = range.bucketOf(r.date);
    const acc = buckets.get(b) ?? { date: b, spend: 0, leads: 0, sales: 0, conv: 0 };
    acc.spend += n(r.spend);
    acc.leads += n(r.deals_created);
    acc.sales += n(r.deals_won);
    acc.conv += n(r.platform_conversions);
    buckets.set(b, acc);
  }
  const series = [...buckets.values()];

  const table = series
    .slice()
    .reverse()
    .map((b) => [
      b.date,
      money(b.spend),
      num(b.leads),
      num(b.sales),
      b.leads ? money(b.spend / b.leads) : "–",
      b.sales ? money(b.spend / b.sales) : "–",
    ]);

  const ratio = t.leads ? t.conv / t.leads : NaN;

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />

      {!adsComparable && (
        <p className="rounded-lg border bg-card px-4 py-3 text-sm leading-relaxed text-muted-foreground">
          Spend metrics are shown{" "}
          <strong className="text-foreground">without a change figure</strong>: the comparison
          period has {num(p.adDays)} days of ad data against {num(t.adDays)} in the current one. The
          difference would measure when data started, not an improvement. CRM metrics are still
          compared, because their history is longer.
        </p>
      )}

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-base font-semibold">What &laquo;blended&raquo; means here</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          The CRM and the ad platforms share no key at all, so these numbers cross the two sides{" "}
          <strong className="text-foreground">by date and nothing else</strong>. The denominator is
          every deal in the period, wherever it came from: organic, referral and word-of-mouth
          included.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          It is the standard reading when there is no campaign-level attribution, and it works for
          reading the trend. <strong className="text-foreground">It is not the paid CPA.</strong> To
          separate that out, the deal has to carry its source campaign; with that, the join stops
          being date-only.
        </p>
      </section>

      <DualMetricChart
        title="Spend against deals created"
        data={series as unknown as Record<string, number | string>[]}
        left={{ key: "spend", label: "Spend", unit: "money", color: "var(--chart-1)" }}
        right={{ key: "leads", label: "Deals created", unit: "number", color: "var(--chart-2)" }}
      />

      <DataTable
        title="Cost by period"
        note={
          <>
            A period&rsquo;s CPA divides that period&rsquo;s spend by the deals <strong>closed</strong>{" "}
            in it, most of which were created earlier. With long sales cycles it runs out of phase:
            the creation-cohort reading is under <strong>Attribution</strong>.
          </>
        }
        columns={["Period", "Spend", "Deals created", "Deals won", "CPL", "CPA"]}
        rows={table}
      />

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-base font-semibold">Platform conversions against CRM deals</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-sm text-muted-foreground">Conversions reported by the platforms</p>
            <p className="font-mono text-2xl font-bold tabular-nums">{num(t.conv)}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Deals that reached the CRM</p>
            <p className="font-mono text-2xl font-bold tabular-nums">{num(t.leads)}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Difference</p>
            <p className="font-mono text-2xl font-bold tabular-nums">
              {isFinite(ratio) ? ratio.toFixed(1) + "×" : "–"}
            </p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          The two figures measure different things, which is why they never match. Each platform
          counts with its own attribution window and its own event, and claims the conversion if it
          touched the user at any point. The CRM counts opportunities a human entered.{" "}
          <strong className="text-foreground">
            No single tool can show you this comparison on its own
          </strong>
          : it takes having both sources in the same database.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          In this demo the gap is enormous because the ad accounts and the CRM portals are different
          companies within the anonymized dataset. On your own data the difference is real, and
          usually bigger than people expect.
        </p>
      </section>
    </div>
  );
}
