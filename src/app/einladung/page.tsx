import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/app-shell/brand";
import { DemoBanner } from "@/components/app-shell/demo-banner";
import { ConfigError } from "@/components/config-error";
import { AcceptInvitationForm } from "@/components/team/accept-invitation-form";
import { Button } from "@/components/ui/button";
import { INVITE_TOKEN_RE } from "@/domain/team";
import { ROLE_LABELS, getSessionUser, type StaffRole } from "@/server/auth/context";
import { logout } from "@/server/auth/actions";
import { getConfigResult } from "@/server/config";
import { createServiceClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Einladung", robots: { index: false } };
export const dynamic = "force-dynamic";

const STATE_TEXT: Record<string, string> = {
  accepted: "Diese Einladung wurde bereits angenommen. Melde dich einfach an.",
  revoked: "Diese Einladung wurde zurückgezogen. Bitte frag die Person, die dich eingeladen hat, nach einer neuen.",
  expired: "Diese Einladung ist abgelaufen. Bitte frag die Person, die dich eingeladen hat, nach einer neuen.",
};

export default async function EinladungPage({ searchParams }: PageProps<"/einladung">) {
  const result = getConfigResult();
  if (!result.ok) return <ConfigError problems={result.problems} />;
  const { token } = await searchParams;
  const valid = typeof token === "string" && INVITE_TOKEN_RE.test(token);
  const { data } = valid ? await createServiceClient().rpc("staff_invitation_preview", { p_token: token }) : { data: null };
  const invite = data?.[0];
  const user = await getSessionUser();
  const sameEmail = Boolean(user?.email && invite && user.email.toLowerCase() === invite.email);

  return (
    <div className="flex min-h-screen flex-col">
      {result.config.isDemo && <DemoBanner />}
      <main id="inhalt" className="grid flex-1 place-items-center p-4">
        <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <Brand />
          {!invite ? (
            <>
              <h1 className="mt-6 text-xl font-semibold">Einladung nicht gefunden</h1>
              <p className="mt-2 text-sm text-muted-foreground">Der Link ist unvollständig oder ungültig. Bitte frag die Person, die dich eingeladen hat, nach einer neuen Einladung.</p>
            </>
          ) : (
            <>
              <h1 className="mt-6 text-xl font-semibold">Einladung zu {invite.business_name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Für {invite.email} · Rolle: {ROLE_LABELS[invite.role as StaffRole] ?? invite.role}
              </p>
              <div className="mt-6">
                {invite.state !== "open" ? (
                  <p className="text-sm">{STATE_TEXT[invite.state] ?? STATE_TEXT.expired}</p>
                ) : user && !sameEmail ? (
                  <div className="space-y-3 text-sm">
                    <p>
                      Du bist als {user.email} angemeldet. Die Einladung gilt für {invite.email} – bitte melde dich ab und mit dieser Adresse an.
                    </p>
                    <form action={logout}>
                      <Button type="submit" variant="outline">
                        Abmelden
                      </Button>
                    </form>
                  </div>
                ) : (
                  <>
                    <AcceptInvitationForm token={token as string} loggedIn={Boolean(user)} />
                    {!user && (
                      <p className="mt-4 text-sm text-muted-foreground">
                        Schon ein Konto?{" "}
                        <Link href={`/login?next=${encodeURIComponent(`/einladung?token=${token}`)}`} className="underline">
                          Anmelden
                        </Link>
                      </p>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
