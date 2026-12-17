export function BrandLogo() {
  return (
    <span className="flex items-center gap-2 font-medium tracking-tight text-fd-foreground whitespace-nowrap">
      <img
        src="/logo.png"
        alt=""
        className="size-5 shrink-0"
        style={{ filter: "var(--logo-filter, none)" }}
        aria-hidden="true"
      />
      <span>Lightweight API</span>
    </span>
  );
}
