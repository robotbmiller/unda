export { CHORD_QUALITIES, DEFAULT_MAX_LEAP, DEFAULT_MAX_NOTE_REPEAT, DEFAULT_NOISE_LENGTH, DEFAULT_ROOT_MIDI, DRUM_GROOVES, DRUM_KITS, FUNCTION_OF, INSTRUMENTS, MOTIF_TRANSFORMS, OCTAVE, PLAIN_STATEMENT, PROGRESSIONS, RAGA_PATHS, REVERB_SEND_BY_VOICE, SCALES, STEPS_PER_BEAT, STREAM_EPOCH, STYLES, SWING_MAX, ShuffleBag, TALAS, applySwing, arrange, capLeap, chordAt, chordPitchClasses, chordQualityOf, chordTonesInScale, contourTarget, createSession, degreePitchClass, degreeToFrequency, degreeToSemitone, developMotif, diatonicChord, encodeWav, exceedsRepeatLimit, fitGroove, functionalProgression, generateHarmony, generateMelody, instrumentsForVoice, isChordTone, isWithinLeap, makeChord, makeNoiseTable, makeRng, melodyRhythm, metricStrength, midiToFrequency, pickStyle, romanNumerals, semitoneToFrequency, tuneKit } from './chunk-SOPWO4PZ.js';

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

export { PPQ, freqToMidi, scoreToMidi };
//# sourceMappingURL=core.js.map
//# sourceMappingURL=core.js.map