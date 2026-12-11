import { describe, expect, it } from "vitest";
import { midiToSketch } from "../src/midi/import";
import { freqToMidi, scoreToMidi } from "../src/midi/export";
import { createSession } from "../src/session";

/** Bytes for a tiny hand-built SMF: header + one track carrying `events`. */
function smf(events: number[], division = 480): Uint8Array {
  const track = [...events, 0x00, 0xff, 0x2f, 0x00];
  return Uint8Array.from([
    0x4d,
    0x54,
    0x68,
    0x64,
    0,
    0,
    0,
    6,
    0,
    1,
    0,
    1,
    division >> 8,
    division & 0xff,
    0x4d,
    0x54,
    0x72,
    0x6b,
    (track.length >>> 24) & 0xff,
    (track.length >>> 16) & 0xff,
    (track.length >>> 8) & 0xff,
    track.length & 0xff,
    ...track,
  ]);
}

describe("midiToSketch", () => {
  it("round-trips what scoreToMidi wrote (notes, tempo, meter)", () => {
    const score = createSession({ seed: 3, humanize: false }).nextScore();
    const sketch = midiToSketch(scoreToMidi(score));
    expect(sketch.bpm).toBeCloseTo(score.bpm, 0);
    expect(sketch.beatsPerBar).toBe(score.beatsPerBar);
    const pitched = sketch.tracks.filter((t) => !t.isDrums);
    expect(pitched.length).toBe(score.parts.length);
    for (const part of score.parts) {
      const track = pitched.find((t) =>
        t.notes.some((n) => n.drum === undefined && t.notes.length === part.notes.length),
      );
      expect(track).toBeDefined();
      const expected = part.notes.map((n) => freqToMidi(n.freq)).sort((a, b) => a - b);
      const got = track!.notes.map((n) => freqToMidi(n.freq)).sort((a, b) => a - b);
      expect(got).toEqual(expected);
    }
    // Onsets survive to the nearest sixteenth.
    const firstStart = Math.min(...pitched.flatMap((t) => t.notes.map((n) => n.startBeat)));
    const expectedFirst = Math.min(...score.parts.flatMap((p) => p.notes.map((n) => n.startBeat)));
    expect(firstStart).toBeCloseTo(expectedFirst, 1);
  });

  it("keeps drum notes apart on their own track", () => {
    let seen = false;
    for (let seed = 0; seed < 20 && !seen; seed++) {
      const score = createSession({ seed, humanize: false, intro: false }).nextScore();
      if (score.drums.length === 0) continue;
      const sketch = midiToSketch(scoreToMidi(score));
      const drumTrack = sketch.tracks.find((t) => t.isDrums);
      if (!drumTrack) continue;
      seen = true;
      expect(drumTrack.notes.length).toBe(score.drums.length);
      for (const n of drumTrack.notes) expect([36, 38, 42]).toContain(n.drum);
    }
    expect(seen).toBe(true);
  });

  it("reads running status and a note-off written as velocity 0", () => {
    // on C4 @0, on E4 @240 (running status), off C4 @480 (running status, vel 0), off E4 @720
    const bytes = smf([
      0x00, 0x90, 60, 100, 0x81, 0x70, 64, 90, 0x81, 0x70, 60, 0, 0x81, 0x70, 64, 0,
    ]);
    const sketch = midiToSketch(bytes);
    const notes = sketch.tracks[0]!.notes;
    expect(notes.length).toBe(2);
    const c4 = notes.find((n) => Math.round(12 * Math.log2(n.freq / 440) + 69) === 60)!;
    expect(c4.startBeat).toBe(0);
    expect(c4.durationBeats).toBe(1); // 480 ticks = one quarter
  });

  it("rejects a non-MIDI file", () => {
    expect(() => midiToSketch(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(RangeError);
  });
});
