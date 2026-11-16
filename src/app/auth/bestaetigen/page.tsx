import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand } from "@/components/app-shell/brand";
import { ConfigError } from "@/components/config-error";
import { Button } from "@/components/ui/button";
import { confirmRecovery } from "@/server/auth/password-reset";
import { getConfigResult } from "@/server/config";

export const metadata: Metadata = { title: "Passwort zurücksetzen", robots: { index: false } };

/** Ziel des Links aus der E-Mail. Der Link wird erst mit dem Knopf eingelöst (siehe confirmRecovery). */
export default async function ConfirmRecoveryPage({ searchParams }: PageProps<"/auth/bestaetigen">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  if (result.config.publicDemo) redirect("/login");
  const { token_hash, type, code } = await searchParams;
  const tokenHash = typeof token_hash === "string" ? token_hash : undefined;
  const pkceCode = typeof code === "string" ? code : undefined;
  if ((!tokenHash || type !== "recovery") && !pkceCode) redirect("/passwort-vergessen?grund=abgelaufen");

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <Brand />
        <h1 className="mt-6 text-xl font-semibold">Passwort zurücksetzen</h1>
        <p className="mt-1 text-sm text-muted-foreground">Du hast einen Link zum Zurücksetzen angefordert. Im nächsten Schritt legst du ein neues Passwort fest.</p>
        <form action={confirmRecovery} className="mt-6">
          {tokenHash ? <input type="hidden" name="token_hash" value={tokenHash} /> : <input type="hidden" name="code" value={pkceCode} />}
          <Button type="submit" className="h-10 w-full">
            Weiter zum neuen Passwort
          </Button>
        </form>
      </div>
    </main>
  );
}
