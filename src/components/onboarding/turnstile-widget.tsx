"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type TurnstileApi = { render: (el: HTMLElement, opts: Record<string, unknown>) => string; remove: (id: string) => void };
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Cloudflare Turnstile (Bot-Schutz) – legt im Formular das Feld „cf-turnstile-response“ an, das der Server prüft.
 * Das Skript bekommt den Nonce der Seite (Content-Security-Policy).
 */
export function TurnstileWidget({ siteKey, nonce, action }: { siteKey: string; nonce?: string; action: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(() => typeof window !== "undefined" && Boolean(window.turnstile));
  useEffect(() => {
    if (!ready || !box.current || !window.turnstile) return;
    const id = window.turnstile.render(box.current, { sitekey: siteKey, action, language: "de", appearance: "interaction-only" });
    return () => window.turnstile?.remove(id);
  }, [ready, siteKey, action]);
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" nonce={nonce} strategy="afterInteractive" onReady={() => setReady(true)} />
      <div ref={box} />
    </>
  );
}
