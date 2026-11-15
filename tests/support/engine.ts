import { randomUUID } from "node:crypto";
import type { ModelAdapter, ModelResponse } from "@/assistant/types";
import type { AppConfig } from "@/server/config";
import { handleCustomerMessage, type EngineDeps } from "@/server/assistant/engine";
import { serviceDb, type TestDb } from "./db";

export function testConfig(overrides: Partial<AppConfig["assistant"]> = {}): AppConfig {
  return {
    mode: "demo",
    isDemo: true,
    isStaging: false,
    businessScope: "all",
    baseUrl: "http://localhost:3000",
    supabase: {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
      publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      secretKey: process.env.SUPABASE_SECRET_KEY!,
    },
    assistant: {
      provider: "mock",
      maxToolCalls: 4,
      timeoutMs: 5000,
      maxHistoryMessages: 12,
      dailyModelCallLimit: 100,
      ...overrides,
    },
    chatwoot: {},
    costs: {},
  };
}

export function deps(extra: Partial<EngineDeps> = {}): EngineDeps {
  return { db: serviceDb() as EngineDeps["db"], config: testConfig(), ...extra };
}

export function send(businessId: string, conversationId: string, text: string, extra: Partial<EngineDeps> = {}, externalId: string = randomUUID()) {
  return handleCustomerMessage(deps(extra), { businessId, conversationId, text, provider: "simulator", externalId });
}

export async function messagesOf(conversationId: string, db: TestDb = serviceDb()) {
  const { data } = await db.from("messages").select("role, body, meta").eq("conversation_id", conversationId).order("created_at");
  return data ?? [];
}

export async function conversation(conversationId: string) {
  const { data } = await serviceDb().from("conversations").select("*").eq("id", conversationId).single();
  return data!;
}

/** Skriptbares Fake-Modell für Angriffs- und Fehlerfälle. */
export function scriptedModel(steps: ((callIndex: number) => Promise<ModelResponse> | ModelResponse)[], external = false): ModelAdapter & { calls: number } {
  const adapter = {
    name: "scripted",
    isExternal: external,
    calls: 0,
    async complete(_req?: unknown) {
      void _req;
      const step = steps[Math.min(adapter.calls, steps.length - 1)];
      const i = adapter.calls;
      adapter.calls += 1;
      return step(i);
    },
  };
  return adapter;
}
