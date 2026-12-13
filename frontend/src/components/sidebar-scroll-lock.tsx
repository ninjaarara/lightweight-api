"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

function getSidebarViewport(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>("#nd-sidebar [data-radix-scroll-area-viewport]") ??
    document.querySelector<HTMLElement>("#nd-sidebar > div[style*='overflow']") ??
    document.querySelector<HTMLElement>("#nd-sidebar")
  );
}

export function SidebarScrollLock() {
  const pathname = usePathname();
  const lockedTopRef = useRef<number | null>(null);
  const lockUntilRef = useRef<number>(0);

  useEffect(() => {
    const vp = getSidebarViewport();
    if (!vp) return;

    vp.style.overflowAnchor = "none";

    const onPointerDown = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("a, button")) {
        lockedTopRef.current = vp.scrollTop;
        lockUntilRef.current = Date.now() + 650;
      }
    };

    const onUserScrollIntent = () => {
      lockUntilRef.current = 0;
      lockedTopRef.current = null;
    };

    const onScroll = () => {
      const locked = lockedTopRef.current;
      if (locked !== null && Date.now() < lockUntilRef.current) {
        if (Math.abs(vp.scrollTop - locked) > 1) {
          vp.scrollTop = locked;
        }
      }
    };

    vp.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
    vp.addEventListener("wheel", onUserScrollIntent, { passive: true });
    vp.addEventListener("touchmove", onUserScrollIntent, { passive: true });
    vp.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      vp.removeEventListener("pointerdown", onPointerDown, { capture: true });
      vp.removeEventListener("wheel", onUserScrollIntent);
      vp.removeEventListener("touchmove", onUserScrollIntent);
      vp.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    const locked = lockedTopRef.current;
    if (locked === null) return;

    const restore = () => {
      const vp = getSidebarViewport();
      if (vp && Math.abs(vp.scrollTop - locked) > 1) {
        vp.scrollTop = locked;
      }
    };

    restore();
    const raf1 = requestAnimationFrame(restore);
    const raf2 = requestAnimationFrame(() => requestAnimationFrame(restore));
    const t1 = window.setTimeout(restore, 60);
    const t2 = window.setTimeout(restore, 180);

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [pathname]);

  return null;
}
