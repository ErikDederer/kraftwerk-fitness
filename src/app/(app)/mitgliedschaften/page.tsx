import type { Metadata } from "next";
import { WalletCards } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Mitgliedschaften" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Mitgliedschaften" description="Anmeldelinks und Abschlussstatus" />
      <EmptyState icon={WalletCards} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
