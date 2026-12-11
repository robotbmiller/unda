import { describe, expect, it } from "vitest";
import { drumForGmKey, sketchToScore } from "../src/midi/revocalize";
import { midiToSketch } from "../src/midi/import";
import { scoreToMidi } from "../src/midi/export";
import { createSession } from "../src/session";

describe("drumForGmKey", () => {
  it("maps the GM percussion families onto the kit", () => {
    expect(drumForGmKey(36)).toBe("kick");
    expect(drumForGmKey(35)).toBe("kick");
    expect(drumForGmKey(38)).toBe("snare");
    expect(drumForGmKey(39)).toBe("snare"); // clap
    expect(drumForGmKey(42)).toBe("hat");
    expect(drumForGmKey(46)).toBe("hat"); // open hat
    expect(drumForGmKey(49)).toBe("snare"); // crash
    expect(drumForGmKey(56)).toBe("snare"); // cowbell
    expect(drumForGmKey(70)).toBe("hat"); // shaker
  });
});

describe("sketchToScore (re-voice)", () => {
  it("round-trips unda's own Score: same notes, in some voice, same loop length", () => {
    for (const seed of [1, 3, 7]) {
      const original = createSession({ seed, humanize: false, intro: false }).nextScore();
      const revoiced = sketchToScore(midiToSketch(scoreToMidi(original)));

      // Every pitched note survives, and the loop covers the material.
      const count = (s: typeof original) => s.parts.reduce((n, p) => n + p.notes.length, 0);
      expect(count(revoiced)).toBe(count(original));
      expect(revoiced.lengthBeats).toBeGreaterThanOrEqual(original.lengthBeats - 1e-6);
      expect(revoiced.beatsPerBar).toBe(original.beatsPerBar);
      expect(revoiced.bpm).toBe(original.bpm);

      // The pitches are the same set (Hz → MIDI → Hz is exact enough to compare).
      const pitches = (s: typeof original) =>
        s.parts
          .flatMap((p) => p.notes.map((n) => Math.round(69 + 12 * Math.log2(n.freq / 440))))
          .sort((a, b) => a - b);
      expect(pitches(revoiced)).toEqual(pitches(original));

      // Drums keep their count and land on the kit.
      expect(revoiced.drums.length).toBe(original.drums.length);
      for (const hit of revoiced.drums) expect(["kick", "snare", "hat"]).toContain(hit.drum);
    }
  });

  it("assigns voices by register: low notes bass, middle pad, high lead/arp", () => {
    const score = sketchToScore({
      bpm: 120,
      beatsPerBar: 4,
      tracks: [
        {
          name: "mixed",
          channel: 0,
          isDrums: false,
          notes: [
            { startBeat: 0, durationBeats: 1, freq: 130.81, velocity: 0.8 }, // C3 → bass
            { startBeat: 0, durationBeats: 1, freq: 261.63, velocity: 0.8 }, // C4 → pad
            { startBeat: 0, durationBeats: 1, freq: 523.25, velocity: 0.8 }, // C5 → lead
            { startBeat: 1, durationBeats: 0.25, freq: 784, velocity: 0.8 }, // G5 short → arp
          ],
        },
      ],
    });
    const voiceOf = (hz: number) =>
      score.parts.find((p) => p.notes.some((n) => Math.abs(n.freq - hz) < 0.5))?.voice;
    expect(voiceOf(130.81)).toBe("bass");
    expect(voiceOf(261.63)).toBe("pad");
    expect(voiceOf(523.25)).toBe("lead");
    expect(voiceOf(784)).toBe("arp");
  });

  it("is deterministic, well-formed, and clamps notes inside the loop", () => {
    const sketch = midiToSketch(
      scoreToMidi(createSession({ seed: 5, humanize: false }).nextScore()),
    );
    const a = sketchToScore(sketch);
    const b = sketchToScore(sketch);
    expect(a).toEqual(b);
    for (const part of a.parts) {
      for (const n of part.notes) {
        expect(n.startBeat).toBeGreaterThanOrEqual(0);
        expect(n.startBeat).toBeLessThan(a.lengthBeats);
        expect(n.startBeat + n.durationBeats).toBeLessThanOrEqual(a.lengthBeats + 1e-6);
        expect(n.durationBeats).toBeGreaterThan(0);
        expect(n.velocity).toBeGreaterThan(0);
        expect(n.velocity).toBeLessThanOrEqual(1);
      }
    }
    expect(a.rootMidi).toBeGreaterThanOrEqual(36);
    expect(a.rootMidi).toBeLessThanOrEqual(84);
  });

  it("an empty sketch still yields a valid one-bar score", () => {
    const s = sketchToScore({ bpm: 100, beatsPerBar: 4, tracks: [] });
    expect(s.bars).toBe(1);
    expect(s.parts).toEqual([]);
    expect(s.drums).toEqual([]);
  });
});
