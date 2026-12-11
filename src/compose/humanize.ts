/**
 * Humanize — nudge a finished {@link Score}'s timing and dynamics off the grid so it
 * breathes like a player rather than a sequencer. Pure & deterministic: same rng →
 * same nudges. Applied AFTER arranging (the arranger stays exactly on the grid), so
 * toggling it never reshuffles the composition.
 */
import type { Rng } from "../rng";
import type { Score } from "./arranger";

export interface HumanizeOptions {
  /** Max timing nudge in beats (±). Default 0.02 (~10 ms at 120 bpm). */
  timing?: number;
  /** Max velocity nudge as a fraction of the note's velocity (±). Default 0.06. */
  velocity?: number;
  /**
   * A constant timing bias in beats, on top of the jitter. Negative plays ahead (a
   * tight, on-top studio feel), positive drags behind (a live band settling back).
   * Default 0.
   */
  ahead?: number;
}

/**
 * Named feels, from metronomic to loose. A profile is just a preset over the knobs
 * above, so a caller can name a feel or tune one by hand.
 * - `tight`  — a studio session: barely off the grid, small dynamics.
 * - `natural` — the default: a player's subtle breathe.
 * - `live`   — a band in a room: looser timing, wider dynamics, sitting back.
 * - `loose`  — a rehearsal take: sloppy in the best way.
 */
export const HUMANIZE_PROFILES = {
  tight: { timing: 0.008, velocity: 0.03, ahead: -0.004 },
  natural: { timing: 0.02, velocity: 0.06, ahead: 0 },
  live: { timing: 0.035, velocity: 0.1, ahead: 0.006 },
  loose: { timing: 0.06, velocity: 0.16, ahead: 0.012 },
} as const satisfies Record<string, HumanizeOptions>;

/** Name of a built-in humanize profile. */
export type HumanizeProfile = keyof typeof HUMANIZE_PROFILES;

const DEFAULT_TIMING = 0.02;
const DEFAULT_VELOCITY = 0.06;

/** Apply subtle, bounded, seeded timing + velocity nudges; notes stay in-bounds. */
export function humanize(
  score: Score,
  rng: Rng,
  options: HumanizeOptions | HumanizeProfile = {},
): Score {
  const resolved: HumanizeOptions =
    typeof options === "string" ? HUMANIZE_PROFILES[options] : options;
  const maxTiming = resolved.timing ?? DEFAULT_TIMING;
  const maxVelocity = resolved.velocity ?? DEFAULT_VELOCITY;
  const ahead = resolved.ahead ?? 0;
  const nudge = (max: number) => (rng.next() * 2 - 1) * max; // uniform in [-max, max]
  const len = score.lengthBeats;

  // Shift a start while keeping it inside the loop; shorten the note so it never
  // rings past the loop point (preserving the gapless seam).
  const shift = (startBeat: number, durationBeats: number) => {
    const start = Math.min(len - 1e-6, Math.max(0, startBeat + nudge(maxTiming) + ahead));
    return { startBeat: start, durationBeats: Math.min(durationBeats, len - start) };
  };
  const swingVelocity = (velocity: number) =>
    Math.min(1, Math.max(0.01, velocity * (1 + nudge(maxVelocity))));

  const parts = score.parts.map((part) => ({
    voice: part.voice,
    notes: part.notes.map((n) => ({
      // Keep every field (freq and the slide/shake gamaka) and nudge only what humanizes:
      // timing and velocity. Rebuilding the note from scratch would silently drop ornaments.
      ...n,
      ...shift(n.startBeat, n.durationBeats),
      velocity: swingVelocity(n.velocity),
    })),
  }));
  const drums = score.drums.map((h) => ({
    startBeat: Math.min(len - 1e-6, Math.max(0, h.startBeat + nudge(maxTiming) + ahead)),
    drum: h.drum,
    velocity: swingVelocity(h.velocity),
  }));
  return { ...score, parts, drums };
}
