import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand } from "@/components/app-shell/brand";
import { ConfigError } from "@/components/config-error";
import { recoverySessionOk } from "@/server/auth/recovery";
import { getConfigResult } from "@/server/config";
import { createUserClient } from "@/server/supabase/clients";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = { title: "Neues Passwort", robots: { index: false } };

/** Nach dem Link aus der E-Mail: neues Passwort festlegen. Angemeldete ändern es in den Einstellungen. */
export default async function NewPasswordPage() {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  if (result.config.publicDemo) redirect("/login");
  const db = await createUserClient();
  const { data } = await db.auth.getUser();
  // Nur mit der Sitzung aus dem Link der E-Mail (höchstens 15 Minuten alt) – sonst über die Einstellungen
  if (!data.user || !(await recoverySessionOk(db))) redirect("/passwort-vergessen?grund=abgelaufen");
  // Mit Zwei-Faktor-Anmeldung verlangt Supabase für die Änderung erst den Code
  const { data: level } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level?.nextLevel === "aal2" && level.currentLevel !== "aal2") redirect("/login/code?next=/passwort/neu");

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <Brand />
        <h1 className="mt-6 text-xl font-semibold">Neues Passwort festlegen</h1>
        <p className="mt-1 text-sm text-muted-foreground">Für {data.user.email}. Danach bist du angemeldet; andere Geräte werden abgemeldet.</p>
        <div className="mt-6">
          <NewPasswordForm email={data.user.email ?? ""} />
        </div>
      </div>
    </main>
  );
}
