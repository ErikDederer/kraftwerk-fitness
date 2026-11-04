"use client";

import { useRef } from "react";
import { switchStudio } from "@/server/auth/actions";

/** Auswahl des aktiven Studios (nur sichtbar bei mehreren Mitgliedschaften). */
export function StudioSwitcher({ studios, activeId }: { studios: { id: string; name: string }[]; activeId: string }) {
  const form = useRef<HTMLFormElement>(null);
  if (studios.length < 2) return null;
  return (
    <form ref={form} action={switchStudio} className="space-y-1">
      <label htmlFor="studio-switcher" className="px-1 text-xs text-muted-foreground">
        Studio
      </label>
      <select
        id="studio-switcher"
        name="studioId"
        defaultValue={activeId}
        onChange={() => form.current?.requestSubmit()}
        className="h-9 w-full rounded-md border bg-card px-2 text-sm"
      >
        {studios.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </form>
  );
}
