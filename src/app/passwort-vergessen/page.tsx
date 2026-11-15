import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { ConfigError } from "@/components/config-error";
import { getConfigResult } from "@/server/config";
import { PUBLIC_DEMO_BLOCKED } from "@/server/demo/public-demo";
import { ResetRequestForm } from "./request-form";

export const metadata: Metadata = { title: "Passwort vergessen" };

export default async function ForgotPasswordPage({ searchParams }: PageProps<"/passwort-vergessen">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { grund } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <Brand />
        <h1 className="mt-6 text-xl font-semibold">Passwort vergessen</h1>
        <p className="mt-1 text-sm text-muted-foreground">Gib die E-Mail deines Kontos an. Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.</p>
        {grund === "abgelaufen" && (
          <p className="mt-3 rounded-lg bg-muted p-3 text-sm">Der Link ist abgelaufen oder wurde schon benutzt. Fordere hier einfach einen neuen an.</p>
        )}
        <div className="mt-6">
          {result.config.publicDemo ? (
            <p className="rounded-lg bg-muted p-3 text-sm">{PUBLIC_DEMO_BLOCKED}</p>
          ) : (
            <ResetRequestForm turnstileSiteKey={result.config.turnstile?.siteKey} nonce={(await headers()).get("x-nonce") ?? undefined} />
          )}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          <Link href="/login" className="underline">
            Zurück zur Anmeldung
          </Link>
        </p>
      </div>
    </main>
  );
}
