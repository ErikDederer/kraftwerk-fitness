import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Datenschutzerklärung" };

export default async function Page() {
  return <LegalPage title="Datenschutzerklärung" />;
}
