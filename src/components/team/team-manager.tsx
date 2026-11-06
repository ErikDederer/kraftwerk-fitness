"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Copy, LoaderCircle, MailPlus, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/time";
import { inviteMember, removeMember, revokeInvitation } from "@/server/actions/team";

type Member = { userId: string; name: string; role: "owner" | "admin" | "staff"; roleLabel: string };
type Invitation = { id: string; email: string; roleLabel: string; expiresAt: string };

/** Team: Mitglieder, offene Einladungen und „Teammitglied einladen“ (nur Inhaber·in/Admin sehen diese Seite). */
export function TeamManager({ members, invitations, currentUserId, isDemo }: { members: Member[]; invitations: Invitation[]; currentUserId: string; isDemo: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      toast.success(success);
      router.refresh();
    });

  return (
    <div className="space-y-5">
      <ul className="divide-y text-sm" aria-label="Teammitglieder">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 truncate">
              {m.name}
              {m.userId === currentUserId && <span className="text-muted-foreground"> (du)</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground">{m.roleLabel}</span>
              {m.role !== "owner" && m.userId !== currentUserId && (
                <RemoveMember name={m.name} onConfirm={() => run(() => removeMember(m.userId), `${m.name} entfernt.`)} pending={pending} />
              )}
            </span>
          </li>
        ))}
      </ul>

      {invitations.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium">Eingeladen</h3>
          <ul className="divide-y text-sm" aria-label="Offene Einladungen">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0">
                  <span className="break-all">{i.email}</span>{" "}
                  <span className="text-muted-foreground">
                    · {i.roleLabel} · gültig bis {formatDateTime(i.expiresAt)}
                  </span>
                </span>
                <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={pending} onClick={() => run(() => revokeInvitation(i.id), "Einladung zurückgezogen.")}>
                  Zurückziehen
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <InviteForm isDemo={isDemo} onDone={() => router.refresh()} />
    </div>
  );
}

function RemoveMember({ name, onConfirm, pending }: { name: string; onConfirm: () => void; pending: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={`${name} entfernen`} className="text-muted-foreground">
          <UserMinus aria-hidden />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{name} entfernen?</DialogTitle>
          <DialogDescription>
            {name} kann sich danach nicht mehr für deinen Betrieb anmelden. Gespräche, die {name} gerade betreut, gehen zurück an das Team.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Abbrechen</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
          >
            Entfernen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteForm({ isDemo, onDone }: { isDemo: boolean; onDone: () => void }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"staff" | "admin">("staff");
  const [result, setResult] = useState<{ link: string; emailed: boolean; email: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await inviteMember({ email, role });
      if (!r.ok || !r.data) return void toast.error(r.ok ? "Einladung nicht möglich." : r.error);
      setResult({ ...r.data, email });
      toast.success(r.data.emailed ? `Einladung an ${email} verschickt.` : "Einladung erstellt.");
      setEmail("");
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border p-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="flex items-center gap-2 text-sm font-medium">
        <MailPlus className="size-4" aria-hidden /> Teammitglied einladen
      </h3>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <label htmlFor={`${id}-email`} className="text-sm">
            E-Mail
          </label>
          <Input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@beispiel.de" required maxLength={200} />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm">Rolle</legend>
          <div className="flex gap-1.5">
            {(
              [
                ["staff", "Team"],
                ["admin", "Admin"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-accent/50">
                <input type="radio" name={`${id}-role`} value={value} checked={role === value} onChange={() => setRole(value)} className="accent-primary" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <p className="text-xs text-muted-foreground">Team beantwortet Gespräche und pflegt Termine. Admin darf zusätzlich Einstellungen ändern und einladen.</p>
      <Button type="submit" size="sm" disabled={pending || !email.trim()}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />} Einladen
      </Button>
      {result && (
        <div role="status" className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <p>
            {result.emailed
              ? `Wir haben ${result.email} eine E-Mail geschickt. Falls sie nicht ankommt, schick diesen Link:`
              : isDemo
                ? "Demo: Es wird keine E-Mail verschickt. So sieht der Einladungslink aus:"
                : `Die E-Mail konnte nicht verschickt werden. Schick ${result.email} diesen Link:`}
          </p>
          <code className="block rounded bg-card p-2 text-xs break-all">{result.link}</code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard.writeText(result.link).then(
                () => toast.success("Link kopiert."),
                () => toast.error("Kopieren nicht möglich – markiere den Link und kopiere ihn von Hand."),
              )
            }
          >
            <Copy aria-hidden /> Link kopieren
          </Button>
        </div>
      )}
    </form>
  );
}
