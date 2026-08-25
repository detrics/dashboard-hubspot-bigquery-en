import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Range } from "@/lib/filters";
import { PORTALS, PORTAL_IDS, MULTI_PORTAL } from "@/lib/portals";

export const SITE_URL =
  "https://detrics.io/?utm_source=demo-dashboard&utm_medium=referral&utm_campaign=live-badge";

/** Badge "Live · via detrics.io". */
export function LiveBadge() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="relative flex h-1.5 w-1.5" aria-hidden>
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
      </span>
      Live · via{" "}
      <a
        href={SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="underline-offset-2 hover:underline"
      >
        detrics.io
      </a>
    </p>
  );
}

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/deals", label: "Deals" },
  { href: "/origin", label: "Origin" },
  { href: "/cycle", label: "Sales cycle" },
  { href: "/attribution", label: "Attribution" },
  { href: "/acquisition", label: "Cost of acquisition" },
  { href: "/sources", label: "Sources" },
  { href: "/reps", label: "Sales reps" },
  { href: "/portals", label: "Portals" },
  { href: "/how-it-works", label: "How it's built" },
];

const PRESETS = [
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
  { days: 730, label: "24 months" },
  { days: 1825, label: "5 years" },
];

const chip = (active: boolean) =>
  cn(
    "rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent",
    active ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card"
  );

/**
 * Portal filter. Color follows the entity, so removing one portal never
 * repaints the other. With a single portal it isn't drawn.
 */
export function PortalFilter({ range, path }: { range: Range; path: string }) {
  if (!MULTI_PORTAL) return null;
  const toggle = (id: string): string[] => {
    const on = range.portals.includes(id);
    const next = on ? range.portals.filter((x) => x !== id) : [...range.portals, id];
    return next.length ? next : [...PORTAL_IDS];
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Portals:</span>
      {PORTALS.map((p) => {
        const active = range.portals.includes(p.id);
        return (
          <Link
            key={p.id}
            href={path + range.qsWith({ portals: toggle(p.id) })}
            className={chip(active)}
          >
            <span className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-[2px]"
                style={{ background: p.color, opacity: active ? 1 : 0.35 }}
                aria-hidden
              />
              {p.label}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function Shell({
  path,
  title,
  range,
  children,
  hideControls = false,
}: {
  path: string;
  title: string;
  range: Range;
  children: React.ReactNode;
  /** Hides the date and comparison filters, for pages with no data. */
  hideControls?: boolean;
}) {
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={"/" + range.qs}
            className="flex items-center gap-2 text-sm font-bold transition-opacity hover:opacity-80"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/detrics-round.svg"
              alt="Detrics"
              width={22}
              height={22}
              className="h-[22px] w-[22px] rounded-full"
            />
            CRM · HubSpot
          </Link>
          <LiveBadge />
        </div>

        <nav
          aria-label="Sections"
          className="flex flex-wrap items-center gap-1 border-b pb-2"
        >
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href + range.qs}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent",
                path === n.href ? "bg-secondary font-semibold" : "text-muted-foreground"
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </header>

      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
          {!hideControls && <p className="text-sm text-muted-foreground">{range.rangeLabel}</p>}
        </div>

        {!hideControls && (
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((p) => (
              <Link
                key={p.days}
                href={path + range.qsWith({ days: p.days })}
                className={chip(!range.custom && range.days === p.days)}
              >
                {p.label}
              </Link>
            ))}
            <Link
              href={path + range.qsWith({ agg: !range.agg })}
              className={chip(range.agg === "q")}
              title="Group the series by quarter"
            >
              Quarters
            </Link>
            <form className="flex items-center gap-2" action={path}>
              {range.agg && <input type="hidden" name="agg" value="q" />}
              {range.pp === "yoy" && <input type="hidden" name="pp" value="yoy" />}
              {!range.allPortals && (
                <input type="hidden" name="pt" value={range.portals.join(",")} />
              )}
              <input
                type="date"
                name="from"
                defaultValue={range.from}
                required
                className="rounded-md border bg-card px-2 py-1.5 text-sm"
              />
              <span className="text-sm text-muted-foreground">→</span>
              <input
                type="date"
                name="to"
                defaultValue={range.to}
                required
                className="rounded-md border bg-card px-2 py-1.5 text-sm"
              />
              <button type="submit" className={chip(range.custom)}>
                Apply
              </button>
            </form>
          </div>
        )}
      </div>

      {!hideControls && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Compare against:</span>
          <Link href={path + range.qsWith({ pp: "prev" })} className={chip(range.pp === "prev")}>
            Previous period
          </Link>
          <Link href={path + range.qsWith({ pp: "yoy" })} className={chip(range.pp === "yoy")}>
            Same period, previous year
          </Link>
          <span className="text-muted-foreground">
            vs <span className="tabular-nums">{range.compareLabel}</span>
          </span>
        </div>
      )}

      {children}
    </main>
  );
}
