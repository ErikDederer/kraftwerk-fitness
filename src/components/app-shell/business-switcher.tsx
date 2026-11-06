"use client";

import { useRef } from "react";
import { switchBusiness } from "@/server/auth/actions";

/** Auswahl des aktiven Betriebs (nur sichtbar bei mehreren Mitgliedschaften). */
export function BusinessSwitcher({ businesses, activeId }: { businesses: { id: string; name: string }[]; activeId: string }) {
  const form = useRef<HTMLFormElement>(null);
  if (businesses.length < 2) return null;
  return (
    <form ref={form} action={switchBusiness} className="space-y-1">
      <label htmlFor="business-switcher" className="px-1 text-xs text-muted-foreground">
        Betrieb
      </label>
      <select
        id="business-switcher"
        name="businessId"
        defaultValue={activeId}
        onChange={() => form.current?.requestSubmit()}
        className="h-9 w-full rounded-md border bg-card px-2 text-sm"
      >
        {businesses.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </form>
  );
}
