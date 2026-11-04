import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ConfigError } from "@/components/config-error";
import { RegisterForm } from "@/components/onboarding/register-form";
import { getConfigResult } from "@/server/config";

export const metadata: Metadata = { title: "Studio registrieren" };
export const dynamic = "force-dynamic";

export default function RegistrierenPage() {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { isDemo, signupEnabled } = result.config;
  return (
    <div className="flex min-h-screen flex-col">
      {isDemo && <DemoBanner />}
      <main className="grid flex-1 place-items-center p-4">
        <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <Brand />
          <h1 className="mt-6 text-xl font-semibold">Studio registrieren</h1>
          <p className="mt-1 text-sm text-muted-foreground">In wenigen Minuten: Studio anlegen, Kanäle verbinden, Wissen eintragen, testen.</p>
          <div className="mt-6">
            {signupEnabled ? <RegisterForm /> : <p className="text-sm">Die Registrierung ist derzeit geschlossen.</p>}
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
