import { ImageResponse } from "next/og";
import { isLandingSlug } from "@/domain/landing";
import { getConfigResult } from "@/server/config";
import { getLanding } from "@/server/landing";
import { createUserClient } from "@/server/supabase/clients";

export const alt = "Tresen AI – Die KI-Rezeption für deinen Betrieb";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Vorschaubild je Branche (Titel + Kernsatz) – erzeugt aus den Inhalten des Branchenpakets. */
export default async function Image({ params }: { params: Promise<{ branche: string }> }) {
  const { branche } = await params;
  let title = "Die KI-Rezeption für deinen Betrieb";
  let headline = "Anfragen beantworten, buchen, Kund·innen zurückholen.";
  if (isLandingSlug(branche) && getConfigResult().ok) {
    const data = await getLanding(await createUserClient(), branche);
    if (data) {
      title = data.pkg.landing.title;
      headline = data.pkg.landing.headline;
    }
  }
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#f6faf7", color: "#10221a" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ width: 64, height: 64, borderRadius: 16, background: "#157a43", display: "flex" }} />
          <div style={{ fontSize: 36, fontWeight: 700 }}>Tresen AI</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 34, color: "#157a43", fontWeight: 600 }}>{title}</div>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1 }}>{headline}</div>
        </div>
        <div style={{ fontSize: 28, color: "#4b5f55" }}>WhatsApp · Instagram · Website · 14 Tage kostenlos testen</div>
      </div>
    ),
    size,
  );
}
