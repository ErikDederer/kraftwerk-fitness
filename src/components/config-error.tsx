import { TriangleAlert } from "lucide-react";

/**
 * Sichere Fehlerseite bei unvollständiger Konfiguration.
 * In Production werden keine Details angezeigt, in Entwicklung nur Variablennamen.
 */
export function ConfigError({ problems }: { problems: string[] }) {
  const showDetails = process.env.NODE_ENV !== "production";
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div className="max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2 text-destructive">
          <TriangleAlert className="size-5" aria-hidden />
          <h1 className="text-lg font-semibold">Konfiguration unvollständig</h1>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Die Anwendung wurde aus Sicherheitsgründen nicht gestartet. Es wird weder ein
          Demo-Modus aktiviert noch die Anmeldung umgangen.
        </p>
        {showDetails && (
          <ul className="mt-4 list-disc space-y-1 pl-5 font-mono text-xs">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
