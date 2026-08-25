import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { portalColor } from "@/lib/portals";

// Share by channel. A 100% stacked bar instead of a pie: comparing angles is harder
// than comparing lengths, and with one bar per metric all four read at a glance.
// Color goes per entity (channel), so removing a channel never repaints the other.

const CHANNEL_COLOR: Record<string, string> = {
  "Meta Ads": "var(--chart-1)",
  "Google Ads": "var(--chart-2)",
};

export type ShareRow = { channel: string; value: number };

function Bar({ label, rows, fmt }: { label: string; rows: ShareRow[]; fmt: (n: number) => string }) {
  const total = rows.reduce((t, r) => t + (r.value || 0), 0);
  if (!total) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-sm text-muted-foreground">No data in this period</p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold">{label}</p>
        <p className="font-mono text-sm tabular-nums text-muted-foreground">{fmt(total)}</p>
      </div>
      {/* gap-0.5 leaves the 2px breathing room between segments: the boundary shows without relying on color */}
      <div className="flex h-7 w-full gap-0.5 overflow-hidden rounded-md">
        {rows.map((r) => {
          const pct = r.value / total;
          if (pct <= 0) return null;
          return (
            <div
              key={r.channel}
              className="flex items-center justify-center"
              style={{
                width: `${pct * 100}%`,
                background: CHANNEL_COLOR[r.channel] ?? portalColor(r.channel),
              }}
              title={`${r.channel}: ${fmt(r.value)} (${(pct * 100).toFixed(1)}%)`}
            >
              {pct > 0.12 && (
                <span className="px-1 text-xs font-semibold text-white tabular-nums">
                  {(pct * 100).toFixed(0)}%
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChannelShare({
  title,
  metrics,
}: {
  title: string;
  metrics: { label: string; rows: ShareRow[]; fmt: (n: number) => string }[];
}) {
  const channels = [...new Set(metrics.flatMap((m) => m.rows.map((r) => r.channel)))];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{title}</CardTitle>
        <div className="flex flex-wrap gap-3 pt-1">
          {channels.map((c) => (
            <span key={c} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className="h-2.5 w-2.5 rounded-[2px]"
                style={{ background: CHANNEL_COLOR[c] ?? portalColor(c) }}
                aria-hidden
              />
              {c}
            </span>
          ))}
        </div>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2">
        {metrics.map((m) => (
          <Bar key={m.label} label={m.label} rows={m.rows} fmt={m.fmt} />
        ))}
      </CardContent>
    </Card>
  );
}
