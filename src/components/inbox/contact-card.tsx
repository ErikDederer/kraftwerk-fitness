import { BellOff, BellRing, CalendarClock, Megaphone, Phone, WalletCards, Languages } from "lucide-react";
import { isLanguage, LANGUAGE_NAMES } from "@/domain/language";
import Link from "next/link";
import {
  FOLLOWUP_LABELS,
  MEMBERSHIP_LABELS,
  SOURCE_LABELS,
  permissionEvidence,
  type ContactSource,
  type MembershipStatus,
} from "@/domain/labels";
import { lifecycleLabel } from "@/domain/labels";
import type { BranchView } from "@/components/branch/branch-provider";
import { formatDateTime, formatSlotLong } from "@/lib/time";
import type { ConversationDetail } from "@/server/queries/inbox";
import { NotesEditor } from "./notes-editor";
import { PermissionActions } from "@/components/contacts/consent-dialog";

function Row({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm">{children}</div>
      </div>
    </div>
  );
}

export function ContactCard({ detail, branch }: { detail: ConversationDetail; branch: BranchView }) {
  const v = branch.vocabulary;
  const { contact, membership, bookings, permissions, followups, conversation } = detail;
  const perm = (kind: "followup" | "marketing") => permissions.find((p) => p.kind === kind);
  const followupPerm = perm("followup");
  const marketingPerm = perm("marketing");
  const reminder = followups[0];
  const paused = reminder?.status === "scheduled" && (conversation.status === "team_required" || conversation.status === "team_active");
  const membershipStatus = (membership?.status ?? "not_sent") as MembershipStatus;

  return (
    <div className="space-y-5 p-4">
      <div>
        <h2 className="text-base font-semibold">{contact.display_name}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {lifecycleLabel(contact.lifecycle, v)} · {SOURCE_LABELS[contact.source as ContactSource]}
        </p>
        <Link href={`/kontakte?k=${contact.id}`} className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
          Kontaktkarte öffnen
        </Link>
      </div>

      <div className="space-y-3">
        <Row icon={Phone} label="Telefon">
          {contact.phone ? <span className="font-mono text-xs">{contact.phone}</span> : "—"}
        </Row>
        {isLanguage(conversation.language) && conversation.language !== "de" && (
          <Row icon={Languages} label="Sprache">
            {LANGUAGE_NAMES[conversation.language]} – die Assistentin antwortet in dieser Sprache
          </Row>
        )}
        {branch.membershipFlow && (
        <Row icon={WalletCards} label={v.signup ?? "Online-Anmeldung"}>
          {MEMBERSHIP_LABELS[membershipStatus]}
          {membership?.link_sent_at && membershipStatus === "sent" && (
            <span className="mt-1 block text-xs text-muted-foreground">gesendet {formatDateTime(membership.link_sent_at)}</span>
          )}
        </Row>
        )}
        <Row icon={CalendarClock} label={`Kommende ${v.booking_plural}`}>
          {bookings[0] ? (
            <>
              {bookings[0].service} · {formatSlotLong(new Date(bookings[0].startsAt))}
              <span className="block text-xs text-muted-foreground">
                  bei {bookings[0].resource}
                  {bookings[0].isTest && " · Testbuchung – blockiert nichts Echtes"}
                </span>
            </>
          ) : (
            "Nichts gebucht"
          )}
        </Row>
        <Row icon={followupPerm?.status === "revoked" ? BellOff : BellRing} label="Folgenachrichten">
          {followupPerm?.status === "revoked"
            ? "Abgemeldet – keine Erinnerungen"
            : followupPerm?.status === "granted"
              ? "Einmalige Erinnerung erlaubt"
              : "Keine Einwilligung"}
          {reminder && (
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Erinnerung: {paused ? "pausiert (Team zuständig)" : FOLLOWUP_LABELS[reminder.status as keyof typeof FOLLOWUP_LABELS]}
              {reminder.status === "scheduled" && ` · fällig ${formatDateTime(reminder.due_at)}`}
              {reminder.status_reason && ` · ${reminder.status_reason}`}
            </span>
          )}
          {(() => {
            const evidence = permissionEvidence(followupPerm, formatDateTime);
            return evidence && <span className="block text-xs text-muted-foreground">{evidence}</span>;
          })()}
          <PermissionActions contactId={contact.id} name={contact.display_name} kind="followup" status={followupPerm?.status} />
        </Row>
        <Row icon={Megaphone} label="Werbliche Nachrichten">
          {marketingPerm?.status === "revoked" ? "Abgemeldet" : marketingPerm?.status === "granted" ? "Eingewilligt" : "Keine Einwilligung (Standard: aus)"}
          {(() => {
            const evidence = permissionEvidence(marketingPerm, formatDateTime);
            return evidence && <span className="block text-xs text-muted-foreground">{evidence}</span>;
          })()}
          <PermissionActions contactId={contact.id} name={contact.display_name} kind="marketing" status={marketingPerm?.status} />
        </Row>
      </div>

      {conversation.handoffReason && conversation.status !== "ai_active" && (
        <div className="rounded-lg border border-status-team-required/25 bg-status-team-required-bg p-3 text-xs text-status-team-required">
          <span className="font-semibold">Übergabegrund:</span> {conversation.handoffReason}
        </div>
      )}

      <NotesEditor key={contact.id} contactId={contact.id} initial={contact.notes} />
    </div>
  );
}
