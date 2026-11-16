import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ConfigError } from "@/components/config-error";
import { safeNextPath } from "@/domain/team";
import { getConfigResult } from "@/server/config";
import { DEMO_OWNER_EMAIL } from "@/server/demo/seed-data";
import { DemoEnterButton } from "@/components/marketing/demo-enter";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Anmelden" };
export const dynamic = "force-dynamic";


export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { isDemo } = result.config;
  const publicDemo = Boolean(result.config.publicDemo);
  const { grund, next } = await searchParams;
  const safeNext = safeNextPath(next) ?? undefined;

  return (
    <div className="flex min-h-screen flex-col">
      {isDemo && <DemoBanner />}
      <main className="grid flex-1 place-items-center p-4">
        <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <Brand />
          <h1 className="mt-6 text-xl font-semibold">Anmeldung für das Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Für Inhaber·innen und Teams der angeschlossenen Betriebe.
          </p>
          {grund === "zugang" && (
            <p className="mt-3 rounded-lg bg-muted p-3 text-sm">
              Für dieses Konto ist kein Zugang zu einem Betrieb hinterlegt oder die Sitzung ist abgelaufen.
            </p>
          )}
          {publicDemo && (
            <div className="mt-6 space-y-3 border-b pb-6">
              <DemoEnterButton size="default" />
              <p className="text-xs text-muted-foreground">Ohne Passwort: Du siehst einen fiktiven Betrieb mit Beispieldaten. Die Demo wird stündlich zurückgesetzt.</p>
            </div>
          )}
          {grund === "link-abgelaufen" && <p className="mt-3 rounded-lg bg-muted p-3 text-sm">Der Link ist abgelaufen oder wurde schon benutzt. Starte die Änderung in den Einstellungen bitte noch einmal.</p>}
          {grund === "passwort-neu" && <p className="mt-3 rounded-lg bg-muted p-3 text-sm">Dein neues Passwort ist gespeichert. Melde dich bitte in der App deines Betriebs an.</p>}
          {grund === "demo-limit" && <p className="mt-3 rounded-lg bg-muted p-3 text-sm">Zu viele Aufrufe in kurzer Zeit. Bitte versuch es in ein paar Minuten noch einmal.</p>}
          {grund === "demo-fehler" && <p className="mt-3 rounded-lg bg-muted p-3 text-sm">Die Demo ließ sich gerade nicht öffnen. Bitte versuch es noch einmal.</p>}
          <div className="mt-6">
            <LoginForm defaultEmail={isDemo && !safeNext ? DEMO_OWNER_EMAIL : undefined} next={safeNext} />
          </div>
          {!publicDemo && (
            <p className="mt-3 text-sm">
              <Link href="/passwort-vergessen" className="text-muted-foreground underline">
                Passwort vergessen?
              </Link>
            </p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            Neuer Betrieb?{" "}
            <Link href="/registrieren" className="underline">
              Jetzt registrieren
            </Link>
          </p>
          {isDemo && !publicDemo && (
            <p className="mt-4 text-xs text-muted-foreground">
              Demo: Die E-Mail des fiktiven Demo-Zugangs ist schon eingetragen. Das Passwort bekommst du zusammen mit dem
              Demo-Link.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
