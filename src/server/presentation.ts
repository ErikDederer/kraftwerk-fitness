import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { PRESENTATION_COOKIE } from "@/domain/presentation";

/** Ist der Präsentationsmodus für diese Sitzung eingeschaltet? (Cookie, nur Anzeige.) */
export const presentationMode = cache(async (): Promise<boolean> => {
  try {
    return (await cookies()).get(PRESENTATION_COOKIE)?.value === "1";
  } catch {
    // außerhalb einer Anfrage (Tests, Jobs)
    return false;
  }
});
