/**
 * Schlanker Client für die Chatwoot Application API (nur Endpunkte, die für Agent-Bot-Tokens
 * freigegeben sind: Nachrichten, Status, Team-Zuweisung, Labels).
 * Im Demo-Modus wird ausschließlich der Mock verwendet – es verlassen keine Nachrichten das System.
 */

export type ChatwootStatus = "open" | "pending" | "resolved";

export interface ChatwootClient {
  readonly kind: "http" | "mock";
  sendMessage(conversationId: number, content: string, opts?: { private?: boolean; template?: MessageTemplateRef }): Promise<{ id: number }>;
  toggleStatus(conversationId: number, status: ChatwootStatus): Promise<void>;
  assignTeam(conversationId: number, teamId: number): Promise<void>;
  addLabels(conversationId: number, labels: string[]): Promise<void>;
}

/** Freigegebene WhatsApp-Vorlage für Nachrichten außerhalb des 24-Stunden-Fensters. */
export type MessageTemplateRef = { name: string; language: string; category: string; params: string[] };

export class ChatwootApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ChatwootApiError";
  }
}

export function createChatwootHttpClient(opts: {
  baseUrl: string;
  accountId: number;
  token: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): ChatwootClient {
  const doFetch = opts.fetch ?? fetch;
  const base = `${opts.baseUrl.replace(/\/$/, "")}/api/v1/accounts/${opts.accountId}/conversations`;

  async function call<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T> {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json", api_access_token: opts.token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      cache: "no-store",
    });
    if (!res.ok) {
      // Keine Antwortinhalte protokollieren (können personenbezogene Daten enthalten)
      throw new ChatwootApiError(res.status, `Chatwoot ${method} ${path.replace(/\d+/g, ":id")} → ${res.status}`);
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    kind: "http",
    async sendMessage(conversationId, content, o) {
      const r = await call<{ id: number }>(`/${conversationId}/messages`, "POST", {
        content,
        message_type: "outgoing",
        private: o?.private ?? false,
        ...(o?.template
          ? {
              template_params: {
                name: o.template.name,
                category: o.template.category.toUpperCase(),
                language: o.template.language,
                processed_params: Object.fromEntries(o.template.params.map((p, i) => [String(i + 1), p])),
              },
            }
          : {}),
      });
      return { id: Number(r.id) };
    },
    async toggleStatus(conversationId, status) {
      await call(`/${conversationId}/toggle_status`, "POST", { status });
    },
    async assignTeam(conversationId, teamId) {
      await call(`/${conversationId}/assignments`, "POST", { team_id: teamId });
    },
    async addLabels(conversationId, labels) {
      // POST ersetzt die Liste → vorhandene Labels zuerst lesen
      const current = await call<{ payload?: string[] }>(`/${conversationId}/labels`, "GET");
      const merged = [...new Set([...(current.payload ?? []), ...labels])];
      await call(`/${conversationId}/labels`, "POST", { labels: merged });
    },
  };
}

export type MockCall = { method: keyof Omit<ChatwootClient, "kind">; conversationId: number; args: unknown[] };

/** Mock für Demo und Tests: zeichnet Aufrufe auf, sendet nichts. */
export function createChatwootMockClient(log: MockCall[] = [], opts: { failWith?: Error } = {}): ChatwootClient & { calls: MockCall[] } {
  let nextId = 900_000;
  const record = (method: MockCall["method"], conversationId: number, ...args: unknown[]) => {
    if (opts.failWith) throw opts.failWith;
    log.push({ method, conversationId, args });
  };
  return {
    kind: "mock",
    calls: log,
    async sendMessage(conversationId, content, o) {
      record("sendMessage", conversationId, content, o ?? {});
      return { id: nextId++ };
    },
    async toggleStatus(conversationId, status) {
      record("toggleStatus", conversationId, status);
    },
    async assignTeam(conversationId, teamId) {
      record("assignTeam", conversationId, teamId);
    },
    async addLabels(conversationId, labels) {
      record("addLabels", conversationId, labels);
    },
  };
}
