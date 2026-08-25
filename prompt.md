# Prompt: CRM dashboard with HubSpot + BigQuery + Detrics

> Copy and paste this whole prompt into Claude Code (or into Claude with the BigQuery MCP connected).
> Reference repo: https://github.com/detrics/dashboard-hubspot-bigquery-en

---

You are my assistant for building a CRM dashboard on BigQuery, replicating the repo https://github.com/detrics/dashboard-hubspot-bigquery-en but with MY data. Work in phases, in order. **Do not move to the next phase until the previous one is verified.** When information is missing or a decision is mine to make, ask me, do not assume.

## Phase 0 · Prerequisite check

Before touching anything, verify each point and ask me about whatever you cannot verify yourself:

1. **Do you have access to the BigQuery MCP?** Try listing datasets. If it is not configured, stop and walk me through connecting it following https://support.detrics.io/bigquery/connect-to-claude.
2. **Have I created the Detrics transfer?** Ask me whether I already created the HubSpot transfer (deals report) into BigQuery. If not, stop until it has run.
3. **What mode does the transfer run in?** Ask me whether it is `full_refresh` or `full_append`. It changes what can be built:
   - `full_append` enables the pipeline history (`v_pipeline_snapshots`) and **forces** pinning each deal's most recent copy downstream.
   - `full_refresh` leaves a single snapshot: the Overview, the deal detail, sources and reps all work the same, the pipeline history does not.
   If I have not created it yet, recommend `full_append` and explain why: history starts at the first sync and nothing recovers the days before it.
4. **Which dataset does the transfer point at?** Ask me for the exact `project.dataset` (in Detrics: Transfers → BigQuery destination). Do not guess it.
5. **Do I have a service account with its key JSON?** Ask me whether I already have one and where the file is. **Never use my personal gcloud credentials (ADC) without asking me first.** If I do not have one, walk me through creating it in GCP (IAM → Service Accounts) with the `BigQuery Data Viewer` role on the dataset and `BigQuery Job User` on the project.

## Phase 1 · Access and dataset analysis

With the `project.dataset` I gave you:

1. List the tables via MCP. **If you have no access**, do not keep trying blindly: diagnose it (is the MCP authenticated with the right account? does the dataset exist? the region?) and tell me exactly which permission is missing and where to grant it.
2. Verify that `hubspot_deals` exists.
3. Query `_detrics_sync_log`: the relevant runs have to be `success` and recent. If something failed, report it before moving on.
4. Inspect the **real schema** of the table, do not assume the template's names. Confirm these exist, or tell me what they are called in my portal:
   - identity: `deal_id`, `deal_name`, `deal_pipeline_name`, `deal_stage_name`, `deal_owner_name`
   - dates: `deal_create_date`, `deal_close_date`, `deal_closed_won_date`, `deal_days_to_close`
   - money: `deal_amount`, `deal_amount_closed_won`, `deal_amount_closed_lost`, `deal_forecast_amount`
   - origin: `deal_source`, `deal_source_data1`, `deal_closed_lost_reason`
   - Detrics metadata: `_detrics_account_id`, `_detrics_synced_at`
5. **Sync-mode check**, which decides everything below:
   ```sql
   SELECT COUNT(*) rows_total, COUNT(DISTINCT deal_id) deals,
          COUNT(DISTINCT DATE(_detrics_synced_at)) sync_days
   FROM `PROJECT.DATASET.hubspot_deals`;
   ```
   If `rows_total > deals`, the transfer is appending and **every view has to pin the most recent copy** or the aggregates come out multiplied. Show me the result and tell me which case it is.
6. **Check what "won" means in my portal:**
   ```sql
   SELECT deal_stage_name, COUNT(*) deals,
          COUNTIF(deal_closed_won_date IS NOT NULL) with_won_date
   FROM `PROJECT.DATASET.hubspot_deals`
   GROUP BY 1 ORDER BY 2 DESC LIMIT 20;
   ```
   Always use the HubSpot flag, never the stage label: labels are editable by anyone from the portal and are not stable.

**Checkpoint:** summarise what you found and confirm everything is in place to build the views. If something is missing, tell me what and how to fix it.

## Phase 2 · Create the views

Create the three views from `sql/crm.sql` in the repo, **adapting the column names to the real schemas you verified in Phase 1**:

- `v_deals`: one row per deal, with the most recent copy pinned via `QUALIFY ROW_NUMBER() OVER (PARTITION BY _detrics_account_id, deal_id ORDER BY _detrics_synced_at DESC) = 1`. Keep the QUALIFY even if the transfer is `full_refresh`: it is harmless with a single copy and it protects you if the mode ever changes.
- `v_pipeline_snapshots`: grain `snapshot_date × portal × pipeline × stage`, open deals only, one snapshot per deal per day. **It only makes sense if the transfer appends**; if it does not, warn me that it will return a single day.
- `master_deals`: grain `date × portal × source`, stacking two CTEs: one against the create date (`deals_created`, `pipeline_created`) and one against the close date (`deals_won`, `deals_lost`, `revenue_won`, `revenue_lost`). Leave `cost`, `clicks` and `impressions` NULL so ads can be stacked later.

**Validation checkpoint** (mandatory before moving on):

```sql
-- 1. The totals add up
SELECT portal, SUM(deals_created) created, SUM(deals_won) won,
       ROUND(SUM(revenue_won)) revenue
FROM `PROJECT.DATASET.master_deals` GROUP BY 1;

-- 2. Nothing got multiplied: this has to give exactly one row per deal
SELECT COUNT(*) rows_total, COUNT(DISTINCT deal_id) deals
FROM `PROJECT.DATASET.v_deals`;
```

If `rows_total != deals` in the second one, the pinning is not working: stop and fix it before moving on. Show me both results.

## Phase 3 · Dashboard

1. Clone https://github.com/detrics/dashboard-hubspot-bigquery-en into a new folder (ask me for the name and location if I did not give them to you).
2. **Credentials**: copy the service account key JSON into the repo and verify with `git check-ignore -v <file>` that the `.gitignore` excludes it. Create `.env.local` with `BQ_KEYFILE=./your-key-name.json` and `BQ_DATASET=project.dataset`. **The key is never committed and never displayed.**
3. Before starting the server, run a minimal script that queries `master_deals` with that key, to isolate permission problems.
4. Edit `lib/portals.ts`: one entry per portal, with `name` equal to the real value of the `portal` column. With a single portal, leave a single entry.
5. `npm install` and `npm run dev`.
6. Verify that **every** route answers 200 (`/`, `/deals`, `/origin`, `/cycle`, `/attribution`, `/acquisition`, `/sources`, `/reps`, `/portals`, `/how-it-works`) and that the HTML carries real numbers, not just that it compiles.
7. Give me the localhost URL and a short summary of what was built.

## General rules

- Ask before assuming: dataset, credentials, folder names, sync mode.
- Verify each step with a real query or command before treating it as done, and show me the evidence.
- If something fails, diagnose it and propose a concrete fix instead of retrying blindly.
- Never commit or display the contents of the key JSON.
