"use client";

import { useEffect, useRef } from "react";

/** Scrollt an das Ende der Nachrichtenliste, wenn neue Nachrichten hinzukommen. */
export function ScrollAnchor({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "end" });
  }, [count]);
  return <div ref={ref} aria-hidden />;
}
