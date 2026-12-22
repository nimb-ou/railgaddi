import { describe, expect, it } from "vitest";
import { href, parse } from "../src/app/router";
import { net, slugs } from "./load";

const url = (path: string) => new URL(path, "https://railgaddi.in");

describe("addresses", () => {
  it("round-trips every kind of view", () => {
    const routes = [
      {},
      { origin: "bengaluru" },
      { origin: "bengaluru", place: "mysuru" },
      { origin: "bengaluru", place: "mysuru", train: "12007" },
      { origin: "bengaluru", place: "amritsar", journey: "22691-12013" },
      { origin: "bengaluru", place: "amritsar", journey: "22691-12013", train: "12013" },
      { place: "hampi" },
      { discover: "" },
      { saved: true },
      { discover: "konkan-railway" },
      { origin: "delhi", within: 360, leave: "2h" as const },
      { origin: "bengaluru", within: 480, leave: "weekend" as const, mood: "hills" as const, good: true },
    ];
    for (const r of routes) expect(parse(url(href(r)))).toEqual(r);
  });

  it("tolerates a missing trailing slash and ignores junk", () => {
    expect(parse(url("/from/bengaluru/to/mysuru"))).toEqual({ origin: "bengaluru", place: "mysuru" });
    expect(parse(url("/from/bengaluru/?leave=soon&within=-3"))).toEqual({ origin: "bengaluru" });
    expect(parse(url("/from/bengaluru/?mood=moon&good=yes"))).toEqual({ origin: "bengaluru" });
  });

  it("doesn't trip over a date that isn't one, or a broken % code", () => {
    for (const d of ["2026-99-99", "2026-02-30", "soon"]) expect(parse(url(`/trip/?stops=delhi,agra&date=${d}`)).trip?.date).toBe("");
    expect(parse(url("/trip/?stops=delhi,agra&date=2028-02-29")).trip?.date).toBe("2028-02-29");
    expect(() => parse(url("/from/%E0%A4%A/"))).not.toThrow();
  });

  it("opens links made before a station or a state was renamed", () => {
    for (const [old, now] of [["allahabad-chheoki", "PCOI"], ["hoshangabad", "NDPM"], ["gurgaon", "GGN"], ["ALD", "PRYJ"], ["shimoga-town", "SMET"], ["KNWF", "KNW"]]) {
      const p = slugs.find(old);
      expect(p?.stations.map((s) => net.stations[s].code), old).toContain(now);
    }
  });

  it("lists a station once, whatever codes it has had", () => {
    for (const n of ["Ujjain", "Khandwa", "Ratlam", "Gonda"]) {
      expect([...net.places.values()].filter((p) => p.halts && new RegExp(`^${n}( Junction| Jn)?$`).test(p.name)), n).toHaveLength(1);
    }
  });

  it("gives every place a unique address that leads back to it", () => {
    const seen = new Set<string>();
    for (const p of net.places.values()) {
      const s = slugs.of(p);
      expect(s).toMatch(/^[a-z0-9-]+$/);
      expect(seen.has(s), s).toBe(false);
      seen.add(s);
      expect(slugs.find(s)).toBe(p);
    }
  });
});
