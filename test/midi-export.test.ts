import { describe, expect, it } from "vitest";
import { PPQ, freqToMidi, scoreToMidi } from "../src/midi/export";
import { createSession } from "../src/session";

/** Walk an SMF file back into its tracks as absolute-tick events. */
function parseSmf(bytes: Uint8Array) {
  const ascii = (at: number, n: number) => String.fromCharCode(...bytes.slice(at, at + n));
  const u16 = (at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
  const u32 = (at: number) =>
    ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
  expect(ascii(0, 4)).toBe("MThd");
  expect(u32(4)).toBe(6);
  const format = u16(8);
  const count = u16(10);
  const division = u16(12);
  const tracks: {
    notes: { tick: number; channel: number; pitch: number; velocity: number; on: boolean }[];
    tempos: number[];
  }[] = [];
  let at = 14;
  for (let t = 0; t < count; t++) {
    expect(ascii(at, 4)).toBe("MTrk");
    const len = u32(at + 4);
    let i = at + 8;
    const end = i + len;
    let tick = 0;
    let running: number | null = null;
    const notes: { tick: number; channel: number; pitch: number; velocity: number; on: boolean }[] =
      [];
    const tempos: number[] = [];
    while (i < end) {
      // delta time (VLQ)
      let delta = 0;
      for (;;) {
        const b = bytes[i++]!;
        delta = (delta << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      tick += delta;
      let status = bytes[i]!;
      if (status & 0x80) i++;
      else status = running!;
      running = status;
      if (status === 0xff) {
        const type = bytes[i++]!;
        let l = 0;
        for (;;) {
          const b = bytes[i++]!;
          l = (l << 7) | (b & 0x7f);
          if (!(b & 0x80)) break;
        }
        if (type === 0x51) {
          const us = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
          tempos.push(Math.round(60_000_000 / us));
        }
        i += l;
        continue;
      }
      const hi = status & 0xf0;
      if (hi === 0x90 || hi === 0x80) {
        const pitch = bytes[i++]!;
        const velocity = bytes[i++]!;
        notes.push({
          tick,
          channel: status & 0x0f,
          pitch,
          velocity,
          on: hi === 0x90 && velocity > 0,
        });
      } else if (hi === 0xc0) {
        i += 1;
      } else {
        i += 2;
      }
    }
    tracks.push({ notes, tempos });
    at = end;
  }
  return { format, count, division, tracks };
}

describe("scoreToMidi", () => {
  it("writes a well-formed format-1 SMF with the score's tempo and meter", () => {
    const score = createSession({ seed: 3, humanize: false }).nextScore();
    const { format, count, division, tracks } = parseSmf(scoreToMidi(score));
    expect(format).toBe(1);
    expect(division).toBe(PPQ);
    // tempo track + one per pitched voice + drums
    expect(count).toBe(1 + score.parts.length + (score.drums.length > 0 ? 1 : 0));
    expect(tracks[0]!.tempos).toContain(score.bpm);
  });

  it("carries every note as a note-on/off pair at the right tick", () => {
    const score = createSession({ seed: 3, humanize: false }).nextScore();
    const { tracks } = parseSmf(scoreToMidi(score));
    const expected = score.parts.reduce((n, p) => n + p.notes.length, 0);
    const ons = tracks.flatMap((t) => t.notes.filter((n) => n.on));
    expect(ons.length).toBe(expected);
    // Every note-on has a matching note-off at the same pitch on the same channel.
    for (const t of tracks) {
      const offs = t.notes.filter((n) => !n.on);
      for (const on of t.notes.filter((n) => n.on)) {
        expect(offs.some((o) => o.pitch === on.pitch && o.tick >= on.tick)).toBe(true);
      }
    }
    // The first onset sits on the grid (beats × PPQ).
    const firstTick = Math.min(...ons.map((n) => n.tick));
    expect(firstTick % (PPQ / 4)).toBe(0);
  });

  it("puts drums on the GM channel 10 with the GM keys", () => {
    let found: ReturnType<typeof parseSmf> | null = null;
    for (let seed = 0; seed < 20 && !found; seed++) {
      const score = createSession({ seed, humanize: false, intro: false }).nextScore();
      if (score.drums.length === 0) continue;
      const parsed = parseSmf(scoreToMidi(score));
      const drumTrack = parsed.tracks.find((t) => t.notes.some((n) => n.channel === 9));
      if (drumTrack) found = parsed;
    }
    expect(found).not.toBeNull();
    const drumNotes = found!.tracks.flatMap((t) => t.notes.filter((n) => n.channel === 9 && n.on));
    for (const n of drumNotes) expect([36, 38, 42]).toContain(n.pitch);
  });

  it("is deterministic and honours a bpm override", () => {
    const score = createSession({ seed: 3, humanize: false }).nextScore();
    expect(scoreToMidi(score)).toEqual(scoreToMidi(score));
    expect(parseSmf(scoreToMidi(score, { bpm: 90 })).tracks[0]!.tempos).toContain(90);
  });

  it("rejects a bad bpm", () => {
    const score = createSession({ seed: 3 }).nextScore();
    expect(() => scoreToMidi(score, { bpm: 0 })).toThrow(RangeError);
  });
});

describe("freqToMidi", () => {
  it("maps concert A and the octave, and clamps", () => {
    expect(freqToMidi(440)).toBe(69);
    expect(freqToMidi(880)).toBe(81);
    expect(freqToMidi(261.6256)).toBe(60);
    expect(freqToMidi(1)).toBe(0); // clamped low
    expect(freqToMidi(1e9)).toBe(127); // clamped high
  });
});
