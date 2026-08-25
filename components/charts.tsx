"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { portalColor, portalLabel, OUTCOME, SINGLE_HUE, type PortalId } from "@/lib/portals";

// Color rules (dataviz skill):
//  - The categorical portal axis is 2 fixed hues, assigned per entity and never cycled.
//    Validated with scripts/validate_palette.js: they pass all 5 checks.
//  - Breakdowns with many categories (sources, reps) use ONE single hue. Cycling
//    the 5-tone shadcn palette fails CVD (--chart-4 vs --chart-5 land at ΔE 5.6 under deuteranopia).
//  - Won/Lost is polarity, so it uses the diverging pair, not two categoricals.

export type Unit = "money" | "number" | "days" | "pct";

const FORMATS: Record<Unit, (v: number) => string> = {
  money: (v) =>
    v && Math.abs(v) < 10
      ? "$" + v.toFixed(2)
      : "$" + Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v),
  number: (v) =>
    Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v),
  days: (v) => Math.round(v) + "d",
  pct: (v) => (v * 100).toFixed(0) + "%",
};

// "2026-07-07" → "07-07"; bucket labels ("2026-07", "2024 Q1", "2024") pass through unchanged.
const xTick = (v: string) => (v.length === 10 && v[4] === "-" ? v.slice(5) : v);

// Truncates long axis labels (sources like "deals-hub.net" fit, but not all of them).
const cut = (v: string, n = 16) => (v.length > n ? v.slice(0, n - 1) + "…" : v);

/**
 * Tooltip row. Reimplements the shadcn one so the value can be formatted.
 * Text always uses text tokens, never the series color; the small color swatch
 * beside it is what carries the identity.
 */
const tooltipRow =
  (fmt: (v: number) => string, labelOf: (k: string) => string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, react/display-name
  (value: any, name: any, item: any) => {
    const key = String(item?.payload?.name ?? name ?? item?.dataKey ?? "");
    return (
      <div className="flex flex-1 items-center justify-between gap-4 leading-none">
        <div className="flex items-center gap-1.5">
          <div
            className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
            style={{ background: item?.color || item?.payload?.fill }}
          />
          <span className="text-muted-foreground">{labelOf(key)}</span>
        </div>
        <span className="font-mono font-medium tabular-nums text-foreground">
          {fmt(Number(value))}
        </span>
      </div>
    );
  };

/**
 * A series to draw. `key` MUST be a slug (no spaces): ChartContainer turns it
 * into a CSS var `--color-<key>`, and a key with a space generates invalid CSS,
 * the var never resolves, and the line is drawn invisible.
 */
export type Series = { key: string; label: string; color: string };

/** Generic multi-series line chart. Used by both clients and platforms. */
export function SeriesLineChart({
  title,
  data,
  unit = "money",
  series,
}: {
  title: string;
  data: Record<string, number | string>[];
  unit?: Unit;
  series: readonly Series[];
}) {
  const fmt = FORMATS[unit];
  const labels = Object.fromEntries(series.map((s) => [s.key, s.label]));
  const config = Object.fromEntries(
    series.map((s) => [s.key, { label: s.label, color: s.color }])
  ) satisfies ChartConfig;
  const portals = series.map((s) => s.key);
  const labelOf = (k: string) => labels[k] ?? k;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="h-72 w-full aspect-auto">
          <LineChart data={data} margin={{ left: 4, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={xTick} />
            <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={fmt} />
            <ChartTooltip content={<ChartTooltipContent formatter={tooltipRow(fmt, labelOf)} />} />
            {/* With a single series the title already names it; the legend shows from 2 up. */}
            {portals.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
            {portals.map((c) => (
              <Line
                key={c}
                dataKey={c}
                type="monotone"
                stroke={`var(--color-${c})`}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

/**
 * Two different measures on one chart, each with its own axis: for example spend
 * against conversions. The data arrives already totalled (not split by channel),
 * because that is what the channel filter above is for.
 *
 * The money measure goes in BARS and the count measure in a LINE on purpose: with
 * two different scales coexisting, the mark shape is what stops them being read as
 * if they shared an axis. Both axes stay labelled for the same reason.
 */
export function DualMetricChart({
  title,
  data,
  left,
  right,
}: {
  title: string;
  data: Record<string, number | string>[];
  left: { key: string; label: string; unit: Unit; color: string };
  right: { key: string; label: string; unit: Unit; color: string };
}) {
  const lf = FORMATS[left.unit];
  const rf = FORMATS[right.unit];
  const config = {
    [left.key]: { label: left.label, color: left.color },
    [right.key]: { label: right.label, color: right.color },
  } satisfies ChartConfig;
  const labels: Record<string, string> = { [left.key]: left.label, [right.key]: right.label };
  const fmts: Record<string, (v: number) => string> = { [left.key]: lf, [right.key]: rf };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="h-72 w-full aspect-auto">
          <ComposedChart data={data} margin={{ left: 4, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={xTick} />
            <YAxis yAxisId="l" tickLine={false} axisLine={false} width={58} tickFormatter={lf} />
            <YAxis
              yAxisId="r"
              orientation="right"
              tickLine={false}
              axisLine={false}
              width={58}
              tickFormatter={rf}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value, name, item) => {
                    const k = String(item?.dataKey ?? name);
                    const f = fmts[k] ?? ((v: number) => String(v));
                    return (
                      <div className="flex flex-1 items-center justify-between gap-4 leading-none">
                        <div className="flex items-center gap-1.5">
                          <div
                            className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                            style={{ background: item?.color }}
                          />
                          <span className="text-muted-foreground">{labels[k] ?? k}</span>
                        </div>
                        <span className="font-mono font-medium tabular-nums text-foreground">
                          {f(Number(value))}
                        </span>
                      </div>
                    );
                  }}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar
              yAxisId="l"
              dataKey={left.key}
              fill={`var(--color-${left.key})`}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Line
              yAxisId="r"
              dataKey={right.key}
              type="monotone"
              stroke={`var(--color-${right.key})`}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

/** SeriesLineChart wrapper for the CRM portal axis. */
export function PortalLineChart({
  title,
  data,
  unit = "money",
  portals,
}: {
  title: string;
  data: Record<string, number | string>[];
  unit?: Unit;
  portals: readonly PortalId[];
}) {
  return (
    <SeriesLineChart
      title={title}
      data={data}
      unit={unit}
      series={portals.map((c) => ({ key: c, label: portalLabel(c), color: portalColor(c) }))}
    />
  );
}

/**
 * Single-measure bars per category (sources, reps, stages).
 * One hue on purpose: the axis already identifies each bar, so hue would encode
 * nothing, and cycling a palette here would be noise that also fails CVD.
 */
export function CategoryBarChart({
  title,
  data,
  unit = "number",
}: {
  title: string;
  data: { name: string; value: number }[];
  unit?: Unit;
}) {
  const fmt = FORMATS[unit];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={{ value: { label: title } }} className="h-72 w-full aspect-auto">
          <BarChart data={data} margin={{ left: 4, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="name"
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: string) => cut(v)}
            />
            <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={fmt} />
            <ChartTooltip
              content={<ChartTooltipContent hideLabel formatter={tooltipRow(fmt, (k) => k)} />}
            />
            <Bar dataKey="value" radius={4} fill={SINGLE_HUE} isAnimationActive={false} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

/**
 * Won vs lost, stacked. Diverging pair (polarity), with 2px between segments so
 * the boundary reads without relying on color.
 */
export function WonLostChart({
  title,
  data,
  unit = "money",
}: {
  title: string;
  data: { date: string; won: number; lost: number }[];
  unit?: Unit;
}) {
  const fmt = FORMATS[unit];
  const config = {
    won: { label: OUTCOME.won.label, color: OUTCOME.won.color },
    lost: { label: OUTCOME.lost.label, color: OUTCOME.lost.color },
  } satisfies ChartConfig;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="h-72 w-full aspect-auto">
          <BarChart data={data} margin={{ left: 4, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={xTick} />
            <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={fmt} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={tooltipRow(fmt, (k) => (k === "won" ? OUTCOME.won.label : OUTCOME.lost.label))}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar
              dataKey="won"
              stackId="o"
              fill="var(--color-won)"
              stroke="var(--card)"
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Bar
              dataKey="lost"
              stackId="o"
              fill="var(--color-lost)"
              stroke="var(--card)"
              strokeWidth={2}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
