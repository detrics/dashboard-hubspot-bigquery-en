# CRM dashboard with HubSpot + BigQuery

<p align="center"><img src="./public/banner.svg" alt="detrics.io" width="100%"></p>

A CRM dashboard on **BigQuery**, fed by the **HubSpot** deals that **[Detrics](https://detrics.io)** syncs. HubSpot reaches BigQuery through a *warehouse transfer*, three views organise the raw table, and this dashboard (Next.js + Recharts) reads from there.

Stack: Next.js 16 (App Router, server components), React 19, Tailwind 4, Recharts, `@google-cloud/bigquery`.

> **HubSpot already has reports.** What it does not have is your CRM in the same database as your ad spend, your email marketing and your website. That is what changes when deals live in BigQuery: you join them with any other source and answer questions the portal cannot. The same model applies to Salesforce and to the rest of the Detrics connectors: [detrics.io/connectors](https://detrics.io/connectors/).

## Architecture

```
HubSpot
     │  OAuth via Detrics
     ▼
Detrics Warehouse Transfer   (daily)
     ▼
BigQuery: hubspot_deals     (raw table, one row per deal)
     ▼
v_deals · v_pipeline_snapshots · master_deals   ← Part 1
     ▼
Next.js dashboard            ← Part 2
```

These are **two clearly separate parts**. Part 1 (building the views) takes a single command or, if you prefer, the BigQuery MCP without writing any SQL. Part 2 starts only once the views are ready and verified.

### What it shows

| Page | Question it answers |
|---|---|
| Overview | How much revenue closed, how much pipeline was generated, and how both moved |
| Deals | The raw detail: one row per deal, with its dates, amounts, stage and owner |
| Origin | The raw deal with its associated contact and its attribution |
| Sales cycle | How long a deal takes to close, and whether that is improving |
| Attribution | The two readings of "July revenue", and cohorts by month of creation |
| Cost of acquisition | Ad spend against CRM results, at date grain |
| Sources | Where the deals that actually get won come from |
| Sales reps | Who closes, at what deal size, and how fast |
| Portals | Side-by-side comparison, if you sync more than one portal |

---

# Part 1 · Build the views

### 1.1 Create the transfer in Detrics

Connect HubSpot in Detrics, create a **BigQuery destination**, and create a transfer with the **deals** report:

| Platform | Report | Raw table it creates |
|---|---|---|
| HubSpot | Deals | `hubspot_deals` |

Two decisions when creating the transfer:

**Sync mode.** HubSpot returns the *current* state of each deal: there is no way to ask it what stage a deal was in last month, that history does not exist in the API.

- `full_refresh` rewrites the table on every run. It is the simplest option and it covers the Overview, the deal detail, sources and reps.
- `full_append` leaves a whole copy of the table per run, and that is how it builds the history HubSpot does not keep. **It is what the pipeline view needs** (`v_pipeline_snapshots`).

If in doubt, start with `full_append`: it is the only thing you cannot recover later. History starts at the first sync and nothing brings back the days before it.

**Historical range.** The default is 12 months, and the maximum is all history. CRM sales cycles are long, so it is worth pulling everything from the start.

Let the transfer run until the full history lands; from there Detrics keeps it up to date on its own.

### 1.2 Create the views

The three views are in [`sql/crm.sql`](./sql/crm.sql), with `${DATASET}` as a placeholder. The script applies them, replacing the placeholder with your dataset:

```bash
export BQ_DATASET=YOUR_PROJECT.YOUR_DATASET
export BQ_KEYFILE=/absolute/path/to/service-account.json   # see Part 2.2
node scripts/apply-sql.js
```

**If your columns differ** (you renamed properties, your pipelines have another shape), that is fine: the model is the same. Connect the BigQuery MCP to Claude ([guide](https://support.detrics.io/bigquery/connect-to-claude)) and ask it to adapt `sql/crm.sql` to your real schema. It adapts on its own.

#### The model

**A deal has two dates, and they are two different things.** The day it is created it generates *pipeline*; the day it closes it generates *revenue*. Months can pass between the two. Adding both against the same date is the classic CRM reporting mistake: it makes a month with many new opportunities look like a month of heavy billing.

That is why `master_deals` stacks two CTEs, each against its own date:

| View | Grain | What for |
|---|---|---|
| `v_deals` | one row per deal | The detail. Base for everything else |
| `v_pipeline_snapshots` | `snapshot_date × portal × pipeline × stage` | How open pipeline moved |
| `master_deals` | `date × portal × source` | The time series behind the KPIs |

**Two rules that are easy to miss and expensive to break:**

1. **If the transfer runs in `full_append`, you have to pin each deal's most recent copy.** Every run appends the whole table again; without `QUALIFY ROW_NUMBER() OVER (PARTITION BY deal_id ORDER BY _detrics_synced_at DESC) = 1`, every aggregate comes out multiplied by the number of syncs. That QUALIFY is already in `v_deals` and is harmless under `full_refresh`, so the view works for both modes.

2. **Won is read from the HubSpot flag, never from the stage label.** Looking for the word "Won" in `deal_stage_name` breaks the moment someone renames a stage, creates a new pipeline, or the portal is in another language. The view uses `deal_closed_won_date` and `deal_amount_closed_won`, which the platform manages.

#### `master_deals` schema

| # | column | type | note |
|---|---|---|---|
| 1 | `date` | DATE | create date or close date, depending on the metric |
| 2 | `channel` | STRING | `'CRM'`, fixed. Leaves room to stack other sources |
| 3 | `portal` | STRING | HubSpot portal |
| 4 | `source` | STRING | deal origin |
| 5 | `deals_created` | INT | against the **create** date |
| 6 | `pipeline_created` | FLOAT | against the **create** date |
| 7 | `deals_won` | INT | against the **close** date |
| 8 | `deals_lost` | INT | against the **close** date |
| 9 | `revenue_won` | FLOAT | against the **close** date |
| 10 | `revenue_lost` | FLOAT | against the **close** date |
| 11 | `cost` | FLOAT | NULL. Reserved for an ads branch |
| 12 | `clicks` | INT | NULL. Same |
| 13 | `impressions` | INT | NULL. Same |

The last three are NULL on purpose: they leave the contract ready to stack Meta or Google Ads with a `UNION ALL` and compute **cost per deal** without touching the rest of the model.

### ✅ Checkpoint (before moving on)

```sql
SELECT portal,
       SUM(deals_created) created,
       SUM(deals_won) won,
       ROUND(SUM(revenue_won)) revenue
FROM `YOUR_PROJECT.YOUR_DATASET.master_deals`
GROUP BY 1;
```

If that returns your portals with deals and revenue, you are ready for Part 2.

---

# Part 2 · Local development

### 2.1 Get the project running

```bash
npm install
```

### 2.2 Create the service account

In the **gcloud UI**, create a service account and give it exactly two roles:

- **`BigQuery Data Viewer`** on the dataset where the views live (read).
- **`BigQuery Job User`** at project level (run queries / billing).

Those two are enough, and the blast radius stays limited to that dataset. Download the key JSON and put it in the **repo root**: the `.gitignore` ignores every `.json` except the project configs, so the key **is never committed**. Verify it before anything else:

```bash
git check-ignore -v your-service-account.json   # must print the rule that ignores it
```

### 2.3 Configure the environment

Nothing is hardcoded: `lib/bq.ts` resolves everything from env vars.

**Local**: create `.env.local`:

```
BQ_KEYFILE=./your-service-account.json
BQ_DATASET=YOUR_PROJECT.YOUR_DATASET
```

**Vercel**: two env vars: `GOOGLE_CREDENTIALS_JSON` with the **entire contents** of the JSON (the same SA) and `BQ_DATASET` same as local.

The project that **bills** the queries comes from the key's `project_id`, so `BQ_DATASET` can point at another project (cross-project read).

**Validate access before moving on:**

```bash
node -e '
const {BigQuery}=require("@google-cloud/bigquery");
const bq=new BigQuery({keyFilename:process.env.BQ_KEYFILE});
bq.query(`SELECT portal, SUM(deals_won) won, ROUND(SUM(revenue_won)) revenue
          FROM \`${process.env.BQ_DATASET}.master_deals\` GROUP BY 1`)
  .then(([r])=>console.table(r)).catch(e=>console.error("NO ACCESS:", e.message));
'
```

If it returns your portals with deals and revenue, you have access. If it throws `bigquery.jobs.create` denied, you are missing the **Job User** role.

### 2.4 Set your portal names

`lib/portals.ts` is **the only file in the repo holding your data**. One entry per HubSpot portal you sync:

```ts
export const PORTALS: readonly PortalDef[] = [
  { id: "main", name: "12345678", label: "Main portal", color: "var(--chart-1)" },
] as const;
```

`name` has to match the value of the `portal` column in your `v_deals` (by default, the portal ID that Detrics brings). With a single portal, the filter and the comparison page hide themselves.

### 2.5 Run it

```bash
npm run dev     # http://localhost:3000
```

---

# Part 3 · Deploy on Vercel

**Requirements:** a Vercel account (the **free tier is enough**) and the Vercel CLI. Uses the same service account from Part 2.

```bash
# 1. Install and log in to the CLI
npm i -g vercel && vercel login

# 2. Push the code to your GitHub
git remote add origin https://github.com/<org>/<repo>.git
git push -u origin main

# 3. Link the project (Next.js is auto-detected, zero config)
vercel link --yes

# 4. Load the SA credential (production + preview) · the whole JSON
vercel env add GOOGLE_CREDENTIALS_JSON production < /path/to/service-account.json
vercel env add GOOGLE_CREDENTIALS_JSON preview    < /path/to/service-account.json

# 4b. Point it at your dataset
echo -n "YOUR_PROJECT.YOUR_DATASET" | vercel env add BQ_DATASET production
echo -n "YOUR_PROJECT.YOUR_DATASET" | vercel env add BQ_DATASET preview

# 5. Connect the repo (auto-deploy on every push to main, previews per branch)
vercel git connect

# 6. First production deploy
vercel deploy --prod
```

**Notes:**

- The BigQuery client runs on Node (not Edge), which is the App Router default: leave it alone.
- Queries are cached for 15 minutes via `unstable_cache`. The data syncs once a day, so hitting BigQuery on every pageview does not change the number, only the bill.
- Custom domain: `vercel domains add <domain>`.

---

## How to add cost per deal

The `master_deals` contract already has `cost`, `clicks` and `impressions` sitting NULL, waiting for an ads branch. You add the Meta or Google Ads transfer, write a CTE with the same columns, stack it with `UNION ALL`, and cost per deal falls out of a division. That is the step that turns a CRM report into an acquisition report.

## License

MIT.
