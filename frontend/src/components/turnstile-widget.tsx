"use client";

/**
 * Cloudflare Turnstile anti-bot widget (explicit rendering, one script load).
 *
 * Usage:
 *   const tsRef = useRef<TurnstileHandle>(null);
 *   const [token, setToken] = useState("");
 *   <TurnstileWidget ref={tsRef} onToken={setToken} />
 *   // on submit: include `turnstile_token: token`; on failure: tsRef.current?.reset();
 *
 * The parent should treat an empty token as "not verified yet".
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export interface TurnstileHandle {
  reset: () => void;
}

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id: string) => void;
};

function getTurnstile(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

/** Load the Turnstile script exactly once; resolves when the API is ready. */
function loadTurnstile(): Promise<void> {
  return new Promise((resolve) => {
    if (getTurnstile()) {
      resolve();
      return;
    }
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      return;
    }
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.addEventListener("load", () => resolve());
    document.head.appendChild(script);
  });
}

interface TurnstileWidgetProps {
  siteKey: string;
  onToken: (token: string) => void;
  theme?: "light" | "dark" | "auto";
}

const TurnstileWidget = forwardRef<TurnstileHandle, TurnstileWidgetProps>(
  function TurnstileWidget({ siteKey, onToken, theme = "auto" }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<string>("");
    const [ready, setReady] = useState(false);

    useEffect(() => {
      let cancelled = false;
      loadTurnstile().then(() => {
        if (!cancelled) setReady(true);
      });
      return () => {
        cancelled = true;
      };
    }, []);

    // Render / re-render whenever the container is mounted and API is ready.
    useEffect(() => {
      const ts = getTurnstile();
      const el = containerRef.current;
      if (!ready || !ts || !el) return;
      if (widgetIdRef.current) {
        ts.remove(widgetIdRef.current);
        widgetIdRef.current = "";
      }
      widgetIdRef.current = ts.render(el, {
        sitekey: siteKey,
        callback: (t: string) => onToken(t),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
        theme,
      });
      return () => {
        if (widgetIdRef.current) {
          try {
            ts.remove(widgetIdRef.current);
          } catch {
            /* already gone */
          }
          widgetIdRef.current = "";
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, siteKey, theme]);

    useImperativeHandle(ref, () => ({
      reset: () => {
        const ts = getTurnstile();
        if (ts && widgetIdRef.current) ts.reset(widgetIdRef.current);
        onToken("");
      },
    }));

    return (
      <div
        className="flex min-h-[65px] items-center justify-center"
        aria-label="Human verification"
      >
        <div ref={containerRef} />
      </div>
    );
  },
);

export default TurnstileWidget;
