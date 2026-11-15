import { headers } from "next/headers";
import { DemoEnterButton } from "@/components/marketing/demo-enter";
import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { toBranchTile } from "@/domain/branches";
import { ConfigError } from "@/components/config-error";
import { RegisterFlow } from "@/components/onboarding/register-flow";
import { listBranchPackages } from "@/server/branches";
import { getConfigResult } from "@/server/config";
import { createUserClient } from "@/server/supabase/clients";

export const metadata: Metadata = {
  title: "Registrieren",
  description: "Lege deinen Betrieb in wenigen Minuten an: Branche wählen, Konto anlegen, Kanäle verbinden, testen.",
};
export const dynamic = "force-dynamic";

export default async function RegistrierenPage({ searchParams }: PageProps<"/registrieren">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { isDemo, signupEnabled } = result.config;
  const sp = await searchParams;
  const initial = typeof sp.branche === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(sp.branche) ? sp.branche : null;
  const tiles = signupEnabled ? (await listBranchPackages(await createUserClient())).map(toBranchTile) : [];

  return (
    <div className="flex min-h-screen flex-col">
      {isDemo && <DemoBanner />}
      <main className="grid flex-1 place-items-center p-4">
        <div className="w-full max-w-3xl rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
          <Brand />
          <h1 className="mt-6 text-xl font-semibold">Registrieren</h1>
          <p className="mt-1 text-sm text-muted-foreground">In wenigen Minuten: Branche wählen, Konto anlegen, Kanäle verbinden, testen.</p>
          <div className="mt-6">
            {result.config.publicDemo ? (
              <div className="space-y-3">
                <p className="text-sm">In der öffentlichen Demo legst du kein eigenes Konto an – sieh dir stattdessen den fiktiven Demo-Betrieb an.</p>
                <DemoEnterButton size="default" className="max-w-xs" />
              </div>
            ) : signupEnabled ? (
              <RegisterFlow tiles={tiles} initialBranch={initial} turnstileSiteKey={result.config.turnstile?.siteKey} nonce={(await headers()).get("x-nonce") ?? undefined} />
            ) : (
              <p className="text-sm">Die Registrierung ist derzeit geschlossen.</p>
            )}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Schon registriert?{" "}
            <Link href="/login" className="underline">
              Anmelden
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
