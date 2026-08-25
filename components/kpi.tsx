import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type Kpi = {
  label: string;
  value: string;
  /** change vs previous period, as a fraction (0.05 = +5%) */
  delta?: number | null;
  /**
   * How to read the delta. Almost every metric is "up-good": going up is good.
   * Unit-cost metrics (CPA, CPM, CPC) are "down-good": if they go up that is bad,
   * and the delta goes red even though the arrow points up.
   */
  tone?: "up-good" | "down-good" | "neutral";
};

function Delta({ delta, tone = "up-good" }: { delta: number; tone: Kpi["tone"] }) {
  const up = delta >= 0;
  const good = tone === "neutral" ? null : tone === "up-good" ? up : !up;
  return (
    <div
      className={cn(
        "mt-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums",
        good === null
          ? "bg-muted text-muted-foreground"
          : good
            ? "bg-positive/15 text-positive"
            : "bg-negative/15 text-negative"
      )}
    >
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      {(delta >= 0 ? "+" : "") + (delta * 100).toFixed(1) + "%"}
    </div>
  );
}

export function KpiGrid({ items }: { items: Kpi[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((s) => (
        <Card key={s.label} className="gap-0 py-4">
          <CardContent className="px-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {s.label}
            </p>
            <div className="mt-1.5 font-mono text-3xl font-medium tabular-nums leading-none">
              {s.value}
            </div>
            {s.delta != null && isFinite(s.delta) && <Delta delta={s.delta} tone={s.tone} />}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
