import { describe, expect, it } from "vitest";
import { isAuthorizedBearer } from "@/server/scheduler/auth";
import { runSchedulerTick, type SchedulerJob } from "@/server/scheduler/tick";

const SECRET = "x".repeat(40);

describe("Scheduler-Autorisierung", () => {
  it("akzeptiert nur das exakte Bearer-Secret", () => {
    expect(isAuthorizedBearer(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorizedBearer(`Bearer ${SECRET}y`, SECRET)).toBe(false);
    expect(isAuthorizedBearer(SECRET, SECRET)).toBe(false);
    expect(isAuthorizedBearer(null, SECRET)).toBe(false);
  });

  it("ohne konfiguriertes Secret ist alles gesperrt", () => {
    expect(isAuthorizedBearer("Bearer ", undefined)).toBe(false);
    expect(isAuthorizedBearer("Bearer abc", "")).toBe(false);
  });
});

describe("Scheduler-Takt", () => {
  it("ein fehlerhafter Job stoppt die anderen nicht", async () => {
    const ran: string[] = [];
    const jobs: SchedulerJob[] = [
      { name: "a", run: async () => { ran.push("a"); throw new Error("kaputt"); } },
      { name: "b", run: async () => { ran.push("b"); return { done: 1 }; } },
    ];
    const results = await runSchedulerTick({} as never, new Date(), { businessScope: "all" } as never, jobs);
    expect(ran).toEqual(["a", "b"]);
    expect(results).toEqual([
      { job: "a", ok: false },
      { job: "b", ok: true, detail: { done: 1 } },
    ]);
  });
});
