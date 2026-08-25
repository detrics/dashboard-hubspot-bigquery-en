import { BigQuery } from "@google-cloud/bigquery";
import { unstable_cache } from "next/cache";

// Local:  BQ_KEYFILE points at the service account JSON.
// Vercel: GOOGLE_CREDENTIALS_JSON holds the whole JSON as an env var.
// The project that bills the queries comes from the credential's `project_id`,
// so BQ_DATASET can point at another project (cross-project read).
//
// There is no project or dataset written anywhere in the code: it all comes
// from the environment.
const client = new BigQuery(
  process.env.GOOGLE_CREDENTIALS_JSON
    ? { credentials: JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON) }
    : { keyFilename: process.env.BQ_KEYFILE },
);

// Results cached for 15 minutes. This is a read-only dashboard over data that
// syncs once a day: hitting BigQuery on every pageview doesn't change the
// number, only the bill.
const cachedRows = unstable_cache(
  async (query: string, params: Record<string, unknown> | undefined) => {
    const [rows] = await client.query({ query, params });
    return rows as Record<string, unknown>[];
  },
  ["bq-rows"],
  { revalidate: 900 },
);

/** Same shape as BigQuery.query(): `const [rows] = await bq.query({ query, params })`. */
export const bq = {
  query: async (opts: {
    query: string;
    params?: Record<string, unknown>;
  }): Promise<[Record<string, unknown>[]]> => [await cachedRows(opts.query, opts.params)],
};

if (!process.env.BQ_DATASET)
  throw new Error("Missing env var BQ_DATASET (format: project.dataset)");

const DATASET = process.env.BQ_DATASET;

/** Quoted reference to a view in the dataset. `v("v_deals")` → `` `project.dataset.v_deals` `` */
export const v = (view: string) => `\`${DATASET}.${view}\``;

// The three views of the model. Created with sql/crm.sql.
/** Time series, grain `date × portal × source`. */
export const MASTER = v("master_deals");
/** One row per deal, with the most recent snapshot already pinned. */
export const DEALS = v("v_deals");
/** Grain `snapshot_date × portal × pipeline × stage`. History of open pipeline. */
export const SNAPSHOTS = v("v_pipeline_snapshots");
/**
 * Ad spend against CRM results, at date grain.
 * OPTIONAL: only exists if you also sync ad platforms into the same dataset.
 * See sql/funnel.sql.
 */
export const FUNNEL = v("master_funnel");
/**
 * The raw deal with its associated contacts and its attribution.
 * OPTIONAL: depends on the `hubspot_deals_raw` table, configured with
 * associationMode comma_separated. See sql/origin.sql.
 */
export const ORIGIN = v("v_deal_origin");
