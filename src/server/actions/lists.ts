"use server";

import { z } from "zod";
import { isConversationStatus } from "@/domain/labels";
import { AuthorizationError, requireStaff } from "@/server/auth/context";
import { listContacts, parseContactFilter, type ContactRow } from "@/server/queries/contacts";
import {
  listConversations,
  loadOlderMessages,
  type ConversationListItem,
  type ThreadMessage,
} from "@/server/queries/inbox";

/**
 * Nachladen langer Listen (Keyset-Cursor statt OFFSET). Jede Aktion prüft die Sitzung;
 * Abfragen laufen mit dem Nutzer-Client (RLS) und zusätzlich business-gebunden.
 */

const uuid = z.uuid();
const cursor = z.string().max(120);

type Page<T> = { ok: true; items: T[]; nextCursor: string | null } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof AuthorizationError ? e.message : "Laden nicht möglich." };
}

export async function fetchOlderMessages(conversationId: string, before: string): Promise<Page<ThreadMessage>> {
  try {
    const ctx = await requireStaff();
    if (!uuid.safeParse(conversationId).success || !cursor.safeParse(before).success) return { ok: false, error: "Ungültige Anfrage." };
    const r = await loadOlderMessages(ctx, conversationId, before);
    return { ok: true, items: r.messages, nextCursor: r.olderCursor };
  } catch (e) {
    return fail(e);
  }
}

export async function fetchConversationsPage(input: { q?: string; status?: string; cursor: string | null; test?: boolean }): Promise<Page<ConversationListItem>> {
  try {
    const ctx = await requireStaff();
    if (input.cursor !== null && !cursor.safeParse(input.cursor).success) return { ok: false, error: "Ungültige Anfrage." };
    const r = await listConversations(ctx, {
      q: input.q?.slice(0, 80) || undefined,
      status: isConversationStatus(input.status) ? input.status : undefined,
      cursor: input.cursor,
      test: input.test === true,
    });
    return { ok: true, items: r.items, nextCursor: r.nextCursor };
  } catch (e) {
    return fail(e);
  }
}

export async function fetchContactsPage(input: { q?: string; filter?: string; days?: number; cursor: string }): Promise<Page<ContactRow>> {
  try {
    const ctx = await requireStaff();
    if (!cursor.safeParse(input.cursor).success) return { ok: false, error: "Ungültige Anfrage." };
    const r = await listContacts(ctx, {
      q: input.q?.slice(0, 80) || undefined,
      filter: parseContactFilter(input.filter),
      days: input.days === 30 ? 30 : undefined,
      cursor: input.cursor,
      withCounts: false,
    });
    return { ok: true, items: r.rows, nextCursor: r.nextCursor };
  } catch (e) {
    return fail(e);
  }
}
