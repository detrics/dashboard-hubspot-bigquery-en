-- ─────────────────────────────────────────────────────────────────────────────
-- The three views of the CRM dashboard, over the raw `hubspot_deals` table that
-- Detrics syncs.
--
-- Apply them with:  node scripts/apply-sql.js
-- (the script replaces ${DATASET} with your BQ_DATASET, so there is no project
-- or dataset written by hand in here)
--
-- All three come from the same table and answer different questions:
--   v_deals              → one row per deal, most recent snapshot. The detail.
--   v_pipeline_snapshots → how open pipeline moved day by day. The history.
--   master_deals         → grain date × portal × source. The time series.
-- ─────────────────────────────────────────────────────────────────────────────


-- ── v_deals ─────────────────────────────────────────────────────────────────
-- One row per deal, with the most recent copy already pinned.
CREATE OR REPLACE VIEW `${DATASET}.v_deals` AS
WITH latest AS (
  SELECT *
  FROM `${DATASET}.hubspot_deals`
  -- MANDATORY if the transfer runs in `full_append` mode: every run appends a
  -- whole copy of the table. Without pinning each deal's latest copy, every
  -- aggregate comes out multiplied by the number of syncs.
  -- With `full_refresh` the QUALIFY is harmless (there is only one copy), so
  -- leave it in and the view works for both modes.
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY _detrics_account_id, deal_id ORDER BY _detrics_synced_at DESC
  ) = 1
),
flagged AS (
  SELECT
    -- Detrics identifies each portal by its ID. To see it by name in the
    -- dashboard, add your portals here and use the same text in lib/portals.ts.
    --   CASE _detrics_account_id
    --     WHEN '12345678' THEN 'Main portal'
    --     ELSE _detrics_account_id
    --   END AS portal,
    _detrics_account_id AS portal,
    _detrics_account_id AS portal_id,
    deal_id,
    NULLIF(deal_name, '') AS deal_name,
    NULLIF(deal_pipeline_name, '') AS pipeline,
    NULLIF(deal_stage_name, '') AS stage,
    NULLIF(deal_owner_name, '') AS owner,
    DATE(deal_create_date) AS create_date,
    DATE(deal_close_date) AS close_date,
    DATE(deal_closed_won_date) AS won_date,
    deal_amount AS amount,
    deal_amount_closed_won AS amount_won,
    deal_amount_closed_lost AS amount_lost,
    deal_forecast_amount AS forecast_amount,
    deal_days_to_close AS days_to_close,
    NULLIF(deal_source, '') AS source,
    NULLIF(deal_source_data1, '') AS source_detail,
    NULLIF(deal_closed_lost_reason, '') AS lost_reason,
    _detrics_synced_at AS synced_at,
    -- HubSpot's own flag wins, never the stage label. Stage names are editable
    -- by anyone from the portal and are not stable.
    (deal_closed_won_date IS NOT NULL OR COALESCE(deal_amount_closed_won, 0) > 0) AS is_won
  FROM latest
)
SELECT
  * EXCEPT (is_won),
  is_won,
  (NOT is_won AND COALESCE(amount_lost, 0) > 0) AS is_lost,
  (close_date IS NULL) AS is_open
FROM flagged;


-- ── v_pipeline_snapshots ────────────────────────────────────────────────────
-- How much open pipeline there was each day, by stage.
--
-- REQUIRES the transfer to run in `full_append`: the history is built from the
-- snapshots each sync leaves behind. HubSpot does not expose a deal's past
-- state, so without append this view returns a single day.
CREATE OR REPLACE VIEW `${DATASET}.v_pipeline_snapshots` AS
WITH daily AS (
  SELECT
    DATE(_detrics_synced_at) AS snapshot_date,
    _detrics_account_id,
    deal_id,
    deal_pipeline_name,
    deal_stage_name,
    deal_amount,
    deal_forecast_amount,
    deal_close_date,
    -- One snapshot per deal per day, even if there were several runs.
    ROW_NUMBER() OVER (
      PARTITION BY _detrics_account_id, deal_id, DATE(_detrics_synced_at)
      ORDER BY _detrics_synced_at DESC
    ) AS rn
  FROM `${DATASET}.hubspot_deals`
)
SELECT
  snapshot_date,
  _detrics_account_id AS portal,
  NULLIF(deal_pipeline_name, '') AS pipeline,
  NULLIF(deal_stage_name, '') AS stage,
  COUNT(*) AS open_deals,
  SUM(COALESCE(deal_amount, 0)) AS open_amount,
  SUM(COALESCE(deal_forecast_amount, 0)) AS weighted_forecast
FROM daily
WHERE rn = 1 AND deal_close_date IS NULL
GROUP BY snapshot_date, portal, pipeline, stage;


-- ── master_deals ────────────────────────────────────────────────────────────
-- Time series, grain `date × portal × source`.
--
-- A deal contributes to TWO different dates and they are two different things:
-- the day it was created (pipeline generated) and the day it closed (revenue).
-- Mixing them is the classic CRM reporting mistake. That is why they go as two
-- stacked CTEs, each filling its own columns and putting zero in the other's.
--
-- The `cost` / `clicks` / `impressions` columns are NULL on purpose: they leave
-- the contract ready to stack an ads branch (Meta, Google) with UNION ALL and
-- compute cost per deal without touching the rest of the model.
CREATE OR REPLACE VIEW `${DATASET}.master_deals` AS
WITH d AS (
  SELECT * FROM `${DATASET}.v_deals`
),
created AS (
  SELECT
    create_date AS date, portal, source,
    COUNT(*) AS deals_created,
    SUM(COALESCE(amount, 0)) AS pipeline_created,
    0 AS deals_won, 0 AS deals_lost,
    0.0 AS revenue_won, 0.0 AS revenue_lost
  FROM d
  WHERE create_date IS NOT NULL
  GROUP BY 1, 2, 3
),
closed AS (
  SELECT
    COALESCE(won_date, close_date) AS date, portal, source,
    0 AS deals_created,
    0.0 AS pipeline_created,
    COUNTIF(is_won) AS deals_won,
    COUNTIF(is_lost) AS deals_lost,
    SUM(IF(is_won, COALESCE(amount_won, amount, 0), 0)) AS revenue_won,
    SUM(IF(is_lost, COALESCE(amount_lost, amount, 0), 0)) AS revenue_lost
  FROM d
  WHERE COALESCE(won_date, close_date) IS NOT NULL AND (is_won OR is_lost)
  GROUP BY 1, 2, 3
)
SELECT
  date,
  'CRM' AS channel,
  portal,
  source,
  SUM(deals_created) AS deals_created,
  SUM(pipeline_created) AS pipeline_created,
  SUM(deals_won) AS deals_won,
  SUM(deals_lost) AS deals_lost,
  SUM(revenue_won) AS revenue_won,
  SUM(revenue_lost) AS revenue_lost,
  CAST(NULL AS FLOAT64) AS cost,
  CAST(NULL AS INT64) AS clicks,
  CAST(NULL AS INT64) AS impressions
FROM (SELECT * FROM created UNION ALL SELECT * FROM closed)
GROUP BY date, channel, portal, source;
