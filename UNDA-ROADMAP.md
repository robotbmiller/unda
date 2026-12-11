# unda roadmap

`unda` is a fork of [ditty](https://github.com/simpllyf/ditty) (MIT, v0.6.0 @ `4b9322f`):
a zero-dependency, harmony-led generative music engine for the browser. This roadmap
covers (1) making the fork usable, (2) dovetailing it with the other audio projects on
this machine, and (3) product directions worth building.

**Status today**

- Fork: https://github.com/robotbmiller/unda
- Playground (live): https://robotbmiller.github.io/unda/ — static site on GitHub Pages,
  engine bundled from this repo's `dist/` by `scripts/build-site.mjs`.
- Upstream remote: `git remote add upstream https://github.com/simpllyf/ditty.git`

---

## Guardrails

- **MIT stays.** Keep `LICENSE` and the upstream credit; a fork may rename everything
  else, but the copyright notice must travel with the code.
- **Track upstream.** Merge `upstream/main` occasionally; the fork stays useful only if
  it doesn't rot against 153 commits of upstream polish.
- **Keep "pure brain, thin shell".** `src/audio/synth.ts` is the only file allowed to
  touch Web Audio; everything else is pure and runs in Node. Any integration that breaks
  this boundary should live outside the core.
- **Decide the dependency rule once.** The core enforces zero runtime deps
  (`scripts/check-no-deps.mjs`). If unda adopts samplers/SF2/MIDI libs, they belong in
  separate packages or the audio shell, not the pure layer.

---

## Phase 1 — Make it yours (days, not weeks)

1. **Rebrand.** Package name `unda` (or `@robotbmiller/unda`), README, site `<title>` and
   copy. The name means "wave" in Latin; lean into it.
2. **Pages auto-deploy.** Today `gh-pages` is pushed by hand. Add a GitHub Actions
   workflow that builds (`tsup` → `build-site.mjs`) and publishes on every push to
   `main`, so the playground never drifts from the source.
3. **MIDI export — the single highest-leverage addition.** Add `scoreToMidi(score)` to
   the pure layer. A `Score` is already Hz + beats + velocity, so:
   `midiPitch = round(69 + 12·log2(freq/440))`, `ticks = beats × PPQ`.
   - Unlocks every MIDI host you own: Pagan, Koala, FL Studio, seahorse, any DAW.
   - Keep it zero-dep (a ~100-line SMF writer) or put `@tonejs/midi` in a separate
     `unda-midi` package so the core stays clean.
4. **CLI.** `unda render --style calm --seed 42 --out track.wav` (needs an
   `OfflineAudioContext` polyfill in Node, e.g. `node-web-audio-api`) and
   `unda midi --seed 42 > track.mid` (pure, no audio needed).
5. **Publish or vendor.** Either publish to npm under your scope or keep it a private
   fork; the playground works either way.

---

## Phase 2 — The audio constellation

The projects already on this machine that unda should dovetail with:

| Project | What it is | The seam with unda |
| --- | --- | --- |
| **seahorse** (`midi-mcp-server`) | MCP server for AI-driven MIDI composition, runs on Cloudflare Workers, deps: `@tonejs/midi`, `tonal`, `smplr` | Add a `create_music` tool that calls unda's pure brain and returns MIDI + preview. Same TypeScript stack. |
| **conch** | Procedural SoundFont (SF2) generator (Python + `spessasynth_core`) | Feed its SF2 banks into the browser via `smplr` → unda gets **real instruments** instead of synth patches. |
| **lyrebird / pagan** | Bridge between Pagan (Android sequencer) and Koala Sampler; MIDI fixture + analysis tooling | unda → MIDI → Pagan for hands-on editing; Pagan WAV → Koala. |
| **beluga** | Production-card stash for Koala + FL Studio sessions | unda's recipe (style, raga, instruments, groove, bpm, seed) is a ready-made production card. |
| **roost / eggdrop** | Local preview + temporary public publish | Preview the playground locally, share snapshots during development. |

Services available on this machine right now:

| Service | Status | Best use |
| --- | --- | --- |
| GitHub Pages | **live** | the playground |
| GitHub Actions | available (free) | CI + auto-deploy + scheduled renders |
| Netlify | authenticated | mirror site / serverless functions |
| Vercel | authenticated (`robotblz`) | app + serverless API |
| Cloudflare Workers | CLI installed, **needs `wrangler login`** | remote MCP endpoint / render API |
| Neon | CLI installed | a "share this track" seed store |

Integration ideas, in order of payoff:

1. **unda as an MCP server** (see Phase 3) or **unda inside seahorse** — one of the two.
   seahorse already speaks MCP; adding unda's brain gives it endless generative material.
2. **conch → smplr → unda.** Introduce a one-method `InstrumentBackend` seam in the
   audio shell (`playNote(patch|sample, note)`) and let a sampler backend load conch's
   SF2. The pure layer never learns about samples.
3. **unda → MIDI → Pagan/Koala/FL Studio.** Phase 1's MIDI export is the whole bridge.
4. **beluga cards from unda recipes.** A `unda card --seed 42` that prints the production
   card fields beluga expects.
5. **Neon + serverless "share" links.** Today a track is `seed + style`; a tiny API can
   store the full option set (and an optional rendered WAV URL) behind a short id, so a
   shared link reproduces the exact piece.

---

## Phase 3 — Product directions (ranked by effort/impact)

1. **unda MCP server on Cloudflare Workers.** Tools: `compose_music` (returns MIDI/WAV
   base64), `list_styles`, `describe_raga`, `render_loop`. Agents (Claude.ai, ChatGPT,
   Buddy) could then *generate music as a tool call*. This is the AI-native play and the
   pattern already exists in seahorse.
2. **Telegram bot.** `/make calm lofi 42` → replies with a WAV. Can run on a free Worker
   cron or on the phone through the Buddy harness.
3. **Adaptive game audio.** `setIntensity(0..1)` mapped onto the form's existing
   `dynamics`/`texture`/`arpRole` fields (`src/compose/form.ts` already builds
   build/breakdown/pulse textures). Ship a `game` preset.
4. **Stems export.** `buildLoop` already iterates parts; render each voice to its own
   channel → a stems ZIP for DAW import.
5. **Framework bindings.** `useUnda()` React hook and a Svelte store around
   `createEngine` (start/pause/dispose lifecycle handled).
6. **"unda radio" site.** Full-page player with style presets, seed sharing, and a
   now-playing form strip; deploy on Netlify/Vercel.
7. **Koala/FL export pack.** One ZIP: MIDI + stems WAV + SF2 reference + beluga card.
8. **Raga explorer.** Visualize scales, arohana/avarohana paths, the drone, and which
   swaras carry kampita. Educational angle: upstream's reference consumer is a kids'
   learning app (`learnwithoslo`).
9. **Discord bot / lo-fi radio.** A 24/7 generated stream as a voice channel bot.

---

## Phase 4 — Engine upgrades (deep)

- **AudioWorklet scheduler** to fix the mobile background-playback limitation (the
  README's own known gap: a JS timer gets throttled when the tab is hidden).
- **Sample/SF2 instruments** through the backend seam above (conch).
- **MIDI input / jam mode.** Let a controller play over the generated bed.
- **More ragas/styles** as data entries (upstream's registry makes this additive).
- **Piece-to-piece transitions.** Crossfade between forms instead of a hard rebuild.
- **Tempo maps / odd meters** beyond the current per-section tempo scaling.

---

## Suggested next three moves

1. **MIDI export + Pages auto-deploy** (Phase 1.2–1.3) — small, unlocks the ecosystem.
2. **unda MCP server on Workers** (Phase 3.1) after `wrangler login` — the biggest
   multiplier for how you already use agents.
3. **conch SF2 → smplr instruments** (Phase 2.2) — the biggest jump in sound quality.

Each of these is independently shippable and leaves the pure core untouched.
