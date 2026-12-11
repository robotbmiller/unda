# unda roadmap

`unda` is a fork of [ditty](https://github.com/simpllyf/ditty) (MIT, v0.6.0 @ `4b9322f`):
a zero-dependency, harmony-led generative music engine for the browser. This roadmap is
about growing **unda itself** first: what the engine can become on its own. Dovetailing
with other projects/services comes later, in `UNDA-INTEGRATIONS.md` if and when wanted.

**Status today**

- Fork: https://github.com/robotbmiller/unda
- Playground (live): https://robotbmiller.github.io/unda/ — static site on GitHub Pages,
  engine bundled from this repo's `dist/` by `scripts/build-site.mjs`.
- Upstream remote: `git remote add upstream https://github.com/simpllyf/ditty.git`
- Working checkout: `/root/.buddy/work/projects/unda`

---

## Guardrails

- **MIT stays.** Keep `LICENSE` and the upstream credit.
- **Track upstream.** Merge `upstream/main` occasionally so the fork doesn't rot against
  the 153 upstream commits of polish.
- **Keep "pure brain, thin shell".** `src/audio/synth.ts` is the only file allowed to
  touch Web Audio; everything else is pure and runs in Node.
- **Decide the dependency rule once.** The core enforces zero runtime deps
  (`scripts/check-no-deps.mjs`). Heavy libraries belong in the audio shell or separate
  packages, never the pure layer.
- **The engine's own test bar is high** (516 tests, golden snapshots, property tests).
  New features ship with their invariants.

---

## Phase 1 — Own it (foundation)

1. **Rebrand.** Package name `unda` (or `@robotbmiller/unda`), README, site `<title>` and
   copy. The name means "wave" in Latin; lean into it.
2. **Auto-deploy the playground.** Today `gh-pages` is pushed by hand. Add a GitHub
   Actions workflow that builds (`tsup` → `build-site.mjs`) and publishes on every push
   to `main`, so the demo never drifts from the source.
3. **MIDI export from `Score`.** A `Score` is already Hz + beats + velocity:
   `midiPitch = round(69 + 12·log2(freq/440))`, `ticks = beats × PPQ`. Keep it zero-dep
   (a small SMF writer) or a separate `unda-midi` package. The single highest-leverage
   addition: MIDI is the universal handoff to DAWs, sequencers, and samplers.
4. **Node CLI.** `unda render --style calm --seed 42 --out track.wav` (needs an
   `OfflineAudioContext` polyfill such as `node-web-audio-api`) and
   `unda midi --seed 42 > track.mid` (pure, no audio needed).
5. **Version + changelog.** Start `0.7.0-unda.0` and an `UNDA-CHANGELOG.md` so fork
   changes are visible against upstream.

---

## Phase 2 — Deepen the music (the engine's own growth)

These all live in the **pure brain** and are testable in Node, upstream-style.

1. **More styles and instruments as data.** `STYLES`/`INSTRUMENTS` are registries; new
   entries auto-join the randomizer. Ideas: "gamelan" (slendro/pelog + metallophones),
   "baroque chamber" (harpsichord-ish plucks, counterpoint-forward arp roles), "chiptune"
   (square/triangle leads, low-rate noise drums), "jazz trio" (walking bass + ride cymbal
   - ii–V comping), "cinematic drums" (taiko kit).
     **Shipped (2eaf783):** gamelan, chiptune and jazz styles; harpsichord, sitar, gamelan
     and chiptuneLead instruments; slendro, pelog, inScale and hirajoshi scales; a jazz kit.
2. **New forms.** `FORM_TEMPLATES` has song (AABA, ABAB, …), kriti, and now **rondo**
   (ABACABA), **theme-and-variations** (ABABCA) and **through-composed** (ABCB).
   **Shipped (2eaf783).**
3. **Odd meters and tempo maps.** Talas already give 7-beat cycles; add a first-class
   7/8 Western groove, a 5/4 variant, and section-level accelerando/ritardando
   (currently only a per-section `bpmScale`).
4. **More ragas and gamaka.** Extend `SCALES`, `RAGA_PATHS`, `RAGA_KAMPITA`,
   `RAGA_NYASA`. Add gamaka types beyond slide/shake: _jaru_ (glide into a note),
   _nokku_ (a quick touch from below), _odukkal_ (a flick back).
5. **Melodic craft.**
   - **Call-and-response between voices** beyond the current `counter` arp role.
   - **Harmonic rhythm variety**: half-bar chords exist; add two-chords-per-beat accent bars.
   - **Bass lines that outline the progression** (approach notes on the last beat).
   - **A second lead voice** (a duet), with the arranger handing the theme back and forth.
6. **Drum depth.** More kits (brush, orchestral timpani, marching snare), ghost notes,
   groove fills per-section, and a half-time/double-time feel switch.
7. **Humanization profiles.** A "tight studio" vs "live room" preset; currently one
   global timing/velocity nudge.
8. **Long-form composition.** Today a piece loops forever. Add a **piece mode**: an
   `until`/`finish` API that composes a real ending (`closingScore` already exists) after
   N passes, useful for rendering complete tracks rather than loops.
9. **Determinism tooling.** A `verifySeed` command that replays a seed and asserts a
   Score hash, plus a golden gallery of "known good" seeds for each style.

---

## Phase 3 — Deepen the audio (the thin shell's growth)

1. **AudioWorklet scheduler.** Fixes the README's own known gap: a JS timer gets
   throttled in hidden tabs/mobile, so background playback breaks. A worklet keeps
   scheduling on the audio thread and unlocks true background/lock-screen play.
2. **Instrument backend seam.** A one-method interface in the audio shell
   (`playNote(patch | sample, note)`) so a sampler backend can plug in without the pure
   layer ever learning about samples.
3. **Better synthesis.** Per-instrument waveshaper distortion, stereo reverb (the
   current reverb is a feedback-delay network), and a modulated delay for chorus/flange
   on pads.
4. **Stems export.** `buildLoop` already iterates parts; render each voice to its own
   channel pair → a stems ZIP, and expose per-voice volume/pan knobs on the engine.
5. **Live performance knobs.** `setIntensity`, `setDensity`, `setMood` on the engine
   that remap onto the session's existing fields (`dynamics`, `texture`, `arpRole`)
   without rebuilding the engine.
6. **Theme sharing.** Serialize a full piece (options + seed + form) to a compact
   string for `?t=` share links in the playground.

---

## Phase 4 — Surfaces (where unda is used)

1. **Framework bindings.** `useUnda()` React hook and a Svelte store around
   `createEngine` (start/pause/dispose lifecycle handled).
2. **"unda radio" site.** Full-page player: style presets, seed sharing, now-playing
   form strip, and a download button.
3. **unda MCP server.** Tools: `compose_music` (returns MIDI/WAV), `list_styles`,
   `describe_raga`, `render_loop`. Agents could then generate music as a tool call.
4. **Telegram bot.** `/make calm lofi 42` → replies with a WAV.
5. **Game audio preset.** `setIntensity(0..1)` mapped onto the existing form textures
   (`build`/`breakdown`/`pulse` already exist in `src/compose/form.ts`).

Integrations with the other audio projects on this machine (seahorse, conch, lyrebird,
beluga, …) are deliberately out of scope here and belong in a later
`UNDA-INTEGRATIONS.md`.

---

## Guide research review (the "generative audio laboratory" handoff)

A research handoff proposed expanding Ditty into a local-first generative audio
laboratory by incrementally integrating: SynthLab (instruments), Tonal (theory),
Undertone (patterns), Ambient Forge (environmental), Synthlet (worklet DSP), EZ Web Audio
(granular), Meyda (reactive), Smplr (samples), Tone.js MIDI, Simplex Noise, Soundgineer,
FaustWasm, Aether and Tone.js. Its spine is right: **Ditty stays the core, one transport,
one AudioContext, typed module interfaces, local-first, incremental versions V0.1–V0.9.**
My notes on it:

- **Sequencing.** Do **MIDI export** and the **AudioWorklet scheduler** _before_ SynthLab.
  MIDI export is pure and testable in Node, and unlocks every host; the worklet fixes
  Ditty's documented mobile background-playback gap. SynthLab extraction is the highest-
  uncertainty item and should not gate the cheap wins.
- **Prove the seam with something small.** SynthLab is a React/TS workstation, and
  extracting DSP out of a React app is where such projects die. Prove the
  `InstrumentBackend` seam with Smplr or EZ Web Audio first, _then_ bring SynthLab onto a
  seam that already works. Prototype exactly one instrument before broad extraction.
- **Tonal is partly redundant.** Ditty already has a bespoke, heavily-tested theory layer
  (scales, ragas, chords, functional progressions). Use Tonal only for what Ditty lacks
  (chord transformations, voicings), never to replace the working brain.
- **Dependency rule.** The pure core enforces zero runtime deps in CI, so every library
  above must live in the audio shell or a separate package, never in the pure layer.
- **Reactive intelligence last.** Meyda feedback loops are the easiest place to get
  runaway gain or unstable modulation; keep the feedback bounded and slow (their V0.7).
- **Environmental audio.** Check whether Ambient Forge layers are actually needed before
  adding them; Ditty's noise table plus filters already cover a lot of wind/rain.
- **Licenses.** Every extracted asset, preset and sample needs its own attribution check.

Net: good document, right spine. Reordered, it becomes: MIDI + worklet scheduler →
backend seam with a small library → SynthLab instruments → modulation/reactive layers.

---

## Suggested next three moves

1. **Long-form piece mode** (Phase 2.8) with a real ending, since endless loops are the
   engine's main limitation for rendering finished tracks.
2. **MIDI export** (Phase 1.3) + **AudioWorklet scheduler** (Phase 3.1) per the Guide review.
3. **Rebrand + auto-deploy** (Phase 1.1–1.2) once the engine does more than upstream.

Each is independently shippable and leaves the pure core's boundary intact.
