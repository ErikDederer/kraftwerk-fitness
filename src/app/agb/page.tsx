import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Allgemeine Geschäftsbedingungen" };

export default async function Page() {
  return <LegalPage title="Allgemeine Geschäftsbedingungen" />;
}
