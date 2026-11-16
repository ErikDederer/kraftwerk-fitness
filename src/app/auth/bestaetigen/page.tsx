import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/app-shell/brand";
import { ConfigError } from "@/components/config-error";
import { Button } from "@/components/ui/button";
import { confirmEmailChange } from "@/server/actions/account";
import { confirmRecovery } from "@/server/auth/password-reset";
import { getConfigResult } from "@/server/config";

export const metadata: Metadata = { title: "Bestätigen", robots: { index: false } };

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <Brand />
        <h1 className="mt-6 text-xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/**
 * Ziel der Links aus den E-Mails (Passwort vergessen, E-Mail ändern). Eingelöst wird erst mit dem Knopf (POST),
 * damit Link-Scanner von Mailprogrammen den einmaligen Link nicht beim Vorabruf verbrauchen.
 */
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/bestaetigen">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  if (result.config.publicDemo) redirect("/login");
  const { token_hash, type, code, ergebnis } = await searchParams;

  if (ergebnis === "email-teil") {
    return (
      <Frame title="Erster Link bestätigt">
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          Danke! Öffne jetzt noch den Link in der E-Mail an die andere Adresse. Erst dann gilt deine neue E-Mail-Adresse.
        </p>
        <p className="mt-4 text-sm">
          <Link href="/einstellungen#konto" className="underline">
            Zu den Einstellungen
          </Link>
        </p>
      </Frame>
    );
  }

  const tokenHash = typeof token_hash === "string" ? token_hash : undefined;
  if (type === "email_change" && tokenHash) {
    return (
      <Frame title="Neue E-Mail-Adresse bestätigen">
        <p className="mt-1 text-sm text-muted-foreground">Du hast eine neue E-Mail-Adresse für dein Konto bei Tresen AI angegeben. Bestätige sie hier.</p>
        <form action={confirmEmailChange} className="mt-6">
          <input type="hidden" name="token_hash" value={tokenHash} />
          <Button type="submit" className="h-10 w-full">
            E-Mail-Adresse bestätigen
          </Button>
        </form>
      </Frame>
    );
  }

  const pkceCode = typeof code === "string" ? code : undefined;
  if ((!tokenHash || type !== "recovery") && !pkceCode) redirect("/passwort-vergessen?grund=abgelaufen");
  return (
    <Frame title="Passwort zurücksetzen">
      <p className="mt-1 text-sm text-muted-foreground">Du hast einen Link zum Zurücksetzen angefordert. Im nächsten Schritt legst du ein neues Passwort fest.</p>
      <form action={confirmRecovery} className="mt-6">
        {tokenHash ? <input type="hidden" name="token_hash" value={tokenHash} /> : <input type="hidden" name="code" value={pkceCode} />}
        <Button type="submit" className="h-10 w-full">
          Weiter zum neuen Passwort
        </Button>
      </form>
    </Frame>
  );
}
