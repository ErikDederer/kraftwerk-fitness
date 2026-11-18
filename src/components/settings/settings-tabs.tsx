"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type SettingsTab = { id: string; label: string; content: ReactNode };

const TAB_EVENT = "settings-tab";
const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  window.addEventListener(TAB_EVENT, cb);
  return () => {
    window.removeEventListener("hashchange", cb);
    window.removeEventListener(TAB_EVENT, cb);
  };
};
const readHash = () => decodeURIComponent(window.location.hash.slice(1));

/**
 * Einstellungen in Tabs. Alle Bereiche bleiben im DOM (Formulare behalten ihre Eingaben beim Wechseln),
 * inaktive sind nur ausgeblendet. Der Anker in der Adresse wählt den Tab – auch alte Links wie
 * /einstellungen#verbindungen oder #sicherheit landen im richtigen Tab und springen zum Abschnitt.
 */
export function SettingsTabs({ tabs, initial }: { tabs: SettingsTab[]; initial: string }) {
  // Der Anker ist die einzige Quelle für den aktiven Tab (auf dem Server leer → initial)
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const tabOf = (h: string) => {
    if (!h) return null;
    if (tabs.some((t) => t.id === h)) return h;
    return document.getElementById(h)?.closest<HTMLElement>("[data-settings-tab]")?.dataset.settingsTab ?? null;
  };
  const active = tabOf(hash) ?? initial;

  // Anker auf einen Abschnitt (z. B. #verbindungen): nach dem Einblenden dorthin scrollen
  useEffect(() => {
    if (!hash || tabs.some((t) => t.id === hash)) return;
    const target = document.getElementById(hash);
    if (target?.closest("[data-settings-tab]")) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }, [hash, tabs]);

  const select = (id: string) => {
    // Tab in der Adresse merken (Neuladen, Zurück-Link), ohne zu springen; Query (z. B. ?abo=erfolg) bleibt
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#${id}`);
    window.dispatchEvent(new Event(TAB_EVENT));
  };

  return (
    <Tabs value={active} onValueChange={select} className="gap-4">
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <TabsList aria-label="Bereiche der Einstellungen" className="h-auto w-max min-w-full justify-start">
          {tabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="min-h-8 flex-none px-3 text-foreground/85 hover:text-foreground">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tabs.map((t) => (
        <TabsContent key={t.id} value={t.id} forceMount data-settings-tab={t.id} className="space-y-6 data-[state=inactive]:hidden">
          {t.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
