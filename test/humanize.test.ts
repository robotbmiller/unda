import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Score, arrange } from "../src/compose/arranger";
import { humanize, type HumanizeProfile } from "../src/compose/humanize";
import { makeRng } from "../src/rng";

const base = (seed = 1) => arrange({ rng: makeRng(seed), bars: 8, beatsPerBar: 4 });

describe("humanize", () => {
  it("is deterministic for a given rng seed", () => {
    expect(humanize(base(), makeRng(5))).toEqual(humanize(base(), makeRng(5)));
  });

  it("preserves the slide and shake ornaments — humanizing must not strip gamaka", () => {
    // A note carrying both a meend (slide) and kampita (shake). The arranger produces
    // these; if humanize rebuilds notes from scratch it silently drops them and the whole
    // ornament layer never reaches audio. Nudging timing/velocity must leave them intact.
    const score: Score = {
      bpm: 100,
      beatsPerBar: 4,
      bars: 2,
      lengthBeats: 8,
      rootMidi: 60,
      parts: [
        {
          voice: "lead",
          notes: [
            {
              startBeat: 1,
              durationBeats: 1,
              freq: 440,
              velocity: 0.8,
              slideFromCents: -400,
              slideSeconds: 0.11,
              shakeCents: 120,
              shakeRateHz: 5.5,
              shakeDelaySeconds: 0.1,
            },
          ],
        },
      ],
      drums: [],
    };
    const n = humanize(score, makeRng(2)).parts[0]!.notes[0]!;
    expect(n.slideFromCents).toBe(-400);
    expect(n.slideSeconds).toBe(0.11);
    expect(n.shakeCents).toBe(120);
    expect(n.shakeRateHz).toBe(5.5);
    expect(n.shakeDelaySeconds).toBe(0.1);
  });

  it("leaves pitch and note count untouched", () => {
    const score = base();
    const h = humanize(score, makeRng(3));
    expect(h.parts.map((p) => p.notes.map((n) => n.freq))).toEqual(
      score.parts.map((p) => p.notes.map((n) => n.freq)),
    );
    expect(h.drums.length).toBe(score.drums.length);
  });

  it("keeps every note in-bounds and well-formed, for any seed", () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (arrSeed, humSeed) => {
        const h = humanize(base(arrSeed), makeRng(humSeed));
        for (const part of h.parts) {
          for (const n of part.notes) {
            expect(n.startBeat).toBeGreaterThanOrEqual(0);
            expect(n.startBeat).toBeLessThan(h.lengthBeats);
            expect(n.startBeat + n.durationBeats).toBeLessThanOrEqual(h.lengthBeats + 1e-6);
            expect(n.durationBeats).toBeGreaterThan(0);
            expect(n.velocity).toBeGreaterThan(0);
            expect(n.velocity).toBeLessThanOrEqual(1);
          }
        }
        for (const d of h.drums) {
          expect(d.startBeat).toBeGreaterThanOrEqual(0);
          expect(d.startBeat).toBeLessThan(h.lengthBeats);
          expect(d.velocity).toBeGreaterThan(0);
          expect(d.velocity).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("nudges timing within the configured bound (and actually moves notes)", () => {
    const score = base();
    const h = humanize(score, makeRng(9), { timing: 0.02, velocity: 0.06 });
    let changed = false;
    score.parts.forEach((part, pi) => {
      part.notes.forEach((n, ni) => {
        const hn = h.parts[pi]!.notes[ni]!;
        expect(Math.abs(hn.startBeat - n.startBeat)).toBeLessThanOrEqual(0.02 + 1e-9);
        if (hn.startBeat !== n.startBeat || hn.velocity !== n.velocity) changed = true;
      });
    });
    expect(changed).toBe(true);
  });

  it("locks the humanized output for a fixed seed (golden — pins rng draw order)", () => {
    const h = humanize(base(7), makeRng(7));
    const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
    const compact = h.parts.map((p) => ({
      voice: p.voice,
      notes: p.notes.slice(0, 6).map((n) => [r4(n.startBeat), r4(n.velocity)]),
    }));
    expect(compact).toMatchSnapshot();
  });

  it("profiles run from tight to loose: the spread widens in order", () => {
    const score = base();
    const spread = (profile: HumanizeProfile) => {
      const h = humanize(score, makeRng(11), profile);
      let worst = 0;
      score.parts.forEach((part, pi) => {
        part.notes.forEach((n, ni) => {
          worst = Math.max(worst, Math.abs(h.parts[pi]!.notes[ni]!.startBeat - n.startBeat));
        });
      });
      return worst;
    };
    const tight = spread("tight");
    const natural = spread("natural");
    const live = spread("live");
    const loose = spread("loose");
    expect(tight).toBeLessThanOrEqual(natural);
    expect(natural).toBeLessThanOrEqual(live);
    expect(live).toBeLessThanOrEqual(loose);
    expect(loose).toBeGreaterThan(tight); // it really does widen
  });

  it("natural is exactly the old default (no profile changes nothing)", () => {
    const score = base();
    expect(humanize(score, makeRng(3), "natural")).toEqual(humanize(score, makeRng(3), {}));
  });

  it("a profile never retunes: the pitches are identical whatever the feel", () => {
    const score = base();
    const freqs = (h: typeof score) => h.parts.flatMap((p) => p.notes.map((n) => n.freq));
    for (const profile of ["tight", "natural", "live", "loose"] as const) {
      expect(freqs(humanize(score, makeRng(5), profile))).toEqual(freqs(score));
    }
  });

  it("sits ahead when asked, drags back when asked, and stays in-bounds", () => {
    const score = base();
    const meanShift = (ahead: number) => {
      const h = humanize(score, makeRng(6), { timing: 0.01, ahead });
      const shifts = score.parts.flatMap((part, pi) =>
        part.notes.map((n, ni) => h.parts[pi]!.notes[ni]!.startBeat - n.startBeat),
      );
      return shifts.reduce((a, b) => a + b, 0) / shifts.length;
    };
    expect(meanShift(-0.01)).toBeLessThan(0); // plays on top
    expect(meanShift(0.01)).toBeGreaterThan(0); // settles back
    for (const n of humanize(score, makeRng(6), "loose").parts.flatMap((p) => p.notes)) {
      expect(n.startBeat).toBeGreaterThanOrEqual(0);
    }
  });
});
