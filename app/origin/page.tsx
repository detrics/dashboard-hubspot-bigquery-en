import { Suspense } from "react";
import { DataTable } from "@/components/data-table";
import { KpiGrid, type Kpi } from "@/components/kpi";
import { Shell, PortalFilter } from "@/components/shell";
import { ContentSkeleton } from "@/components/skeleton";
import { bq, ORIGIN } from "@/lib/bq";
import { parseRange, type Range, type SP } from "@/lib/filters";
import { money, num, pct } from "@/lib/format";

// The raw deal with its associated contact.
//
// It answers the question every technical CRM evaluation asks: "can I get the
// deal unaggregated, with my own fields and its associations?". Showing it on
// screen is more convincing than asserting it.
//
// ABOUT THIS DATASET: the association resolves (every deal carries its
// contact_id and the one-row-per-deal grain holds), but the contact's personal
// fields (email, name, job title) come back empty because the demo workspace is
// anonymized. The page says so instead of showing a column of dashes. Against a
// real portal those fields land populated.

const PATH = "/origin";
const LIMIT = 100;

type Row = {
  deal_id: string;
  deal_name: string | null;
  stage: string | null;
  contact_id: string | null;
  contacts_count: number | null;
  contact_source: string | null;
  coupon_code: string | null;
  create_date: { value: string } | string | null;
  amount: number | null;
  is_won: boolean;
};

type BySource = {
  source: string;
  deals: number;
  won: number;
  revenue: number;
};

const SUMMARY = (portalIn: string) => `
  SELECT COUNT(*) rows_total,
         COUNT(DISTINCT deal_id) deals,
         COUNTIF(contact_id IS NOT NULL) with_contact,
         SUM(contacts_count) contacts_linked,
         COUNTIF(coupon_code IS NOT NULL) with_custom,
         COUNT(DISTINCT coupon_code) custom_values,
         MIN(create_date) first_date,
         MAX(create_date) last_date
  FROM ${ORIGIN}
  WHERE ${portalIn}`;

const BY_SOURCE = (portalIn: string) => `
  SELECT COALESCE(contact_source, '(no source)') source,
         COUNT(*) deals,
         COUNTIF(is_won) won,
         SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) revenue
  FROM ${ORIGIN}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}
  GROUP BY 1 ORDER BY revenue DESC`;

const WITH_CUSTOM = (portalIn: string) => `
  SELECT deal_name, stage, coupon_code, create_date, amount
  FROM ${ORIGIN}
  WHERE coupon_code IS NOT NULL AND ${portalIn}
  ORDER BY create_date DESC
  LIMIT 8`;

const DETAIL = (portalIn: string) => `
  SELECT deal_id, deal_name, stage, contact_id, contacts_count, contact_source,
         coupon_code, create_date, amount, is_won
  FROM ${ORIGIN}
  WHERE create_date BETWEEN @from AND @to AND ${portalIn}
  ORDER BY create_date DESC, amount DESC
  LIMIT ${LIMIT}`;

export default async function Origin({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="Origin and associations" range={range}>
      <PortalFilter range={range} path={PATH} />
      <Suspense key={range.qs} fallback={<ContentSkeleton />}>
        <Content range={range} />
      </Suspense>
    </Shell>
  );
}

async function Content({ range }: { range: Range }) {
  const [[sumRaw], [sourcesRaw], [rowsRaw], [customRaw]] = await Promise.all([
    bq.query({ query: SUMMARY(range.portalIn) }),
    bq.query({ query: BY_SOURCE(range.portalIn), params: range.params }),
    bq.query({ query: DETAIL(range.portalIn), params: range.params }),
    bq.query({ query: WITH_CUSTOM(range.portalIn) }),
  ]);

  const s = (sumRaw[0] ?? {}) as {
    rows_total: number;
    deals: number;
    with_contact: number;
    contacts_linked: number;
    with_custom: number;
    custom_values: number;
    first_date: { value: string } | string | null;
    last_date: { value: string } | string | null;
  };
  const sources = sourcesRaw as BySource[];
  const rows = rowsRaw as Row[];
  const withCustom = customRaw as {
    deal_name: string | null;
    stage: string | null;
    coupon_code: string | null;
    create_date: { value: string } | string | null;
    amount: number | null;
  }[];

  const d = (v: typeof s.first_date) =>
    v == null ? "–" : typeof v === "string" ? v.slice(0, 10) : v.value.slice(0, 10);

  const years =
    s.first_date && s.last_date
      ? Math.round((Date.parse(d(s.last_date)) - Date.parse(d(s.first_date))) / 31557600000)
      : 0;

  const kpis: Kpi[] = [
    { label: "Rows", value: num(s.rows_total), tone: "neutral" },
    { label: "Distinct deals", value: num(s.deals), tone: "neutral" },
    {
      label: "With a linked contact",
      value: pct(s.deals ? (s.with_contact || 0) / s.deals : NaN),
      tone: "neutral",
    },
    { label: "Contacts linked", value: num(s.contacts_linked), tone: "neutral" },
    { label: "Years of history", value: String(years), tone: "neutral" },
    { label: "Since", value: d(s.first_date), tone: "neutral" },
  ];

  return (
    <div className="space-y-6">
      <KpiGrid items={kpis} />

      <DataTable
        title="Deals by origin"
        columns={["Origin", "Deals", "Won", "Win rate", "Revenue"]}
        rows={sources.map((f) => [
          f.source,
          num(f.deals),
          num(f.won),
          pct(f.deals ? f.won / f.deals : NaN),
          money(f.revenue || 0),
        ])}
      />

      <DataTable
        title="The raw deal"
        note={
          <>
            The <strong>{LIMIT}</strong> most recent. Each row is a deal with the id of its linked
            contact. This is the grain that comes out of the warehouse: unaggregated, ready for any
            slice in SQL.
          </>
        }
        columns={[
          "Deal",
          "Stage",
          "Created",
          "Contact (id)",
          "Contacts",
          "Origin",
          "Status",
          "Amount",
        ]}
        rows={rows.map((r) => [
          r.deal_name ?? r.deal_id,
          r.stage ?? "–",
          d(r.create_date),
          r.contact_id ?? "–",
          num(r.contacts_count ?? 0),
          r.contact_source ?? "–",
          r.is_won ? "Won" : "Open or lost",
          r.amount == null ? "–" : money(r.amount),
        ])}
      />

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-base font-semibold">Custom properties arrive as one more column</h2>
        {withCustom.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-normal">Deal</th>
                  <th className="py-2 pr-4 font-normal">Created</th>
                  <th className="py-2 pr-4 font-normal">Coupon</th>
                  <th className="py-2 pr-4 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody>
                {withCustom.map((c, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="max-w-64 truncate py-2 pr-4">{c.deal_name ?? "–"}</td>
                    <td className="py-2 pr-4 tabular-nums">{d(c.create_date)}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{c.coupon_code}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {c.amount == null ? "–" : money(c.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
