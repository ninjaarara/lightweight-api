"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Command,
  CornerDownLeft,
  Moon,
  Search,
  Sun,
} from "lucide-react";

const SCREENS = [
  { id: "docs", label: "Overview", code: "16.20", url: "/docs" },
  { id: "drama", label: "DramaBox", code: "09.DR", url: "/docs/services/dramabox" },
  { id: "komik", label: "Komiku", code: "05.KM", url: "/docs/services/komiku" },
  { id: "downloader", label: "Downloader", code: "19.DL", url: "/docs/services/downloader" },
  { id: "playground", label: "Playground", code: "01.PG", url: "/docs/playground" },
] as const;

const ZOOM_LEVELS = [0.65, 0.72, 0.8, 0.88, 0.95, 1.0, 1.1] as const;

const ACCENT_THEMES = [
  { name: "Gold", dark: "#fff383", light: "hsl(41, 100%, 40%)" },
  { name: "Ocean", dark: "#7dd3fc", light: "#0284c7" },
  { name: "Emerald", dark: "#6ee7b7", light: "#059669" },
  { name: "Violet", dark: "#c4b5fd", light: "#7c3aed" },
  { name: "Rose", dark: "#fda4af", light: "#e11d48" },
  { name: "Neutral", dark: "#e8e6e0", light: "#191917" },
] as const;

export function FumaHeroConsole() {
  const router = useRouter();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupScrollRef = useRef<(() => void) | null>(null);
  const isDraggingFaderRef = useRef(false);

  const [screenIdx, setScreenIdx] = useState(0);
  const [zoomIdx, setZoomIdx] = useState(1); // 0.72 default (Fumadocs ~0.75)
  const [scrollPct, setScrollPct] = useState(0);
  const [iframeDark, setIframeDark] = useState(true);
  const [themeIdx, setThemeIdx] = useState(0);
  const [layoutIdx, setLayoutIdx] = useState(0);
  const [dialUsed, setDialUsed] = useState(false);
  const [readout, setReadout] = useState<string>(SCREENS[0].code);

  const activeScreen = SCREENS[screenIdx];
  const zoom = ZOOM_LEVELS[zoomIdx];
  const activeTheme = ACCENT_THEMES[themeIdx];

  const flashReadout = useCallback((text: string) => {
    setReadout(text);
  }, []);

  // Apply dark/light mode & accent theme inside the same-origin iframe
  const syncIframeAppearance = useCallback(
    (dark: boolean, tIdx: number) => {
      try {
        const doc = iframeRef.current?.contentDocument;
        if (!doc) return;
        const html = doc.documentElement;
        html.classList.toggle("dark", dark);
        html.classList.toggle("light", !dark);
        html.style.colorScheme = dark ? "dark" : "light";
        const theme = ACCENT_THEMES[tIdx];
        html.style.setProperty("--color-fd-primary", dark ? theme.dark : theme.light);
      } catch {
        // ignore cross-origin or unmounted iframe
      }
    },
    []
  );

  // Keep appearance synced whenever dark/theme toggles
  useEffect(() => {
    syncIframeAppearance(iframeDark, themeIdx);
  }, [iframeDark, themeIdx, syncIframeAppearance]);

  const attachIframeScrollSync = useCallback(() => {
    cleanupScrollRef.current?.();
    cleanupScrollRef.current = null;
    try {
      const win = iframeRef.current?.contentWindow;
      const doc = iframeRef.current?.contentDocument;
      if (!win || !doc) return;

      const onIframeScroll = () => {
        if (isDraggingFaderRef.current) return;
        const scrollEl = doc.scrollingElement ?? doc.documentElement;
        const maxScroll = scrollEl.scrollHeight - win.innerHeight;
        if (maxScroll <= 0) {
          setScrollPct(0);
          return;
        }
        const currentY = win.scrollY || scrollEl.scrollTop || 0;
        const pct = Math.max(0, Math.min(100, Math.round((currentY / maxScroll) * 100)));
        setScrollPct(pct);
        setReadout(`${pct}%`);
      };

      win.addEventListener("scroll", onIframeScroll, { passive: true });
      doc.addEventListener("scroll", onIframeScroll, { passive: true, capture: true });
      cleanupScrollRef.current = () => {
        try {
          win.removeEventListener("scroll", onIframeScroll);
          doc.removeEventListener("scroll", onIframeScroll, { capture: true });
        } catch {
          /* ignore */
        }
      };
    } catch {
      /* ignore */
    }
  }, []);

  // Attach scroll sync on initial mount & whenever screen changes
  // (critical in SSR where the iframe finishes loading before React hydrates onLoad)
  useEffect(() => {
    attachIframeScrollSync();
    const t1 = window.setTimeout(attachIframeScrollSync, 300);
    const t2 = window.setTimeout(attachIframeScrollSync, 1000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      cleanupScrollRef.current?.();
      cleanupScrollRef.current = null;
    };
  }, [screenIdx, attachIframeScrollSync]);

  const handleIframeLoad = () => {
    setScrollPct(0);
    syncIframeAppearance(iframeDark, themeIdx);
    attachIframeScrollSync();
  };

  const handleScreenChange = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(SCREENS.length - 1, nextIdx));
    setScreenIdx(clamped);
    setScrollPct(0);
    flashReadout(SCREENS[clamped].code);
  };

  const handleZoomStep = () => {
    const next = (zoomIdx + 1) % ZOOM_LEVELS.length;
    setZoomIdx(next);
    flashReadout(`${Math.round(ZOOM_LEVELS[next] * 100)}%`);
  };

  const handleScrollFader = (pct: number) => {
    setScrollPct(pct);
    flashReadout(`${pct}%`);
    try {
      const win = iframeRef.current?.contentWindow;
      const doc = iframeRef.current?.contentDocument;
      if (!win || !doc) return;
      const maxScroll = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
      win.scrollTo({ top: (pct / 100) * maxScroll, behavior: "auto" });
    } catch {
      /* ignore */
    }
  };

  const handleScrollDown = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      const doc = iframeRef.current?.contentDocument;
      if (!win || !doc) return;
      const maxScroll = Math.max(1, doc.documentElement.scrollHeight - win.innerHeight);
      const nextTop = Math.min(maxScroll, win.scrollY + 260);
      win.scrollTo({ top: nextTop, behavior: "smooth" });
      const pct = Math.round((nextTop / maxScroll) * 100);
      setScrollPct(pct);
      flashReadout(`${pct}%`);
    } catch {
      /* ignore */
    }
  };

  const handleToggleDark = () => {
    const next = !iframeDark;
    setIframeDark(next);
    flashReadout(next ? "DARK" : "LITE");
  };

  const handleOpenSearch = () => {
    flashReadout("FIND");
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      const btn =
        doc.querySelector<HTMLButtonElement>("button[data-search-full]") ??
        doc.querySelector<HTMLButtonElement>("button[aria-label*='Search' i]");
      if (btn) {
        btn.click();
        return;
      }
      doc.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })
      );
    } catch {
      /* ignore */
    }
  };

  const handleToggleLayout = () => {
    const next = (layoutIdx + 1) % 2;
    setLayoutIdx(next);
    flashReadout(next === 1 ? "WIDE" : "DOCS");
    try {
      const doc = iframeRef.current?.contentDocument;
      const collapseBtn = doc?.querySelector<HTMLButtonElement>(
        "button[aria-label='Collapse Sidebar']"
      );
      collapseBtn?.click();
    } catch {
      /* ignore */
    }
  };

  const handleRotateTheme = () => {
    setDialUsed(true);
    const next = (themeIdx + 1) % ACCENT_THEMES.length;
    setThemeIdx(next);
    flashReadout(ACCENT_THEMES[next].name.slice(0, 4).toUpperCase());
  };

  const zoomRotation = zoomIdx * 38 - 114;
  const layoutRotation = layoutIdx * 90 - 45;
  const themeRotation = themeIdx * 55 - 60;

  return (
    <div className="grid w-full select-none [--em:calc(var(--mm)*150/5.8)] sm:[--em:calc(var(--mm)*300/5.8)]">
      {/* Grained Hardware Machine Chassis (300mm × 242mm ratio on desktop) */}
      <div className="fuma-machine relative z-10 overflow-hidden rounded-[calc(var(--mm)*8)] p-4 sm:p-[calc(var(--mm)*10)]">
        {/* Top Hardware Switch Tab */}
        <div
          className="pointer-events-none absolute right-10 top-0 h-1.5 w-11 rounded-b-sm opacity-45"
          style={{ backgroundColor: "var(--legend)" }}
        />

        {/* Recessed Black Glass Screen with Live /docs Iframe */}
        <div className="fuma-glass rounded-[calc(var(--mm)*4)] p-2 sm:p-[calc(var(--mm)*3.2)]">
          <div className="relative h-[380px] w-full overflow-hidden rounded-[calc(var(--mm)*1.8)] bg-[#121211] sm:h-[calc(var(--mm)*168)]">
            <iframe
              ref={iframeRef}
              src={activeScreen.url}
              title={`Live ${activeScreen.label} documentation preview`}
              onLoad={handleIframeLoad}
              className="absolute left-0 top-0 origin-top-left border-0"
              style={{
                width: `${100 / zoom}%`,
                height: `${100 / zoom}%`,
                transform: `scale(${zoom})`,
              }}
            />
          </div>
        </div>

        {/* ================================================================
            BOTTOM HARDWARE CONTROL DECK (Full Fumadocs Interactive Controls)
            ================================================================ */}
        <div className="mt-5 grid grid-cols-1 items-center gap-5 px-1 pt-1 md:grid-cols-12">
          {/* LEFT CLUSTER: OLED + 5-LED Screen Slider + Speaker Grille + Zoom Encoder */}
          <div className="flex flex-wrap items-center justify-between gap-4 md:col-span-4 md:flex-nowrap">
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2.5">
                {/* OLED Digital Readout */}
                <div
                  className="flex min-w-[74px] items-center justify-between gap-2 rounded-md px-2.5 py-1.5"
                  style={{
                    backgroundColor: "var(--glass)",
                    boxShadow: "inset 0 1px 3px rgba(0,0,0,0.85), 0 1px 0 var(--rim)",
                  }}
                >
                  <span className="font-mono text-[11px] font-medium tracking-wider text-[#e8e6e0]">
                    {readout}
                  </span>
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: "var(--orange)",
                      boxShadow: "0 0 6px var(--orange)",
                    }}
                  />
                </div>

                {/* 5-LED Screen Selector */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    {SCREENS.map((scr, idx) => (
                      <button
                        key={scr.id}
                        type="button"
                        onClick={() => handleScreenChange(idx)}
                        title={`Screen: ${scr.label}`}
                        aria-label={`Switch screen to ${scr.label}`}
                        className="h-2 w-2 rounded-full transition-all"
                        style={{
                          backgroundColor: idx === screenIdx ? "var(--orange)" : "var(--hole)",
                          boxShadow:
                            idx === screenIdx
                              ? "0 0 6px var(--orange)"
                              : "inset 0 1px 1px rgba(0,0,0,0.8)",
                        }}
                      />
                    ))}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={SCREENS.length - 1}
                    step={1}
                    value={screenIdx}
                    onChange={(e) => handleScreenChange(Number(e.target.value))}
                    aria-label="Screen selector"
                    className="fuma-fader w-[86px] cursor-pointer"
                  />
                </div>
              </div>

              {/* Engraved Speaker Grille Matrix + Zoom Encoder Knob */}
              <div className="flex items-center gap-4">
                <div
                  aria-hidden="true"
                  className="grid grid-cols-10 gap-1 opacity-55"
                >
                  {Array.from({ length: 30 }).map((_, i) => (
                    <span
                      key={i}
                      className="h-1 w-1 rounded-full"
                      style={{ backgroundColor: "var(--hole)" }}
                    />
                  ))}
                </div>

                {/* Zoom Rotary Encoder */}
                <button
                  type="button"
                  onClick={handleZoomStep}
                  title={`Zoom (${Math.round(zoom * 100)}%) — click to step`}
                  aria-label={`Zoom ${Math.round(zoom * 100)}%`}
                  className="fuma-seat relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                >
                  <span
                    className="fuma-cap relative flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-200"
                    style={{ transform: `rotate(${zoomRotation}deg)` }}
                  >
                    <span
                      className="absolute top-1 h-1 w-1 rounded-full"
                      style={{ backgroundColor: "var(--legend)" }}
                    />
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* CENTER CLUSTER: Wide Scroll Fader with Engraved Scale Ticks */}
          <div className="flex flex-col gap-1.5 md:col-span-4">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={scrollPct}
              onPointerDown={() => {
                isDraggingFaderRef.current = true;
              }}
              onPointerUp={() => {
                isDraggingFaderRef.current = false;
              }}
              onBlur={() => {
                isDraggingFaderRef.current = false;
              }}
              onChange={(e) => handleScrollFader(Number(e.target.value))}
              aria-label="Scroll documentation"
              title="Scroll documentation inside screen"
              className="fuma-fader w-full cursor-pointer"
            />
            <div
              className="flex justify-between px-0.5 font-mono text-[8px] opacity-45"
              style={{ color: "var(--legend)" }}
            >
              <span>|</span>
              <span>·</span>
              <span>·</span>
              <span>|</span>
              <span>·</span>
              <span>·</span>
              <span>|</span>
              <span>·</span>
              <span>·</span>
              <span>|</span>
              <span>·</span>
              <span>·</span>
              <span>|</span>
            </div>
          </div>

          {/* RIGHT CLUSTER: 2-Row Hardware Keys + Layout Knob + Big Theme Dial */}
          <div className="flex items-center justify-between gap-3 md:col-span-4 md:justify-end">
            {/* 2-Row Button Matrix */}
            <div className="flex flex-col gap-2">
              {/* Row 1: Prev, Next, Dark Mode, Command */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleScreenChange((screenIdx - 1 + SCREENS.length) % SCREENS.length)}
                  aria-label="Previous screen"
                  title="Previous screen"
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleScreenChange((screenIdx + 1) % SCREENS.length)}
                  aria-label="Next screen"
                  title="Next screen"
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleDark}
                  aria-label="Toggle dark mode inside screen"
                  title="Toggle Dark / Light inside screen"
                  aria-pressed={iframeDark}
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  {iframeDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleOpenSearch}
                  aria-label="Search shortcut"
                  title="Open Search (Ctrl+K) inside screen"
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  <Command className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Row 2: Wide Scroll Pill, Enter (open full page), Search */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleScrollDown}
                  aria-label="Scroll down"
                  title="Scroll down inside screen"
                  className="fuma-cap flex h-7 w-[62px] items-center justify-center rounded-full font-mono text-[9px] uppercase tracking-wider"
                  style={{ color: "var(--legend)" }}
                >
                  scroll
                </button>
                <button
                  type="button"
                  onClick={() => router.push(activeScreen.url)}
                  aria-label="Open full page"
                  title={`Open ${activeScreen.label} in full page`}
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  <CornerDownLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleOpenSearch}
                  aria-label="Search"
                  title="Search docs inside screen"
                  className="fuma-cap flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: "var(--legend)" }}
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Layout Knob (Sidebar Toggle) */}
            <button
              type="button"
              onClick={handleToggleLayout}
              aria-label="Toggle sidebar layout"
              title="Toggle Sidebar inside screen"
              className="fuma-seat relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            >
              <span
                className="fuma-cap relative flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-200"
                style={{ transform: `rotate(${layoutRotation}deg)` }}
              >
                <span
                  className="absolute top-1 h-1 w-1 rounded-full"
                  style={{ backgroundColor: "var(--legend)" }}
                />
              </span>
            </button>

            {/* Signature Large Theme Rotary Dial */}
            <button
              type="button"
              onClick={handleRotateTheme}
              aria-label={`Switch accent theme (${activeTheme.name})`}
              title={`Accent Theme: ${activeTheme.name} — click to rotate`}
              className="fuma-seat group relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95"
              style={{
                outline: dialUsed ? "1px solid transparent" : "1.5px solid var(--orange)",
                outlineOffset: "3px",
              }}
            >
              <span
                className="absolute -right-1 -top-1 h-2.5 w-0.5 rotate-45 rounded-full"
                style={{ backgroundColor: "var(--orange)" }}
                aria-hidden="true"
              />
              <span
                className="fuma-cap relative flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-300"
                style={{ transform: `rotate(${themeRotation}deg)` }}
              >
                <span
                  className="absolute top-1.5 h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: iframeDark ? activeTheme.dark : activeTheme.light,
                  }}
                />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Exact Fumadocs Cropped Poster Wordmark Peeking Behind Machine Foot */}
      <p
        aria-hidden="true"
        className="pointer-events-none z-0 -mt-[0.47em] -mb-[0.144em] select-none whitespace-nowrap text-center text-[length:var(--em)] font-bold leading-none tracking-[-0.055em]"
        style={{ color: "var(--orange)" }}
      >
        Lightweight
      </p>
    </div>
  );
}
