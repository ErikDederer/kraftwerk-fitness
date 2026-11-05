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
  title: { default: "Tresen AI", template: "%s · Tresen AI" },
  description: "KI-Assistenz für Fitnessstudios: Anfragen, Probetrainings und Kunden zurückholen über WhatsApp, Instagram und Website",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f6faf7",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="min-h-full">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster position="bottom-right" richColors closeButton />
      </body>
    </html>
  );
}
