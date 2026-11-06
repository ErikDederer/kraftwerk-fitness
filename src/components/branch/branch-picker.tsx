"use client";

import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { groupPackages, matchesSearch, type BranchPackage } from "@/domain/branches";
import { cn } from "@/lib/utils";
import { BranchIcon } from "./branch-icon";

/** Was die Kachelauswahl von einem Paket braucht (klein halten – geht an den Browser). */
export type BranchTile = Pick<BranchPackage, "code" | "name" | "icon" | "group_code" | "group_name" | "keywords" | "sort" | "booking_model"> & {
  vocabulary: Pick<BranchPackage["vocabulary"], "business" | "resource">;
};

export function toBranchTile(p: BranchPackage): BranchTile {
  return {
    code: p.code,
    name: p.name,
    icon: p.icon,
    group_code: p.group_code,
    group_name: p.group_name,
    keywords: p.keywords,
    sort: p.sort,
    booking_model: p.booking_model,
    vocabulary: { business: p.vocabulary.business, resource: p.vocabulary.resource },
  };
}

/**
 * „Was für ein Betrieb bist du?“ – Kacheln nach Gruppen, mit Suche.
 * Jede Kachel ist ein Radio-Button (Tastatur: Pfeiltasten innerhalb der Gruppe, Tab zwischen Gruppen).
 */
export function BranchPicker({
  tiles,
  value,
  onChange,
  name = "branchCode",
}: {
  tiles: BranchTile[];
  value: string | null;
  onChange: (code: string) => void;
  name?: string;
}) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const groups = useMemo(() => groupPackages(tiles.filter((t) => matchesSearch(t, query))), [tiles, query]);

  return (
    <div className="space-y-4">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          Branche suchen
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen, z. B. Friseur, Hotel, Werkstatt …"
          className="h-10 pl-9"
          autoComplete="off"
        />
      </div>

      {groups.length === 0 && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Nichts gefunden. Wähle die Kachel, die am besten passt – Begriffe kannst du später anpassen.
        </p>
      )}

      {groups.map((g) => (
        <fieldset key={g.code} className="space-y-2">
          <legend className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.name}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {g.items.map((t) => {
              const checked = value === t.code;
              return (
                <label
                  key={t.code}
                  data-branch={t.code}
                  className={cn(
                    "flex min-h-14 cursor-pointer items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 text-sm font-medium transition-colors",
                    "focus-within:ring-2 focus-within:ring-ring/50 hover:border-primary/60",
                    checked && "border-primary bg-primary/5 ring-1 ring-primary",
                  )}
                >
                  <input type="radio" name={name} value={t.code} checked={checked} onChange={() => onChange(t.code)} className="sr-only" />
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg bg-muted", checked && "bg-primary text-primary-foreground")}>
                    <BranchIcon name={t.icon} className="size-4" />
                  </span>
                  <span className="min-w-0 leading-tight break-words">{t.name}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
