import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Nachrichten" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Nachrichten" description="Gespräche mit Interessenten und Mitgliedern" />
      <EmptyState icon={MessagesSquare} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
