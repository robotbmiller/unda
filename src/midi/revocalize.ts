/**
 * MIDI re-voice — turn an imported {@link MidiSketch} back into a playable
 * {@link Score} the engine can perform. This is the first import mode: the notes
 * stay the file's, only the arrangement is rebuilt.
 *
 * Voices are assigned by register rather than by the file's track order, because a
 * MIDI file's tracks say nothing reliable about roles (a piano part may hold the bass
 * and the melody in one track). The drums keep their GM keys and map onto the kit.
 */
import type { DrumName, Score, ScoreNote, ScorePart, ScoreVoice } from "../compose/arranger";
import type { MidiSketch, SketchNote } from "./import";

/**
 * The kit voice for a GM percussion key. 35/36 are kicks, 37–40 the snare family
 * (rim, clap, snare), 41–56 toms and cymbals lean on the hats, everything higher is
 * a cymbal/percussion shimmer and rides the hats.
 */
export function drumForGmKey(key: number): DrumName {
  if (key <= 36) return "kick";
  if (key <= 40) return "snare";
  if (key <= 45) return "hat"; // toms low/mid/high, pedal hat
  if (key === 46) return "hat"; // open hat
  if (key <= 49) return "snare"; // crash family reads as a strike
  if (key <= 51) return "hat"; // ride
  if (key <= 53) return "hat"; // ride bell, tambourine
  if (key === 54) return "hat";
  if (key <= 57) return "snare"; // cowbell / crash 2 lean percussive
  return "hat"; // shakers, woodblocks, everything else
}

/** The register bands that decide a pitched note's voice, as MIDI numbers. */
const REGISTER = {
  bass: [24, 48],
  pad: [48, 71], // up to B4; C5 and above is the lead's ground
} as const;

/**
 * Convert a parsed MIDI file into a {@link Score}. Deterministic: the same sketch
 * always yields the same score.
 *
 * - Pitched notes are assigned to bass / pad / lead / arp by their pitch: the lowest
 *   band is bass, the middle pad, the top lead, and the arp takes a counter-line from
 *   the notes that sit between pad and lead. Chords are kept together by voice as
 *   notes that share a start beat and sit in one band.
 * - Drums map onto the kit by GM key.
 * - The loop is the longest track, rounded up to whole bars.
 */
export function sketchToScore(sketch: MidiSketch): Score {
  const beatsPerBar = sketch.beatsPerBar > 0 ? sketch.beatsPerBar : 4;
  const pitched = sketch.tracks.filter((t) => !t.isDrums).flatMap((t) => t.notes);
  const drums = sketch.tracks.filter((t) => t.isDrums).flatMap((t) => t.notes);

  const endBeat = Math.max(
    1,
    ...pitched.map((n) => n.startBeat + n.durationBeats),
    ...drums.map((n) => n.startBeat + n.durationBeats),
  );
  const bars = Math.max(1, Math.ceil(endBeat / beatsPerBar));
  const lengthBeats = bars * beatsPerBar;

  const byVoice: Record<ScoreVoice, ScoreNote[]> = { lead: [], bass: [], pad: [], arp: [] };
  for (const n of pitched) {
    const voice = voiceFor(n);
    byVoice[voice].push({
      startBeat: Math.min(lengthBeats - 1e-6, Math.max(0, n.startBeat)),
      durationBeats: Math.max(1 / 8, Math.min(n.durationBeats, lengthBeats - n.startBeat)),
      freq: n.freq,
      velocity: Math.max(0.01, Math.min(1, n.velocity)),
    });
  }

  // A voice with no notes is simply absent (the caller hears the file's own texture).
  const parts: ScorePart[] = (["lead", "bass", "pad", "arp"] as const)
    .filter((v) => byVoice[v].length > 0)
    .map((voice) => ({
      voice,
      notes: [...byVoice[voice]].sort((a, b) => a.startBeat - b.startBeat),
    }));

  const drumHits = drums.map((n: SketchNote) => ({
    startBeat: Math.min(lengthBeats - 1e-6, Math.max(0, n.startBeat)),
    drum: drumForGmKey(n.drum ?? 36),
    velocity: Math.max(0.01, Math.min(1, n.velocity)),
  }));

  const freqs = pitched.map((n) => n.freq);
  const rootHz = Math.min(...(freqs.length > 0 ? freqs : [261.6256]));
  const rootMidi = Math.round(69 + 12 * Math.log2(rootHz / 440));

  return {
    bpm: Math.round(sketch.bpm),
    beatsPerBar,
    bars,
    lengthBeats,
    rootMidi: Math.max(36, Math.min(84, rootMidi)),
    parts,
    drums: drumHits,
  };
}

/** The MIDI number of a frequency, un-clamped. */
function midiOf(freq: number): number {
  return Math.round(69 + 12 * Math.log2(freq / 440));
}

/** Assign a pitched note to a voice by the register band it lands in. */
function voiceFor(n: SketchNote): ScoreVoice {
  const midi = midiOf(n.freq);
  if (midi <= REGISTER.bass[1]) return "bass";
  if (midi <= REGISTER.pad[1]) return "pad";
  // Above the pad: the arp answers short notes, the lead sings the long ones.
  return n.durationBeats >= 0.5 ? "lead" : "arp";
}
