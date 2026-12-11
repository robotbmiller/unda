/**
 * MIDI import — read a Standard MIDI File back into a {@link MidiSketch}: notes per
 * track, in beats at the file's opening tempo, with the drums kept apart. Pure: bytes
 * in, data out, no Web Audio and no dependencies (the mirror of `export.ts`).
 *
 * Re-voicing a sketch through the engine is the first step of the bridge: the notes
 * are unda's to play, the arrangement is still the file's.
 */
import { midiToFrequency } from "../theory/pitch";

/** One note event, in beats from the start of the file. */
export interface SketchNote {
  readonly startBeat: number;
  readonly durationBeats: number;
  readonly freq: number;
  readonly velocity: number; // 0..1
  /** The GM drum key, when the note came from the drum channel. */
  readonly drum?: number;
}

/** One parsed track. */
export interface SketchTrack {
  readonly name: string;
  readonly channel: number;
  /** True for the GM drum channel (10, 0-based 9). */
  readonly isDrums: boolean;
  readonly notes: readonly SketchNote[];
}

/** A parsed MIDI file. */
export interface MidiSketch {
  /** The opening tempo (later tempo changes are not applied — see the module note). */
  readonly bpm: number;
  /** Beats per bar from the first time signature (default 4). */
  readonly beatsPerBar: number;
  readonly tracks: readonly SketchTrack[];
}

class Reader {
  at = 0;
  constructor(private readonly bytes: Uint8Array) {}
  u8(): number {
    if (this.at >= this.bytes.length) throw new RangeError("midiToScore: unexpected end of file");
    return this.bytes[this.at++]!;
  }
  u16(): number {
    return (this.u8() << 8) | this.u8();
  }
  u32(): number {
    return ((this.u16() << 16) | this.u16()) >>> 0;
  }
  text(n: number): string {
    let s = "";
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  skip(n: number): void {
    this.at += n;
  }
  vlq(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) return value;
    }
    throw new RangeError("midiToScore: malformed variable-length quantity");
  }
}

interface RawNote {
  readonly tick: number;
  readonly channel: number;
  readonly pitch: number;
  readonly velocity: number;
  /** A note-on (true) or the note-off that ends it (false). */
  readonly on: boolean;
}
interface RawTrack {
  readonly ticksPerQuarter: number;
  readonly notes: RawNote[];
}

/** Read the file's tracks as raw absolute-tick note events. */
function readTracks(bytes: Uint8Array): {
  division: number;
  tracks: RawTrack[];
  bpm: number;
  beatsPerBar: number;
} {
  const r = new Reader(bytes);
  if (r.text(4) !== "MThd") throw new RangeError("midiToScore: not a MIDI file (missing MThd)");
  const headerLength = r.u32();
  r.u16(); // format
  const trackCount = r.u16();
  const division = r.u16();
  if (division & 0x8000) throw new RangeError("midiToScore: SMPTE time division is not supported");
  if (headerLength > 6) r.skip(headerLength - 6);

  let bpm = 120;
  let seenTempo = false;
  let beatsPerBar = 4;
  let seenTimeSig = false;
  const tracks: RawTrack[] = [];
  for (let t = 0; t < trackCount; t++) {
    if (r.text(4) !== "MTrk") throw new RangeError("midiToScore: expected an MTrk chunk");
    const length = r.u32();
    const end = r.at + length;
    let tick = 0;
    let running: number | null = null;
    const notes: RawNote[] = [];
    const open = new Map<string, RawNote>();
    while (r.at < end) {
      tick += r.vlq();
      let status = r.u8();
      if (!(status & 0x80)) {
        if (running === null) throw new RangeError("midiToScore: data byte with no running status");
        r.at--; // the byte was data: hand it back
        status = running;
      }
      running = status;
      if (status === 0xff) {
        const type = r.u8();
        const len = r.vlq();
        if (type === 0x51 && len === 3) {
          const us = (r.u8() << 16) | (r.u8() << 8) | r.u8();
          if (us > 0 && !seenTempo) {
            bpm = 60_000_000 / us;
            seenTempo = true;
          }
          continue;
        }
        if (type === 0x58 && len >= 2) {
          const numerator = r.u8();
          r.skip(len - 1);
          if (!seenTimeSig) {
            beatsPerBar = numerator;
            seenTimeSig = true;
          }
          continue;
        }
        r.skip(len);
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        r.skip(r.vlq());
        continue;
      }
      const kind = status & 0xf0;
      const channel = status & 0x0f;
      if (kind === 0x90 || kind === 0x80) {
        const pitch = r.u8();
        const velocity = r.u8();
        const key = `${channel}:${pitch}`;
        const prev = open.get(key);
        if (prev) {
          // A retrigger (or a note-off) closes the previous note: emit both ends.
          notes.push(prev, { tick, channel, pitch, velocity: 0, on: false });
          open.delete(key);
        }
        if (kind === 0x90 && velocity > 0) {
          open.set(key, { tick, channel, pitch, velocity, on: true });
        }
      } else if (kind === 0xc0 || kind === 0xd0) {
        r.skip(1);
      } else {
        r.skip(2);
      }
    }
    // Notes never released still count, ending at the track's end.
    for (const prev of open.values()) notes.push(prev, { ...prev, tick, velocity: 0, on: false });
    tracks.push({ ticksPerQuarter: division, notes });
    r.at = end;
  }
  return { division, tracks, bpm, beatsPerBar };
}

/**
 * Parse an SMF into a {@link MidiSketch}. Notes are in beats at the file's OPENING
 * tempo: a file that changes tempo mid-piece keeps its notes where they were written,
 * but their seconds would shift, so only the first tempo is reported (and used).
 */
export function midiToSketch(bytes: Uint8Array): MidiSketch {
  const { division, tracks, bpm, beatsPerBar } = readTracks(bytes);
  const perBeat = division;
  const sketchTracks: SketchTrack[] = [];
  tracks.forEach((track, i) => {
    // Group notes by channel so format-0 files mixing melody and ch10 drums split cleanly.
    const byChannel = new Map<number, RawNote[]>();
    for (const n of track.notes) {
      const list = byChannel.get(n.channel);
      if (list) list.push(n);
      else byChannel.set(n.channel, [n]);
    }
    const channels = [...byChannel.keys()].sort((a, b) => a - b);
    const multi = channels.length > 1;
    for (const channel of channels) {
      const isDrums = channel === 9;
      // Pair each note-on with the note-off that ends it. At the same tick an off comes
      // before an on, so a repeated note doesn't swallow its own successor.
      const sorted = [...byChannel.get(channel)!].sort(
        (a, b) => a.tick - b.tick || Number(a.on) - Number(b.on),
      );
      const notes: SketchNote[] = [];
      const sounding = new Map<string, RawNote>();
      for (const n of sorted) {
        const key = `${n.channel}:${n.pitch}`;
        if (n.on) {
          sounding.set(key, n);
          continue;
        }
        const prev = sounding.get(key);
        if (prev) {
          notes.push(toSketchNote(prev, n.tick, perBeat, isDrums));
          sounding.delete(key);
        }
      }
      // Anything still sounding runs for a quarter note by default.
      for (const prev of sounding.values()) {
        notes.push(toSketchNote(prev, prev.tick + perBeat, perBeat, isDrums));
      }
      notes.sort((a, b) => a.startBeat - b.startBeat);
      const name = multi ? `track ${i + 1} (ch ${channel + 1})` : `track ${i + 1}`;
      sketchTracks.push({ name, channel, isDrums, notes });
    }
  });
  // Keep only tracks that carry something.
  const nonEmpty = sketchTracks.filter((t) => t.notes.length > 0);
  return { bpm, beatsPerBar, tracks: nonEmpty.length > 0 ? nonEmpty : sketchTracks.slice(0, 1) };
}

function toSketchNote(n: RawNote, endTick: number, perBeat: number, isDrums: boolean): SketchNote {
  const startBeat = n.tick / perBeat;
  const durationBeats = Math.max(1 / 8, (endTick - n.tick) / perBeat);
  return {
    startBeat,
    durationBeats,
    freq: midiToFrequency(n.pitch),
    velocity: Math.max(0.01, Math.min(1, n.velocity / 127)),
    ...(isDrums ? { drum: n.pitch } : {}),
  };
}
