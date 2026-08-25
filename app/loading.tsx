export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="h-10 animate-pulse rounded-md bg-muted" />
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-64 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-80 animate-pulse rounded-md bg-muted" />
        </div>
        <div className="h-9 w-96 animate-pulse rounded-md bg-muted" />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl border bg-card" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-80 animate-pulse rounded-xl border bg-card" />
        <div className="h-80 animate-pulse rounded-xl border bg-card" />
      </div>
    </main>
  );
}
