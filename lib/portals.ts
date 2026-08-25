// ─────────────────────────────────────────────────────────────────────────────
// EDIT THIS FILE: it is the only place in the dashboard that holds your data.
//
// **With a single portal you don't need to touch anything.** As shipped, the
// dashboard aggregates everything in the dataset and hides the portal filter.
// Change `label` if you want a different name in the chart legend, and that's it.
//
// Add entries only if you sync MORE THAN ONE portal and want to compare them.
// That's when `name` starts to matter, because it becomes the filter:
//
//   name  = the exact value of the `portal` column in your `v_deals` view.
//           By default it's the portal ID that Detrics brings (`_detrics_account_id`).
//           If you named it in the CASE in sql/crm.sql, use that name.
//   id    = a short slug of your own, no spaces, no accents.
//   label = how you want it to read on screen.
// ─────────────────────────────────────────────────────────────────────────────

export type PortalDef = {
  /** The real value of the `portal` column in BigQuery. */
  name: string;
  /** Slug for the URL and for chart keys. See the note below. */
  id: string;
  label: string;
  color: string;
};

export const PORTALS: readonly PortalDef[] = [
  { id: "all", name: "", label: "Total", color: "var(--chart-1)" },
  // Uncomment and fill in ONLY if you sync more than one portal:
  // { id: "main",  name: "12345678", label: "Main portal",  color: "var(--chart-1)" },
  // { id: "latam", name: "87654321", label: "LATAM portal", color: "var(--chart-2)" },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Nothing below here needs editing.
//
// Why `id` and `name` are separate, which looks redundant and isn't:
// shadcn's ChartContainer generates one CSS var per config key
// (`--color-<key>`). A key with a space produces `--color-Main portal`, which is
// invalid CSS: the var never resolves, the stroke comes out empty, and the lines
// are drawn invisible with no console error at all. Chart keys have to be slugs,
// always.
//
// Colors: `--chart-1` and `--chart-2` are VALIDATED against the palette checker
// (light surface #fcfcfb): the worst adjacent pair lands at ΔE 14.8 protan /
// 36.0 tritan / 31.6 normal vision, and passes all five checks.
//
// If you add a third portal, don't cycle hues by eye. The full five-tone shadcn
// palette does NOT pass (`--chart-4` vs `--chart-5` sit at ΔE 5.6 under
// deuteranopia). Past two portals, prefer a single hue and separate by facets,
// or run the validator before choosing.
// ─────────────────────────────────────────────────────────────────────────────

export type PortalId = string;

export const PORTAL_IDS = PORTALS.map((p) => p.id);

/**
 * With a single portal the filter adds nothing, so the Shell hides it, the SQL
 * stops filtering by portal, and the charts draw one series with the total.
 * That is what makes a fresh clone work with zero configuration.
 */
export const MULTI_PORTAL = PORTALS.length > 1;

export const portalById = (id: string) => PORTALS.find((p) => p.id === id);
export const portalLabel = (id: string) => portalById(id)?.label ?? id;
export const portalColor = (id: string) => portalById(id)?.color ?? "var(--chart-2)";

/**
 * BigQuery value → series slug id.
 * With a single portal everything falls into the same series regardless of the
 * value, so the dashboard runs against any dataset without touching this file.
 */
export const idOfName = (name: string) =>
  MULTI_PORTAL ? (PORTALS.find((p) => p.name === name)?.id ?? name) : PORTALS[0].id;

/** A single hue for breakdowns with many categories (sources, reps, stages). */
export const SINGLE_HUE = "var(--chart-2)";

/** Won/lost polarity. This is a diverging pair, not a categorical scale. */
export const OUTCOME = {
  won: { label: "Won", color: "var(--chart-2)" },
  lost: { label: "Lost", color: "var(--chart-1)" },
} as const;
