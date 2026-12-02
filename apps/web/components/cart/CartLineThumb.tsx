import { assetUrl } from "@/lib/assets";

export function CartLineThumb({ url, type, name }: { url?: string | null; type: string; name: string }) {
  const src = assetUrl(url);
  return (
    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-rose-50 to-stone-100 text-2xl">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- API-hosted thumbnails, unknown hosts
        <img src={src} alt={`${name} preview`} className="size-full object-cover" />
      ) : (
        <span aria-hidden>{type === "ADDON" ? "🎁" : "💐"}</span>
      )}
    </div>
  );
}
