export function BrandLogo() {
  return (
    <span className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-fd-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.png"
        alt=""
        aria-hidden="true"
        width={28}
        height={28}
        className="h-7 w-7 shrink-0 rounded-md object-contain"
      />
      <span>Lightweight API</span>
    </span>
  );
}
