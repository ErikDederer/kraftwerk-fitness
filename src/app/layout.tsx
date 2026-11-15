import { connection } from "next/server";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// next/font lädt die Schriften zur Build-Zeit und liefert sie selbst aus –
// keine Laufzeit-Anfragen an Google.
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  // Basis für kanonische Adressen und Vorschaubilder der öffentlichen Seiten
  metadataBase: new URL(process.env.APP_BASE_URL ?? "http://localhost:3000"),
  title: { default: "Tresen AI", template: "%s · Tresen AI" },
  description: "Die KI-Rezeption für Dienstleister: beantwortet Anfragen, bucht Termine, Tische und Zimmer und holt Kund·innen zurück – über WhatsApp, Instagram und die Website.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f6faf7",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Nonce-CSP braucht dynamisches Rendern: Erst zur Anfrage steht der Nonce fest (src/proxy.ts)
  await connection();
  return (
    <html lang="de" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="min-h-full">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster position="bottom-right" richColors closeButton />
      </body>
    </html>
  );
}
