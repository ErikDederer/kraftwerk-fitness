import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand } from "@/components/app-shell/brand";
import { ConfigError } from "@/components/config-error";
import { safeNextPath } from "@/domain/team";
import { getConfigResult } from "@/server/config";
import { createUserClient } from "@/server/supabase/clients";
import { CodeForm } from "./code-form";

export const metadata: Metadata = { title: "Code bestätigen" };
export const dynamic = "force-dynamic";

export default async function LoginCodePage({ searchParams }: PageProps<"/login/code">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { next } = await searchParams;
  const safeNext = safeNextPath(next) ?? undefined;
  const db = await createUserClient();
  const { data: user } = await db.auth.getUser();
  if (!user.user) redirect("/login");
  const { data: level } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!level || level.nextLevel !== "aal2" || level.currentLevel === "aal2") redirect(safeNext ?? "/start");

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <Brand />
        <h1 className="mt-6 text-xl font-semibold">Code aus deiner App</h1>
        <p className="mt-1 text-sm text-muted-foreground">Öffne deine Authenticator-App und gib den 6-stelligen Code für Tresen AI ein.</p>
        <div className="mt-6">
          <CodeForm next={safeNext} />
        </div>
      </div>
    </main>
  );
}
