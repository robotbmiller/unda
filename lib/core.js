import { midiToFrequency } from './chunk-O3MPAR3L.js';
export { CHORD_QUALITIES, DEFAULT_MAX_LEAP, DEFAULT_MAX_NOTE_REPEAT, DEFAULT_NOISE_LENGTH, DEFAULT_ROOT_MIDI, DRUM_GROOVES, DRUM_KITS, FUNCTION_OF, HUMANIZE_PROFILES, INSTRUMENTS, MOTIF_TRANSFORMS, OCTAVE, PLAIN_STATEMENT, PROGRESSIONS, RAGA_PATHS, REVERB_SEND_BY_VOICE, SCALES, STEPS_PER_BEAT, STREAM_EPOCH, STYLES, SWING_MAX, ShuffleBag, TALAS, applySwing, arrange, capLeap, chordAt, chordPitchClasses, chordQualityOf, chordTonesInScale, contourTarget, createSession, degreePitchClass, degreeToFrequency, degreeToSemitone, developMotif, diatonicChord, encodeWav, exceedsRepeatLimit, fitGroove, functionalProgression, generateHarmony, generateMelody, instrumentsForVoice, isChordTone, isWithinLeap, makeChord, makeNoiseTable, makeRng, melodyRhythm, metricStrength, midiToFrequency, pickStyle, romanNumerals, semitoneToFrequency, tuneKit } from './chunk-O3MPAR3L.js';

// src/midi/export.ts
var PPQ = 480;
var PROGRAM_BY_VOICE = {
  lead: 80,
  // lead 1 (square)
  bass: 38,
  // synth bass 1
  pad: 89,
  // pad 2 (warm)
  arp: 11
  // vibraphone
};
var GM_DRUM = {
  kick: 36,
  snare: 38,
  hat: 42
};
var DRUM_CHANNEL = 9;
function freqToMidi(freq) {
  return Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log2(freq / 440))));
}
function velocityByte(v) {
  return Math.max(1, Math.min(127, Math.round(v * 127)));
}
var Bytes = class {
  out = [];
  push(...values) {
    this.out.push(...values);
  }
  append(other) {
    this.out.push(...other.out);
  }
  get length() {
    return this.out.length;
  }
  u16(v) {
    this.out.push(v >> 8 & 255, v & 255);
  }
  u32(v) {
    this.out.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
  }
  text(s) {
    for (let i = 0; i < s.length; i++) this.out.push(s.charCodeAt(i) & 255);
  }
  /** A variable-length quantity (the SMF delta-time encoding). */
  vlq(value) {
    const bytes = [value & 127];
    let rest = value >>> 7;
    while (rest > 0) {
      bytes.unshift(rest & 127 | 128);
      rest >>>= 7;
    }
    this.push(...bytes);
  }
  take() {
    return Uint8Array.from(this.out);
  }
};
function scoreToMidi(score, options = {}) {
  const bpm = options.bpm ?? score.bpm;
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError(`scoreToMidi bpm must be a positive number, got ${bpm}`);
  }
  const tick = (beat) => Math.max(0, Math.round(beat * PPQ));
  const tracks = [];
  const meta = new Bytes();
  meta.vlq(0);
  meta.push(255, 81, 3);
  const usPerQuarter = Math.round(6e7 / bpm);
  meta.push(usPerQuarter >> 16 & 255, usPerQuarter >> 8 & 255, usPerQuarter & 255);
  meta.vlq(0);
  meta.push(255, 88, 4, score.beatsPerBar, 2, 24, 8);
  meta.vlq(0);
  meta.push(255, 47, 0);
  tracks.push(meta);
  const writeTrack = (channel, program, events) => {
    const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
    const track = new Bytes();
    if (program !== null) {
      track.vlq(0);
      track.push(192 | channel, program);
    }
    let last = 0;
    for (const e of sorted) {
      track.vlq(e.tick - last);
      track.push(...e.bytes);
      last = e.tick;
    }
    track.vlq(0);
    track.push(255, 47, 0);
    tracks.push(track);
  };
  for (const part of score.parts) {
    const channel = part.voice === "bass" ? 1 : part.voice === "pad" ? 2 : part.voice === "arp" ? 3 : 0;
    const events = [];
    for (const n of part.notes) {
      const pitch = freqToMidi(n.freq);
      const start = tick(n.startBeat);
      const end = Math.max(start + 1, tick(n.startBeat + n.durationBeats));
      const vel = velocityByte(n.velocity);
      events.push({ tick: start, order: 1, bytes: [144 | channel, pitch, vel] });
      events.push({ tick: end, order: 0, bytes: [128 | channel, pitch, 0] });
    }
    writeTrack(channel, PROGRAM_BY_VOICE[part.voice], events);
  }
  const drums = [];
  for (const hit of score.drums) {
    const t = tick(hit.startBeat);
    drums.push({
      tick: t,
      order: 1,
      bytes: [144 | DRUM_CHANNEL, GM_DRUM[hit.drum], velocityByte(hit.velocity)]
    });
    drums.push({ tick: t + PPQ / 4, order: 0, bytes: [128 | DRUM_CHANNEL, GM_DRUM[hit.drum], 0] });
  }
  if (drums.length > 0) writeTrack(DRUM_CHANNEL, null, drums);
  const file = new Bytes();
  file.text("MThd");
  file.u32(6);
  file.u16(1);
  file.u16(tracks.length);
  file.u16(PPQ);
  for (const t of tracks) {
    file.text("MTrk");
    file.u32(t.length);
    file.append(t);
  }
  return file.take();
}

// src/midi/import.ts
var Reader = class {
  constructor(bytes) {
    this.bytes = bytes;
  }
  bytes;
  at = 0;
  u8() {
    if (this.at >= this.bytes.length) throw new RangeError("midiToScore: unexpected end of file");
    return this.bytes[this.at++];
  }
  u16() {
    return this.u8() << 8 | this.u8();
  }
  u32() {
    return (this.u16() << 16 | this.u16()) >>> 0;
  }
  text(n) {
    let s = "";
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  skip(n) {
    this.at += n;
  }
  vlq() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      value = value << 7 | b & 127;
      if (!(b & 128)) return value;
    }
    throw new RangeError("midiToScore: malformed variable-length quantity");
  }
};
function readTracks(bytes) {
  const r = new Reader(bytes);
  if (r.text(4) !== "MThd") throw new RangeError("midiToScore: not a MIDI file (missing MThd)");
  const headerLength = r.u32();
  r.u16();
  const trackCount = r.u16();
  const division = r.u16();
  if (division & 32768) throw new RangeError("midiToScore: SMPTE time division is not supported");
  if (headerLength > 6) r.skip(headerLength - 6);
  let bpm = 120;
  let seenTempo = false;
  let beatsPerBar = 4;
  let seenTimeSig = false;
  const tracks = [];
  for (let t = 0; t < trackCount; t++) {
    if (r.text(4) !== "MTrk") throw new RangeError("midiToScore: expected an MTrk chunk");
    const length = r.u32();
    const end = r.at + length;
    let tick = 0;
    let running = null;
    const notes = [];
    const open = /* @__PURE__ */ new Map();
    while (r.at < end) {
      tick += r.vlq();
      let status = r.u8();
      if (!(status & 128)) {
        if (running === null) throw new RangeError("midiToScore: data byte with no running status");
        r.at--;
        status = running;
      }
      running = status;
      if (status === 255) {
        const type = r.u8();
        const len = r.vlq();
        if (type === 81 && len === 3) {
          const us = r.u8() << 16 | r.u8() << 8 | r.u8();
          if (us > 0 && !seenTempo) {
            bpm = 6e7 / us;
            seenTempo = true;
          }
          continue;
        }
        if (type === 88 && len >= 2) {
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
      if (status === 240 || status === 247) {
        r.skip(r.vlq());
        continue;
      }
      const kind = status & 240;
      const channel = status & 15;
      if (kind === 144 || kind === 128) {
        const pitch = r.u8();
        const velocity = r.u8();
        const key = `${channel}:${pitch}`;
        const prev = open.get(key);
        if (prev) {
          notes.push(prev, { tick, channel, pitch, velocity: 0, on: false });
          open.delete(key);
        }
        if (kind === 144 && velocity > 0) {
          open.set(key, { tick, channel, pitch, velocity, on: true });
        }
      } else if (kind === 192 || kind === 208) {
        r.skip(1);
      } else {
        r.skip(2);
      }
    }
    for (const prev of open.values()) notes.push(prev, { ...prev, tick, velocity: 0, on: false });
    tracks.push({ ticksPerQuarter: division, notes });
    r.at = end;
  }
  return { division, tracks, bpm, beatsPerBar };
}
function midiToSketch(bytes) {
  const { division, tracks, bpm, beatsPerBar } = readTracks(bytes);
  const perBeat = division;
  const sketchTracks = [];
  tracks.forEach((track, i) => {
    const byChannel = /* @__PURE__ */ new Map();
    for (const n of track.notes) {
      const list = byChannel.get(n.channel);
      if (list) list.push(n);
      else byChannel.set(n.channel, [n]);
    }
    const channels = [...byChannel.keys()].sort((a, b) => a - b);
    const multi = channels.length > 1;
    for (const channel of channels) {
      const isDrums = channel === 9;
      const sorted = [...byChannel.get(channel)].sort(
        (a, b) => a.tick - b.tick || Number(a.on) - Number(b.on)
      );
      const notes = [];
      const sounding = /* @__PURE__ */ new Map();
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
      for (const prev of sounding.values()) {
        notes.push(toSketchNote(prev, prev.tick + perBeat, perBeat, isDrums));
      }
      notes.sort((a, b) => a.startBeat - b.startBeat);
      const name = multi ? `track ${i + 1} (ch ${channel + 1})` : `track ${i + 1}`;
      sketchTracks.push({ name, channel, isDrums, notes });
    }
  });
  const nonEmpty = sketchTracks.filter((t) => t.notes.length > 0);
  return { bpm, beatsPerBar, tracks: nonEmpty.length > 0 ? nonEmpty : sketchTracks.slice(0, 1) };
}
function toSketchNote(n, endTick, perBeat, isDrums) {
  const startBeat = n.tick / perBeat;
  const durationBeats = Math.max(1 / 8, (endTick - n.tick) / perBeat);
  return {
    startBeat,
    durationBeats,
    freq: midiToFrequency(n.pitch),
    velocity: Math.max(0.01, Math.min(1, n.velocity / 127)),
    ...isDrums ? { drum: n.pitch } : {}
  };
}

// src/midi/revocalize.ts
function drumForGmKey(key) {
  if (key <= 36) return "kick";
  if (key <= 40) return "snare";
  if (key <= 45) return "hat";
  if (key === 46) return "hat";
  if (key <= 49) return "snare";
  if (key <= 51) return "hat";
  if (key <= 53) return "hat";
  if (key === 54) return "hat";
  if (key <= 57) return "snare";
  return "hat";
}
var REGISTER = {
  bass: [24, 48],
  pad: [48, 71]
  // up to B4; C5 and above is the lead's ground
};
function sketchToScore(sketch) {
  const beatsPerBar = sketch.beatsPerBar > 0 ? sketch.beatsPerBar : 4;
  const pitched = sketch.tracks.filter((t) => !t.isDrums).flatMap((t) => t.notes);
  const drums = sketch.tracks.filter((t) => t.isDrums).flatMap((t) => t.notes);
  const endBeat = Math.max(
    1,
    ...pitched.map((n) => n.startBeat + n.durationBeats),
    ...drums.map((n) => n.startBeat + n.durationBeats)
  );
  const bars = Math.max(1, Math.ceil(endBeat / beatsPerBar));
  const lengthBeats = bars * beatsPerBar;
  const byVoice = { lead: [], bass: [], pad: [], arp: [] };
  for (const n of pitched) {
    const voice = voiceFor(n);
    byVoice[voice].push({
      startBeat: Math.min(lengthBeats - 1e-6, Math.max(0, n.startBeat)),
      durationBeats: Math.max(1 / 8, Math.min(n.durationBeats, lengthBeats - n.startBeat)),
      freq: n.freq,
      velocity: Math.max(0.01, Math.min(1, n.velocity))
    });
  }
  const parts = ["lead", "bass", "pad", "arp"].filter((v) => byVoice[v].length > 0).map((voice) => ({
    voice,
    notes: [...byVoice[voice]].sort((a, b) => a.startBeat - b.startBeat)
  }));
  const drumHits = drums.map((n) => ({
    startBeat: Math.min(lengthBeats - 1e-6, Math.max(0, n.startBeat)),
    drum: drumForGmKey(n.drum ?? 36),
    velocity: Math.max(0.01, Math.min(1, n.velocity))
  }));
  const freqs = pitched.map((n) => n.freq);
  const rootHz = Math.min(...freqs.length > 0 ? freqs : [261.6256]);
  const rootMidi = Math.round(69 + 12 * Math.log2(rootHz / 440));
  return {
    bpm: Math.round(sketch.bpm),
    beatsPerBar,
    bars,
    lengthBeats,
    rootMidi: Math.max(36, Math.min(84, rootMidi)),
    parts,
    drums: drumHits
  };
}
function midiOf(freq) {
  return Math.round(69 + 12 * Math.log2(freq / 440));
}
function voiceFor(n) {
  const midi = midiOf(n.freq);
  if (midi <= REGISTER.bass[1]) return "bass";
  if (midi <= REGISTER.pad[1]) return "pad";
  return n.durationBeats >= 0.5 ? "lead" : "arp";
}

export { PPQ, drumForGmKey, freqToMidi, midiToSketch, scoreToMidi, sketchToScore };
//# sourceMappingURL=core.js.map
//# sourceMappingURL=core.js.map