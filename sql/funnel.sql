-- ─────────────────────────────────────────────────────────────────────────────
-- master_funnel: ad spend against CRM results.
--
-- Apply it with:  node scripts/apply-sql.js funnel
--
-- OPTIONAL. It only makes sense if, besides the CRM, you also sync ad platforms
-- into the SAME dataset. If you do not have `consolidated_ad_performance`, skip
-- this file: the rest of the report works the same.
--
--
-- ── Why this view is separate, and why the grain is date only ──
--
-- The CRM is at `date × portal × source` grain and the ads are at `date × ad`
-- grain. A single row cannot hold both: if you attach the day's spend to every
-- CRM row, a day with 7 sources and 2 portals repeats the spend 14 times, and
-- any SUM multiplies it by 14. That is a silent, expensive bug.
--
-- So each side aggregates on its own up to the only grain they share (the date)
-- and only then do they meet.
--
--
-- ── What you can claim with this, and what you cannot ──
--
-- Each metric has exactly ONE owner: spend comes only from ads, deals come only
-- from the CRM. That is why they can sit in the same row without double
-- counting. (Unlike summing revenue across platforms, where several claim the
-- same transaction and the total means nothing.)
--
-- What you CAN read:
--   · Blended CPL and CPA, that is, over ALL deals, not only the ones that came
--     from ads. It is the standard reading when there is no campaign-level
--     attribution.
--   · The gap between the conversions the platform reports and the deals that
--     actually reached the CRM.
--
-- What you CANNOT read:
--   · CPA per campaign or per channel. For that the deal has to carry its
--     `utm_campaign`, and then the join stops being date-only.
--   · Causality. A deal today can come from spend three months ago. CPA by close
--     date runs out of phase with the sales cycle; the creation-cohort reading
--     lives on the Attribution page.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW `${DATASET}.master_funnel` AS
WITH crm AS (
  SELECT
    date,
    SUM(deals_created) AS deals_created,
    SUM(pipeline_created) AS pipeline_created,
    SUM(deals_won) AS deals_won,
    SUM(deals_lost) AS deals_lost,
    SUM(revenue_won) AS revenue_won
  FROM `${DATASET}.master_deals`
  GROUP BY date
),
ads AS (
  SELECT
    date,
    SUM(spend) AS spend,
    SUM(impressions) AS impressions,
    SUM(clicks) AS clicks,
    -- The conversions the platform claims. These are NOT the deals: each
    -- platform counts with its own attribution window and its own event.
    -- The difference against `deals_created` is exactly the interesting part.
    SUM(conversions) AS platform_conversions
  FROM `${DATASET}.consolidated_ad_performance`
  GROUP BY date
)
-- FULL OUTER JOIN: a day with spend and no deals (or the other way round) has to
-- keep showing up. An INNER would delete whole days without warning.
SELECT
  COALESCE(c.date, a.date) AS date,
  c.deals_created,
  c.pipeline_created,
  c.deals_won,
  c.deals_lost,
  c.revenue_won,
  a.spend,
  a.impressions,
  a.clicks,
  a.platform_conversions
FROM crm c
FULL OUTER JOIN ads a ON c.date = a.date;
