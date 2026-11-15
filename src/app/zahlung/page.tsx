import type { Metadata } from "next";
import { CircleCheck, CircleX } from "lucide-react";

export const metadata: Metadata = { title: "Anzahlung", robots: { index: false, follow: false } };

/** Rücksprung aus dem Stripe-Checkout der Anzahlung – die eigentliche Bestätigung kommt per Webhook im Chat. */
export default async function ZahlungPage({ searchParams }: PageProps<"/zahlung">) {
  const { status } = await searchParams;
  const ok = status === "erfolg";
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 text-center shadow-sm sm:p-8">
        {ok ? <CircleCheck className="mx-auto size-8 text-status-ai" aria-hidden /> : <CircleX className="mx-auto size-8 text-muted-foreground" aria-hidden />}
        <h1 className="mt-4 text-xl font-semibold">{ok ? "Danke für deine Anzahlung" : "Zahlung abgebrochen"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {ok
            ? "Die Bestätigung bekommst du gleich im Chat. Du kannst dieses Fenster schließen."
            : "Es wurde nichts abgebucht. Du kannst den Link aus dem Chat bis zum Ablauf der Frist erneut öffnen."}
        </p>
      </div>
    </main>
  );
}
