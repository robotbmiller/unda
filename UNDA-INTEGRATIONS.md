# unda integrations

How unda grows past itself: the MIDI bridge, the neighbours it can dovetail with, and
prompt-driven generation. `UNDA-ROADMAP.md` covers growing the engine alone; this file
covers what happens when it meets other things. Nothing here is authorization to build
everything at once.

---

## 1. The MIDI bridge (unda ↔ everything)

MIDI is the universal seam: every DAW, sequencer, sampler and the seahorse MCP server
speak it. unda already has the hard part, a `Score` (Hz + beats + velocity), so the
bridge is thin conversion in both directions.

### Export (easy, unlocks the rest)

`scoreToMidi(score, options?) -> Uint8Array` (an SMF type-0/1 file).

- `midiPitch = round(69 + 12·log2(freq / 440))`, `ticks = beats × PPQ` (default 480).
- One track per `ScorePart` (voice → GM instrument), drums on channel 10 with the GM
  drum map (kick 36, snare 38, hat 42).
- Write tempo (`bpm`) and time signature (`beatsPerBar`) meta events per section, so a
  multi-section piece keeps its tempo map.
- Keep it zero-dep (a ~120-line SMF writer) in `src/midi/`, exported from `/core` only if
  it stays pure (it does: no audio).

### Import (the interesting direction)

`midiToScore(bytes) -> MidiSketch` first (raw notes per track), then three modes:

1. **Re-voice** (easy): play the imported notes with unda's synth. Faithful but plain.
2. **Re-contextualize** (the real win): analyze key / chord progression / meter, rebuild
   a `HarmonicPlan`, and let unda regenerate an arrangement _around_ your material while
   keeping your melody as the motif.
3. **Motif mode**: a few bars become the theme, and the existing form machinery develops
   it (sequence / inversion / augmentation / fragmentation).

Caveats: MIDI carries events, not timbres, so GM instruments map only approximately
onto unda's patches; and the importer needs a small SMF _reader_ (also zero-dep).

### Packaging

A separate `unda-midi` package (or `src/midi/` with no runtime deps) so the pure core
stays untouched, and the whole bridge is testable in Node without an `AudioContext`.

---

## 2. Neighbours and the seam with each

| Project                          | What it is                                                                                             | The seam with unda                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **seahorse** (`midi-mcp-server`) | MCP server for AI-driven MIDI composition; `@tonejs/midi`, `tonal`, `smplr`; Cloudflare Workers deploy | unda as its composition brain: a `create_music` tool returns MIDI from unda's pure layer. Seahorse keeps the MIDI plumbing, preview UI and hosting. |
| **conch**                        | Procedural SoundFont (SF2) generator                                                                   | Feed its SF2 banks through `smplr` into unda's instrument-backend seam → real acoustic instruments instead of synth patches.                        |
| **lyrebird / pagan**             | Pagan (Android sequencer) ↔ Koala bridge                                                               | unda → MIDI → Pagan for hands-on editing; Pagan WAV → Koala.                                                                                        |
| **beluga**                       | Production-card stash for Koala + FL Studio                                                            | An unda recipe (style, raga, instruments, groove, bpm, seed) is a ready-made card.                                                                  |

### What to keep vs. retire in seahorse

Seahorse is ~5.7k lines: chord/voicing utils on `tonal`, generative helpers (Euclidean
rhythms, mulberry32 PRNG, velocity curves, Brownian melody, scale detection), MIDI
transforms (transpose/quantize/swing/humanize/retrograde), and the MCP App preview UI.

- **Retire (duplicates unda):** the PRNG (same algorithm as `makeRng`), the swing /
  humanize math (unda has `applySwing` + `humanize`), and eventually the scale detection
  and theory resources once unda's raga-aware theory layer is the source of truth.
- **Keep (seahorse's mature half):** the MIDI write/parse plumbing, the GM drum map,
  duration parsing, the MCP App preview UI, and the deployment wiring.
- **Net:** unda = composition brain, seahorse = MIDI + preview + hosting. Design the
  split so either side can stand alone.

---

## 3. Prompt-driven generation inside unda

Add a `prompt` option that resolves to a partial `SessionOptions`:

```ts
createSession({ prompt: "wistful, sparse, 80s synthwave", seed: 7 });
```

- A small vocabulary → registry picks: mood → style/sevenths/scale; energy → density/bpm;
  texture → voice toggles; era/genre → instrument pools.
- **An LLM returns validated parameters, never code.** Parse its JSON against a schema
  (zod at the edge, not in the pure core), clamp everything, and fall back to defaults.
- Deterministic: the same prompt + seed reproduces the same piece, so it stays debuggable
  and testable.
- It composes with the existing knobs (explicit options always win) instead of becoming a
  second engine.

---

## Suggested order

1. **MIDI export** (smallest piece; unlocks the bridge and the seahorse handoff).
2. **MIDI import, re-voice mode** (prove the reader), then **re-contextualize**.
3. **Prompt layer** (pure mapping + a validated LLM edge).
4. **seahorse split** (retire the duplicates, unda as its brain).
5. **conch SF2 instruments** through the backend seam.
