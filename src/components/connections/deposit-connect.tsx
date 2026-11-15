import { Button } from "@/components/ui/button";

/** Genau ein Knopf: verbinden, Einrichtung fortsetzen oder das eigene Stripe-Dashboard öffnen. */
export function DepositConnect({ state }: { state: "connected" | "error" | "not_connected" }) {
  if (state === "connected") {
    return (
      <Button size="sm" variant="outline" asChild>
        <a href="https://dashboard.stripe.com/" target="_blank" rel="noopener noreferrer">
          Stripe öffnen
        </a>
      </Button>
    );
  }
  return (
    <Button size="sm" asChild>
      {/* normaler Link (kein Client-Routing): Der Server legt das Konto an und leitet zur Einrichtung bei Stripe weiter */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/connect/anzahlung/start">{state === "error" ? "Einrichtung fortsetzen" : "Verbinden"}</a>
    </Button>
  );
}
