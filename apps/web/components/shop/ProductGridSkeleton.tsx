export function ProductGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-busy aria-label="Loading bouquets">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-stone-100" />
      ))}
    </div>
  );
}
