/**
 * MIDI export — turn a play-ready {@link Score} (Hz + beats + velocity) into a
 * Standard MIDI File. Pure: bytes in, bytes out, no Web Audio and no dependencies.
 *
 * This is the bridge out of the browser: every DAW, sequencer and sampler speaks
 * MIDI, so a generated piece can leave unda as editable events instead of only as
 * rendered audio. Pitches quantise to the nearest equal-tempered note (a Score is in
 * Hz, MIDI is in semitones) and beats become ticks at a fixed resolution.
 */
import type { DrumName, Score, ScoreVoice } from "../compose/arranger";

/** Ticks per quarter note. 480 divides every common grid (8ths, triplets, 16ths). */
export const PPQ = 480;

/** General MIDI program per voice (0-based). The drums are channel 10. */
const PROGRAM_BY_VOICE: Readonly<Record<ScoreVoice, number>> = {
  lead: 80, // lead 1 (square)
  bass: 38, // synth bass 1
  pad: 89, // pad 2 (warm)
  arp: 11, // vibraphone
};

/** General MIDI percussion key per drum. */
const GM_DRUM: Readonly<Record<DrumName, number>> = {
  kick: 36,
  snare: 38,
  hat: 42,
};

/** Channel 9 (0-based) is the GM drum channel. */
const DRUM_CHANNEL = 9;

export interface MidiExportOptions {
  /** Overrides the Score's own tempo. */
  bpm?: number;
}

/** A frequency in Hz as the nearest MIDI note number, clamped to 0–127. */
export function freqToMidi(freq: number): number {
  return Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log2(freq / 440))));
}

/** A 0..1 velocity as a MIDI velocity byte (1–127, never silent). */
function velocityByte(v: number): number {
  return Math.max(1, Math.min(127, Math.round(v * 127)));
}

/** Growable byte buffer with the SMF write helpers. */
class Bytes {
  private readonly out: number[] = [];
  push(...values: number[]): void {
    this.out.push(...values);
  }
  append(other: Bytes): void {
    this.out.push(...other.out);
  }
  get length(): number {
    return this.out.length;
  }
  u16(v: number): void {
    this.out.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number): void {
    this.out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  text(s: string): void {
    for (let i = 0; i < s.length; i++) this.out.push(s.charCodeAt(i) & 0xff);
  }
  /** A variable-length quantity (the SMF delta-time encoding). */
  vlq(value: number): void {
    const bytes = [value & 0x7f];
    let rest = value >>> 7;
    while (rest > 0) {
      bytes.unshift((rest & 0x7f) | 0x80);
      rest >>>= 7;
    }
    this.push(...bytes);
  }
  take(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

/** One resolved event, in absolute ticks. */
interface Event {
  readonly tick: number;
  readonly order: number; // stable tie-break: note-offs before note-ons at the same tick
  readonly bytes: readonly number[];
}

/**
 * Compile a Score to a Standard MIDI File (format 1: a tempo track, one track per
 * pitched voice, and a drum track). Deterministic: the same Score yields the same
 * bytes.
 */
export function scoreToMidi(score: Score, options: MidiExportOptions = {}): Uint8Array {
  const bpm = options.bpm ?? score.bpm;
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError(`scoreToMidi bpm must be a positive number, got ${bpm}`);
  }
  const tick = (beat: number) => Math.max(0, Math.round(beat * PPQ));

  const tracks: Bytes[] = [];

  // Track 0: tempo + time signature (conductors' track).
  const meta = new Bytes();
  meta.vlq(0);
  meta.push(0xff, 0x51, 0x03);
  const usPerQuarter = Math.round(60_000_000 / bpm);
  meta.push((usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff);
  meta.vlq(0);
  meta.push(0xff, 0x58, 0x04, score.beatsPerBar, 0x02, 0x18, 0x08); // n/4, 24 clocks, 8 32nds
  meta.vlq(0);
  meta.push(0xff, 0x2f, 0x00);
  tracks.push(meta);

  const writeTrack = (channel: number, program: number | null, events: Event[]) => {
    const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
    const track = new Bytes();
    if (program !== null) {
      track.vlq(0);
      track.push(0xc0 | channel, program); // program change
    }
    let last = 0;
    for (const e of sorted) {
      track.vlq(e.tick - last);
      track.push(...e.bytes);
      last = e.tick;
    }
    track.vlq(0);
    track.push(0xff, 0x2f, 0x00); // end of track
    tracks.push(track);
  };

  for (const part of score.parts) {
    const channel =
      part.voice === "bass" ? 1 : part.voice === "pad" ? 2 : part.voice === "arp" ? 3 : 0;
    const events: Event[] = [];
    for (const n of part.notes) {
      const pitch = freqToMidi(n.freq);
      const start = tick(n.startBeat);
      const end = Math.max(start + 1, tick(n.startBeat + n.durationBeats));
      const vel = velocityByte(n.velocity);
      events.push({ tick: start, order: 1, bytes: [0x90 | channel, pitch, vel] });
      events.push({ tick: end, order: 0, bytes: [0x80 | channel, pitch, 0] });
    }
    writeTrack(channel, PROGRAM_BY_VOICE[part.voice], events);
  }

  // Drums on channel 10.
  const drums: Event[] = [];
  for (const hit of score.drums) {
    const t = tick(hit.startBeat);
    drums.push({
      tick: t,
      order: 1,
      bytes: [0x90 | DRUM_CHANNEL, GM_DRUM[hit.drum], velocityByte(hit.velocity)],
    });
    drums.push({ tick: t + PPQ / 4, order: 0, bytes: [0x80 | DRUM_CHANNEL, GM_DRUM[hit.drum], 0] });
  }
  if (drums.length > 0) writeTrack(DRUM_CHANNEL, null, drums);

  const file = new Bytes();
  file.text("MThd");
  file.u32(6);
  file.u16(1); // format 1
  file.u16(tracks.length);
  file.u16(PPQ);
  for (const t of tracks) {
    file.text("MTrk");
    file.u32(t.length);
    file.append(t);
  }
  return file.take();
}
