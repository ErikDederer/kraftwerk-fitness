"use client";

import { useEffect, useRef } from "react";

/** Nächster Vorfahre, der selbst scrollt (overflow-y auto/scroll). */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Scrollt die Nachrichtenliste ans Ende, wenn neue Nachrichten hinzukommen – nur den Chat-Bereich selbst,
 * nie die ganze Seite (scrollIntoView würde auch das Fenster mitziehen und die Seite springen lassen).
 */
export function ScrollAnchor({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scrollParent(ref.current);
    if (box) box.scrollTop = box.scrollHeight;
  }, [count]);
  return <div ref={ref} aria-hidden />;
}
