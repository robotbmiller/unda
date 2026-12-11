import { describe, expect, it } from "vitest";
import { arrange } from "../src/compose/arranger";
import { makeRng } from "../src/rng";
import { SCALES } from "../src/theory/scales";

const base = {
  parent: SCALES.major,
  raga: SCALES.mohanam,
  rootMidi: 60,
  bars: 8,
  beatsPerBar: 4,
  density: 0.7,
};

/** The beats a part sounds over, as [start, end) spans. */
const spans = (notes: readonly { startBeat: number; durationBeats: number }[]) =>
  notes.map((n) => [n.startBeat, n.startBeat + n.durationBeats] as const);

describe("arp echo role (a duet)", () => {
  it("answers the lead only where the lead is silent (or falls back to the plain arp)", () => {
    let answered = 0;
    for (let seed = 0; seed < 12; seed++) {
      const arpOf = (role: "echo" | "arp") =>
        arrange({ rng: makeRng(seed), ...base, arpRole: role }).parts.find(
          (p) => p.voice === "arp",
        )!.notes;
      const score = arrange({ rng: makeRng(seed), ...base, arpRole: "echo" });
      const lead = spans(score.parts.find((p) => p.voice === "lead")!.notes);
      const echo = arpOf("echo");
      // A duet with no room to answer keeps the plain arp figure (an enabled voice may
      // never fall silent) — the only case where it may sound over the lead.
      const isFallback = JSON.stringify(echo) === JSON.stringify(arpOf("arp"));
      if (isFallback) continue;
      for (const n of echo) {
        answered++;
        const underLead = lead.some(([a, b]) => n.startBeat >= a - 1e-6 && n.startBeat < b - 1e-6);
        expect(underLead).toBe(false);
      }
    }
    expect(answered).toBeGreaterThan(0); // the duet really does sing
  });

  it("is softer and lower than the lead it answers", () => {
    // The first seed whose duet actually sings (rather than falling back).
    const seed = [3, 5, 7, 1, 2, 9].find((s) => {
      const arp = (role: "echo" | "arp") =>
        JSON.stringify(
          arrange({ rng: makeRng(s), ...base, arpRole: role }).parts.find((p) => p.voice === "arp")!
            .notes,
        );
      return arp("echo") !== arp("arp");
    });
    expect(seed).toBeDefined();
    const score = arrange({ rng: makeRng(seed!), ...base, arpRole: "echo" });
    const lead = score.parts.find((p) => p.voice === "lead")!.notes;
    const echo = score.parts.find((p) => p.voice === "arp")!.notes;
    expect(echo.length).toBeGreaterThan(0);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(echo.map((n) => n.velocity))).toBeLessThan(mean(lead.map((n) => n.velocity)));
    expect(mean(echo.map((n) => n.freq))).toBeLessThan(mean(lead.map((n) => n.freq)));
  });
});

describe("bass approach notes", () => {
  it("walks into the next bar on the last half-beat, without overlapping itself", () => {
    let approaches = 0;
    for (let seed = 0; seed < 8; seed++) {
      const score = arrange({
        rng: makeRng(seed),
        ...base,
        bars: 8,
        bassPattern: "rootFifth",
        voices: { arp: false, pad: false, lead: false },
      });
      const bass = [...score.parts.find((p) => p.voice === "bass")!.notes].sort(
        (a, b) => a.startBeat - b.startBeat,
      );
      // The bass never sounds over itself.
      for (let i = 1; i < bass.length; i++) {
        expect(bass[i]!.startBeat).toBeGreaterThanOrEqual(
          bass[i - 1]!.startBeat + bass[i - 1]!.durationBeats - 1e-6,
        );
      }
      // Notes landing on a bar's final half-beat are the approaches.
      approaches += bass.filter((n) => n.startBeat % 4 === 3.5).length;
    }
    expect(approaches).toBeGreaterThan(0);
  });
});

describe("drum depth", () => {
  const drumScore = (extra: Record<string, unknown> = {}) =>
    arrange({ rng: makeRng(2), ...base, ...extra });

  it("adds quiet ghost hits between the main ones, and can be switched off", () => {
    const withGhosts = drumScore().drums;
    const without = drumScore({ ghostNotes: false }).drums;
    const ghosts = withGhosts.filter((h) => h.drum === "snare" && h.velocity < 0.5);
    expect(ghosts.length).toBeGreaterThan(0);
    expect(without.some((h) => h.drum === "snare" && h.velocity < 0.5)).toBe(false);
    // A ghost is a grace, never a strike: far quieter than the backbeat.
    for (const g of ghosts) expect(g.velocity).toBeLessThan(0.25);
  });

  it("feels re-time the groove: half back off, double drive on", () => {
    const count = (feel: "straight" | "half" | "double") =>
      drumScore({ feel }).drums.filter((h) => h.drum === "hat").length;
    expect(count("half")).toBeLessThan(count("straight"));
    expect(count("double")).toBeGreaterThan(count("straight"));
    // Whatever the feel, every hit stays inside the loop.
    for (const feel of ["half", "double"] as const) {
      const score = drumScore({ feel });
      for (const h of score.drums) {
        expect(h.startBeat).toBeGreaterThanOrEqual(0);
        expect(h.startBeat).toBeLessThan(score.lengthBeats);
      }
    }
  });
});
