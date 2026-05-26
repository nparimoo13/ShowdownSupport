# ShowdownSupport

A Chrome extension that suggests optimal moves and switches during
[Pokemon Showdown](https://play.pokemonshowdown.com/) battles.
Ranks every legal action with a deterministic engine built on
[`@smogon/calc`](https://www.npmjs.com/package/@smogon/calc) and
[`@pkmn/data`](https://www.npmjs.com/package/@pkmn/data).

The extension is **suggest-only**. It never clicks for you.

## Features

- Live battle state extraction from both the classic Backbone client and
  the new preact client.
- Per-turn move scoring using exact player stats from the server-sent
  request, plus opponent-set inference (revealed info + sensible defaults).
- Switch scoring that weighs incoming damage, hazards, speed, and
  remaining HP.
- Team preview lead recommendation.
- Terastallize re-scoring when legal.
- Three aggressiveness presets (safe / balanced / aggressive) tunable
  from the popup.
- Highlights the recommended move or switch button in Showdown's own UI.
- Runs 100% in the browser. No network calls, no API keys, no companion
  app.

## Supported formats

All singles formats. The engine is gen-aware via `@smogon/calc` so it
applies the right mechanics for Gen 1 through Gen 9.

Doubles, triples, free-for-all, and multi-battles are out of scope for
the current version.

## Install (developer mode)

1. Run `npm install`.
2. Run `npm run build`.
3. Open `chrome://extensions` and enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/` folder.
5. Open <https://play.pokemonshowdown.com/> and start a battle.

The suggestion panel appears at the side of the page on your turn.

## Project layout

```
src/
  bridge/injected.ts       MAIN-world script that reads PS internals
  bridge/snapshotBuilder.ts Showdown room -> BattleSnapshot
  content/index.ts         ISOLATED-world orchestrator + UI driver
  engine/
    snapshot.ts            BattleSnapshot types
    inference.ts           Opponent set inference
    damage.ts              @smogon/calc wrapper
    scorer.ts              Action ranking with explanations
    explain.ts             Human-readable reason strings
  ui/overlay.ts            Fixed-position suggestion panel
  background/service-worker.ts Settings defaults
  popup/popup.ts           Popup wiring
  common/                  Shared message + settings code
public/
  manifest.json            MV3 manifest
  popup.html
  assets/                  CSS shipped to the page
tests/
  engine/                  vitest unit tests
  fixtures/                Hand-built BattleSnapshot fixtures
```

## How it works

```
Showdown page             Extension
+----------------+        +-----------------------+
| PS client      |        | content.js (ISOLATED) |
|  window.PS     |        |  -> overlay UI        |
|  room.request  |        |  -> scorer            |
|  room.battle   |        +-----------------------+
+--------+-------+                ^ window.postMessage
         |                        |
         v                        |
+----------------+                |
| bridge.js MAIN |----------------+
| reads PS, emits BattleSnapshot |
+--------------------------------+
```

The bridge runs in the page's MAIN world so it can read PS internals
(content scripts can't reach them from the ISOLATED world). Every 250 ms
it checks each battle room for changes (new turn, new request, new log
line) and posts a normalized `BattleSnapshot` to the content script via
`window.postMessage`. The content script runs the scorer and re-renders
the overlay.

## Scoring overview

For each legal action the scorer combines:

- KO probability and expected damage from `@smogon/calc`
- Type effectiveness
- Speed comparison
- Survival on switch (worst-case incoming damage)
- Recoil and hazard penalties
- Aggressiveness preset weights

The output is an ordered list of `ScoredAction`s with an explanation
string and confidence indicator. Confidence is reduced when the
opponent's item, ability, EVs, or moves are inferred rather than
observed.

## Development

```
npm install         # install deps
npm run build       # production build into dist/
npm run build:dev   # unminified build with sourcemaps
npm run typecheck   # tsc --noEmit
npm test            # vitest run
```

Each extension entry (`content`, `bridge`, `background`, `popup`) is
built as a self-contained IIFE — Chrome runs each script in its own
context, so they cannot share runtime chunks.

## Known limitations

- Content script bundle is ~860 kB gzipped because `@smogon/calc` plus
  `@pkmn/data` ship the full dex. Lazy-loading per generation is on the
  roadmap.
- Opponent EV/IV spread inference uses simple defaults (max in the
  better offensive stat + 252 Speed for non-random formats). A Smogon
  usage-stats integration would improve accuracy.
- Status-move utility (hazards, screens, Encore, Toxic) is currently
  scored generically — strong utility plays may rank lower than they
  should.
- Mega Evolution and Z-Moves are not yet scored.

## License

MIT for the extension code. Bundled dependencies retain their own
licenses (`@smogon/calc` and `@pkmn/*` are MIT).
