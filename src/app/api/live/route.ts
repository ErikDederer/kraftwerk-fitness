import { randomUUID } from "node:crypto";
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { getStaffContext } from "@/server/auth/context";
import { getConfig } from "@/server/config";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Verbindungen enden nach 5 Minuten; EventSource verbindet sich selbst neu (keine hängenden Streams). */
const MAX_LIFETIME_MS = 5 * 60_000;
const KEEPALIVE_MS = 20_000;
const POLL_MS = 3_000;

/** Ein Realtime-Client je Server-Prozess (Service-Rolle; gefiltert wird je Betrieb/Gespräch). */
let realtime: SupabaseClient | null = null;
function realtimeClient(): SupabaseClient {
  if (!realtime) {
    const cfg = getConfig();
    realtime = createClient(cfg.supabase.url, cfg.supabase.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return realtime;
}

/**
 * Server-Sent Events für die Gesprächsansicht. Sendet nur Ereignisnamen („message“, „conversation“, „list“),
 * nie Inhalte – die lädt der Browser danach über RLS-geschützte Server-Aktionen.
 * Realtime (Supabase) bevorzugt; ohne Realtime fragt der Server alle 3 s ab.
 */
export async function GET(req: Request) {
  const ctx = await getStaffContext();
  if (!ctx) return new Response("Bitte melde dich an.", { status: 401 });
  const c = new URL(req.url).searchParams.get("c");
  const conversationId = c && UUID_RE.test(c) ? c : null;
  if (conversationId) {
    const { data } = await ctx.db.from("conversations").select("id").eq("business_id", ctx.businessId).eq("id", conversationId).maybeSingle();
    if (!data) return new Response("Nicht gefunden.", { status: 404 });
  }
  const businessId = ctx.businessId;
  const db = ctx.db;
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: string) => {
        if (!closed) controller.enqueue(encoder.encode(`event: ${event}\ndata: {}\n\n`));
      };
      const comment = (text: string) => {
        if (!closed) controller.enqueue(encoder.encode(`: ${text}\n\n`));
      };
      comment("verbunden");

      let channel: RealtimeChannel | null = null;
      let poll: ReturnType<typeof setInterval> | undefined;
      let lastMessage = "";
      let lastConversation = "";

      const startPolling = () => {
        if (poll || closed) return;
        const check = async () => {
          const [m, v] = await Promise.all([
            conversationId
              ? db.from("messages").select("created_at").eq("business_id", businessId).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(1).maybeSingle()
              : Promise.resolve({ data: null }),
            db.from("conversations").select("id, status, last_message_at").eq("business_id", businessId).order("last_message_at", { ascending: false }).limit(1).maybeSingle(),
          ]);
          const mk = m.data?.created_at ?? "";
          const vk = `${v.data?.id ?? ""}|${v.data?.status ?? ""}|${v.data?.last_message_at ?? ""}`;
          if (lastMessage && mk !== lastMessage) send("message");
          if (lastConversation && vk !== lastConversation) send("list");
          lastMessage = mk;
          lastConversation = vk;
        };
        void check();
        poll = setInterval(() => void check().catch(() => {}), POLL_MS);
      };

      try {
        channel = realtimeClient()
          .channel(`live:${businessId}:${randomUUID()}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "conversations", filter: `business_id=eq.${businessId}` }, (payload) => {
            send("list");
            const row = (payload.new ?? payload.old) as { id?: string } | null;
            if (conversationId && row?.id === conversationId) send("conversation");
          });
        if (conversationId) {
          channel = channel.on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
            (payload) => {
              if ((payload.new as { business_id?: string }).business_id === businessId) send("message");
            },
          );
        }
        channel.subscribe((status) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") startPolling();
        });
      } catch {
        startPolling();
      }

      const keepalive = setInterval(() => comment("ping"), KEEPALIVE_MS);
      const lifetime = setTimeout(() => cleanup(), MAX_LIFETIME_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        clearInterval(poll);
        clearTimeout(lifetime);
        if (channel) void realtimeClient().removeChannel(channel);
        try {
          controller.close();
        } catch {
          // bereits geschlossen
        }
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
