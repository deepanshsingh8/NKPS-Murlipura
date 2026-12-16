// Neutral on purpose: each page shows its own skeleton once it mounts.
export default function CmsLoading() {
  return (
    <div className="animate-pulse">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div className="h-8 w-48 rounded-lg bg-gray-200 dark:bg-muted" />
        <div className="h-8 w-28 rounded-lg bg-gray-200 dark:bg-muted" />
      </div>
      <div className="mb-6 h-9 w-64 max-w-full rounded-lg bg-gray-200 dark:bg-muted" />
      <div className="space-y-3">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-gray-200 bg-white dark:border-border dark:bg-card"
          />
        ))}
      </div>
    </div>
  );
}
