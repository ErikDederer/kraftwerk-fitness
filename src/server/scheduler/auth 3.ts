import { createHash, timingSafeEqual } from "node:crypto";

/** Prüft „Authorization: Bearer <secret>“ in konstanter Zeit. */
export function isAuthorizedBearer(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = createHash("sha256").update(header.slice(7)).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}
