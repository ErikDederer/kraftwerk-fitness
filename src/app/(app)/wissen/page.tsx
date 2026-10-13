import type { Metadata } from "next";
import { BookOpenText } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Wissen & Regeln" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader title="Wissen & Regeln" description="Informationen und Regeln, auf die Mia zugreift" />
      <EmptyState icon={BookOpenText} title="Noch keine Daten">
        Diese Ansicht wird mit der Datenanbindung gefüllt.
      </EmptyState>
    </div>
  );
}
