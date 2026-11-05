import { describe, expect, it } from "vitest";
import { layoutLanes } from "@/domain/calendar";

describe("Wochenraster: Spalten für überlappende Termine", () => {
  it("einzelne Termine nutzen die volle Breite", () => {
    const r = layoutLanes([
      { id: "a", start: 600, end: 630 },
      { id: "b", start: 630, end: 660 },
    ]);
    expect(r.get("a")).toEqual({ id: "a", lane: 0, lanes: 1 });
    expect(r.get("b")).toEqual({ id: "b", lane: 0, lanes: 1 });
  });

  it("gleichzeitige Termine teilen sich die Breite, freie Spalten werden wiederverwendet", () => {
    const r = layoutLanes([
      { id: "a", start: 600, end: 660 },
      { id: "b", start: 610, end: 640 },
      { id: "c", start: 645, end: 700 },
      { id: "d", start: 800, end: 830 },
    ]);
    expect(r.get("a")).toMatchObject({ lane: 0, lanes: 2 });
    expect(r.get("b")).toMatchObject({ lane: 1, lanes: 2 });
    expect(r.get("c")).toMatchObject({ lane: 1, lanes: 2 });
    expect(r.get("d")).toMatchObject({ lane: 0, lanes: 1 });
  });
});
