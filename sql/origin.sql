-- ─────────────────────────────────────────────────────────────────────────────
-- v_deal_origin: the raw deal, with its associated contacts and its attribution.
--
-- Apply it with:  node scripts/apply-sql.js origin
--
-- OPTIONAL. It depends on the `hubspot_deals_raw` table, a separate table in the
-- table group configured with `associationMode: comma_separated`. If you do not
-- have it, skip this file: the rest of the report works the same.
--
--
-- ── Why it is a separate table and not new columns on `hubspot_deals` ──
--
-- Because associations change the table's contract. HubSpot offers three modes:
--
--   primary           the primary contact only
--   comma_separated   every contact concatenated into one column
--   row_expanded      one row per deal-contact pair  ← CHANGES THE GRAIN
--
-- The first two keep one row per deal; the third turns it into one row per pair,
-- and any SUM over amounts gets multiplied by the deal's contact count. Here it
-- is `comma_separated` on purpose.
--
-- It was left in a separate table so as not to touch `hubspot_deals`, which
-- every other view in the report depends on.
--
--
-- ── Where attribution lives in HubSpot ──
--
-- Not on the deal: on the CONTACT. `contactSource` is the contact's "Original
-- source", `contactFirstReferrer` where they first came from, and
-- `contactFirstConversion` which form they filled in. A portal's own
-- `utm_source` would show up as one more column, alongside these.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW `${DATASET}.v_deal_origin` AS
SELECT
  _detrics_account_id AS portal,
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
  deal_days_to_close AS days_to_close,
  deal_num_associated_contacts AS contacts_count,

  -- The deal states its own origin…
  NULLIF(deal_source, '') AS deal_source,
  NULLIF(deal_source_data1, '') AS deal_source_detail,

  -- …and the associated contact states theirs, which is usually the more useful
  -- one because it is earlier: the contact exists before there was ever an
  -- opportunity.
  NULLIF(contact_id, '') AS contact_id,
  NULLIF(contact_email, '') AS contact_email,
  NULLIF(contact_full_name, '') AS contact_name,
  NULLIF(contact_job_title, '') AS contact_job_title,
  NULLIF(contact_source, '') AS contact_source,
  NULLIF(contact_first_referrer, '') AS first_referrer,
  NULLIF(contact_first_conversion, '') AS first_conversion,
  DATE(contact_first_conversion_date) AS first_conversion_date,
  NULLIF(contact_recent_conversion, '') AS recent_conversion,
  NULLIF(contact_lifecycle_stage, '') AS lifecycle_stage,
  DATE(contact_create_date) AS contact_create_date,

  -- CUSTOM properties of the portal. These are not standard HubSpot fields:
  -- someone defined them in their account, and they arrive as one more column of
  -- the table.
  --
  -- They are here to demonstrate the mechanism. This is exactly the path a
  -- `utm_source` defined in the portal would take: nothing special is needed, it
  -- is selected like any other field.
  --
  -- CAREFUL when adding them to the table group: custom fields are validated
  -- against a catalog that refreshes when you query the connection's fields. If
  -- the insert fails saying the name does not exist, list that connection's
  -- fields again and retry right away.
  NULLIF(custom_deal_coupon_code, '') AS coupon_code,

  -- Same rule as the rest of the report: HubSpot's flag wins, never the stage
  -- label.
  (deal_closed_won_date IS NOT NULL OR COALESCE(deal_amount_closed_won, 0) > 0) AS is_won,
  (deal_close_date IS NULL) AS is_open,

  -- How long a contact takes to become an opportunity. It only makes sense if
  -- the contact predates the deal, which is the normal case.
  DATE_DIFF(DATE(deal_create_date), DATE(contact_create_date), DAY) AS days_contact_to_deal
FROM `${DATASET}.hubspot_deals_raw`;
