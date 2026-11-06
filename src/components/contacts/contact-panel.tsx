import Link from "next/link";
import { BellRing, CalendarClock, Megaphone, MessagesSquare, Phone, ShieldCheck, WalletCards } from "lucide-react";
import { PermissionActions } from "@/components/contacts/consent-dialog";
import { NotesEditor } from "@/components/inbox/notes-editor";
import { MembershipRowActions } from "@/components/membership/row-actions";
import { ContactPrivacyActions } from "@/components/privacy/contact-privacy-actions";
import { Button } from "@/components/ui/button";
import type { BranchView } from "@/components/branch/branch-provider";
import { FOLLOWUP_LABELS, MEMBERSHIP_LABELS, SOURCE_LABELS, permissionEvidence, type ContactSource, type MembershipStatus } from "@/domain/labels";
import { lifecycleLabel } from "@/domain/labels";
import { formatDateTime, formatSlotLong } from "@/lib/time";
import type { ContactDetail } from "@/server/queries/contacts";

function Section({ icon: Icon, title, children }: { icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {title}
      </h3>
      <div className="text-sm">{children}</div>
    </section>
  );
}

/** Kontaktkarte: alles zu einer Person an einem Ort – Anmeldung, Erlaubnisse, Notizen, Datenschutz. */
export function ContactPanel({ detail, isAdmin, isDemo, branch }: { detail: ContactDetail; isAdmin: boolean; isDemo: boolean; branch: BranchView }) {
  const v = branch.vocabulary;
  const { contact, membership, permissions, reminder, appointments, conversation } = detail;
  const permRecord = (kind: "followup" | "marketing") => permissions.find((p) => p.kind === kind);
  const perm = (kind: "followup" | "marketing") => permRecord(kind)?.status;
  const followup = perm("followup");
  const marketing = perm("marketing");
  const status = (membership?.status ?? "not_sent") as MembershipStatus;
  const anonymized = Boolean(contact.anonymized_at);

  return (
    <div className="space-y-5 p-4">
      <div>
        <h2 className="text-lg font-semibold break-words">{contact.display_name}</h2>
        <p className="text-sm text-muted-foreground">
          {anonymized ? `Anonymisiert am ${formatDateTime(contact.anonymized_at!)}` : lifecycleLabel(contact.lifecycle, v)} ·{" "}
          {SOURCE_LABELS[contact.source as ContactSource] ?? contact.source}
        </p>
        {conversation && (
          <Button size="sm" variant="outline" className="mt-3" asChild>
            <Link href={`/gespraeche?c=${conversation.id}`}>
              <MessagesSquare aria-hidden /> Gespräch öffnen
            </Link>
          </Button>
        )}
      </div>

      {!anonymized && (
        <>
          <Section icon={Phone} title="Telefon">
            {contact.phone ? <span className="font-mono text-xs">{contact.phone}</span> : "—"}
          </Section>

          {branch.membershipFlow && (
          <Section icon={WalletCards} title={v.signup ?? "Online-Anmeldung"}>
            <p>{MEMBERSHIP_LABELS[status]}</p>
            {membership?.link_sent_at && <p className="text-xs text-muted-foreground">Link gesendet {formatDateTime(membership.link_sent_at)}</p>}
            {membership?.completed_at && <p className="text-xs text-muted-foreground">Abgeschlossen {formatDateTime(membership.completed_at)}</p>}
            {reminder && (
              <p className="text-xs text-muted-foreground">
                Erinnerung: {FOLLOWUP_LABELS[reminder.status as keyof typeof FOLLOWUP_LABELS] ?? reminder.status}
                {reminder.status === "scheduled" ? ` · fällig ${formatDateTime(reminder.due_at)}` : reminder.status_reason ? ` · ${reminder.status_reason}` : ""}
              </p>
            )}
            {membership && (
              <div className="mt-2 flex justify-start">
                <MembershipRowActions id={membership.id} token={membership.token} status={membership.status} isDemo={isDemo} />
              </div>
            )}
          </Section>
          )}

          <Section icon={CalendarClock} title={`Kommende ${v.booking_plural}`}>
            {appointments[0] ? (
              <>
                {appointments[0].service} · {formatSlotLong(new Date(appointments[0].startsAt))}
                <span className="block text-xs text-muted-foreground">
                  bei {appointments[0].trainer}
                  {appointments[0].isTest && " · Testbuchung – blockiert keinen echten Termin"}
                </span>
              </>
            ) : (
              "Kein Termin"
            )}
          </Section>

          <Section icon={BellRing} title="Erinnerungen">
            {followup === "revoked" ? "Widersprochen" : followup === "granted" ? "Erlaubt (einmalig)" : "Nicht erlaubt"}
            <Evidence text={permissionEvidence(permRecord("followup"), formatDateTime)} />
            <PermissionActions contactId={contact.id} name={contact.display_name} kind="followup" status={followup} />
          </Section>

          <Section icon={Megaphone} title="Werbung">
            {marketing === "revoked" ? "Widersprochen" : marketing === "granted" ? "Eingewilligt" : "Keine Einwilligung"}
            <Evidence text={permissionEvidence(permRecord("marketing"), formatDateTime)} />
            <PermissionActions contactId={contact.id} name={contact.display_name} kind="marketing" status={marketing} />
          </Section>

          <NotesEditor key={contact.id} contactId={contact.id} initial={contact.notes} />
        </>
      )}

      {isAdmin && (
        <Section icon={ShieldCheck} title="Datenschutz">
          <p className="mb-2 text-xs text-muted-foreground">Auskunft als Datei herunterladen oder alle Daten dieser Person entfernen.</p>
          <div className="flex justify-start">
            <ContactPrivacyActions contactId={contact.id} name={contact.display_name} anonymized={anonymized} />
          </div>
        </Section>
      )}
    </div>
  );
}

function Evidence({ text }: { text: string | null }) {
  return text ? <span className="block text-xs text-muted-foreground">{text}</span> : null;
}
