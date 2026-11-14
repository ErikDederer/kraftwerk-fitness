import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Seite nicht gefunden" };

/** Unbekannte Adresse: ein Satz, ein nächster Schritt. */
export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 text-center shadow-sm sm:p-8">
        <div className="flex justify-center">
          <Brand />
        </div>
        <h1 className="mt-6 text-xl font-semibold">Diese Seite gibt es nicht</h1>
        <p className="mt-2 text-sm text-muted-foreground">Vielleicht ist der Link veraltet oder vertippt. Von der Startseite aus findest du alles wieder.</p>
        <Button asChild className="mt-6">
          <Link href="/start">Zur Startseite</Link>
        </Button>
      </div>
    </main>
  );
}
