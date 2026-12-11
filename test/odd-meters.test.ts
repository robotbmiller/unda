import { describe, expect, it } from "vitest";
import { arrange } from "../src/compose/arranger";
import { buildForm } from "../src/compose/form";
import { makeRng } from "../src/rng";
import { createSession } from "../src/session";
import { SCALES } from "../src/theory/scales";

const base = {
  scale: SCALES.major,
  raga: SCALES.mohanam,
  rootMidi: 60,
  bars: 8,
  beatsPerBar: 4,
  density: 0.5,
  groove: "straight",
  borrow: false,
  secondaryDominants: false,
} as const;

/** A scale degree's semitone offset, for grouping checks. */
const starts = (beats: number) => {
  const out: number[] = [];
  let at = 0;
  const groups = beats === 7 ? [2, 2, 3] : beats === 5 ? [3, 2] : [beats];
  for (const g of groups) {
    out.push(at);
    at += g;
  }
  return out;
};

describe("odd meters", () => {
  it("takes the meter from a 7/8 and a 5/4 groove", () => {
    expect(createSession({ groove: "septuple" }).beatsPerBar).toBe(7);
    expect(createSession({ groove: "quintuple" }).beatsPerBar).toBe(5);
  });

  it("leans on the grouping, not an even midpoint", () => {
    // Strong melody onsets land on the group starts (7 = 2+2+3 → 0,2,4; 5 = 3+2 → 0,3).
    for (const [groove, beats] of [
      ["septuple", 7],
      ["quintuple", 5],
    ] as const) {
      const strong = new Set<number>();
      for (let seed = 0; seed < 25; seed++) {
        const form = buildForm({
          rng: makeRng(seed),
          ...base,
          beatsPerBar: beats,
          groove,
          density: 0.9,
        });
        for (const n of form.motif) if (n.strong) strong.add(n.startBeat % beats);
      }
      for (const b of strong) expect(starts(beats)).toContain(b);
      // An inner group start really is landed on (the midpoint rule could not do this).
      expect([...strong].some((b) => b !== 0)).toBe(true);
    }
  });

  it("arranges valid music in 7/8", () => {
    const score = arrange({ rng: makeRng(3), beatsPerBar: 7, groove: "septuple", bars: 8 });
    expect(score.beatsPerBar).toBe(7);
    for (const h of score.drums) {
      expect(h.startBeat).toBeGreaterThanOrEqual(0);
      expect(h.startBeat).toBeLessThan(score.lengthBeats);
    }
  });
});

describe("tempo arc", () => {
  const bpms = (tempoArc?: "accelerando" | "ritardando") => {
    const s = createSession({ seed: 2, form: "song", ...(tempoArc ? { tempoArc } : {}) });
    return Array.from({ length: s.sections.length }, () => s.nextScore().bpm);
  };

  it("ramps the tempo across the piece: accelerando rises, ritardando falls", () => {
    const flat = bpms();
    const accel = bpms("accelerando");
    const rit = bpms("ritardando");
    // The last section is faster under an accelerando and slower under a ritardando.
    expect(accel[accel.length - 1]).toBeGreaterThan(rit[rit.length - 1]!);
    expect(accel[accel.length - 1]).toBeGreaterThan(flat[flat.length - 1]!);
    expect(rit[rit.length - 1]).toBeLessThan(flat[flat.length - 1]!);
    // The first section is untouched (the arc is 0 at the start).
    expect(accel[0]).toBe(flat[0]);
  });

  it("leaves a kriti alone (a tala does not bend)", () => {
    const s = (tempoArc?: "accelerando") =>
      createSession({ seed: 2, form: "kriti", ...(tempoArc ? { tempoArc } : {}) });
    const a = s();
    const b = s("accelerando");
    expect(Array.from({ length: a.sections.length }, () => a.nextScore().bpm)).toEqual(
      Array.from({ length: b.sections.length }, () => b.nextScore().bpm),
    );
  });
});
