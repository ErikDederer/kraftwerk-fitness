"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * Suchfeld mit Debounce (300 ms): schreibt ?q= in die URL, der Server sucht (Trigramm-Index).
 * Ohne JavaScript funktioniert es als normales GET-Formular.
 */
export function SearchInput({ id, label, placeholder, param = "q", reset = [] }: { id: string; label: string; placeholder: string; param?: string; reset?: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [value, setValue] = useState(sp.get(param) ?? "");
  const [pending, start] = useTransition();
  // Zuletzt gesuchter Begriff: nur echte Änderungen lösen eine Navigation aus (auch bei doppelten Effekten)
  const committed = useRef((sp.get(param) ?? "").trim());

  useEffect(() => {
    if (value.trim() === committed.current) return;
    const t = setTimeout(() => {
      committed.current = value.trim();
      const next = new URLSearchParams(sp.toString());
      if (value.trim()) next.set(param, value.trim());
      else next.delete(param);
      for (const r of reset) next.delete(r);
      const qs = next.toString();
      start(() => router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false }));
    }, 300);
    return () => clearTimeout(t);
    // sp absichtlich nicht als Abhängigkeit: nur Eingaben lösen eine Suche aus
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {pending ? (
        <LoaderCircle className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
      ) : (
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      )}
      <Input id={id} name={param} type="search" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className="pl-8" autoComplete="off" />
    </div>
  );
}
