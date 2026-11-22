# CLAUDE.md

Project rules for coding assistants (Claude Code reads this file) and for human
contributors.

## What this is

A Gladys Assistant **external integration** (Node 22+, ESM, no build step, one runtime
dependency: `@gladysassistant/integration-sdk`) for **GROHE Smarthome**: GROHE Sense
(water detector), GROHE Sense Guard (motorised valve on the main pipe) and GROHE Blue
Home / Professional (filtering tap). Cloud only: it reads the GROHE cloud with the
account of the GROHE Sense app. Requires Gladys 5.3+. Scene triggers (leak detected,
notification received, valve changed), scene actions (set valve, measure now, dispense
water) and a "GROHE water" widget. Started from the official JavaScript template
(GladysAssistant/integration-template-js); the CI / release workflows are those of
prohand/gladys-devmel.

## Commands

```bash
npm install
npm test                                    # node --test (built-in runner)
node --test test/service.test.js            # one file
node --test --test-name-pattern "valve"     # tests whose name matches
npm run lint                                # eslint .
npm run format:check                        # prettier --check . (CI gate)
npm run format                              # prettier --write .
npx github:GladysAssistant/integration-store .   # store admission checks
```

CI runs `format:check`, `lint`, `test` on Node 22 and 24, plus the store checks and a
Docker build on pull requests. Releases: **Actions → Release** only (bumps
`package.json`, manifest `version` + `docker_image`, rolls the changelog, tags, builds,
publishes the GitHub Release).

## Architecture

```
index.js                    SDK instance + connect, nothing else
src/integration.js          the wiring: handlers, read timer, publications (testable)
src/config.js               DEFAULT_CONFIG (mirrors the manifest) + normalization + log level
src/connection.js           status line and "Test the connection" texts
src/i18n.js                 LANGUAGES = en, fr, de, es; pick / localize
src/grohe/client.js         GROHE cloud: Keycloak login, token refresh, API calls
src/grohe/appliances.js     dashboard -> flat appliances; readings in Gladys units
src/grohe/notifications.js  GROHE notification codes -> level, leak flag, texts
src/grohe/service.js        the account between two reads: sync(), commands, changes
src/devices/                one blueprint per family (sense, senseGuard, blue)
src/scenes.js               scene triggers (events of a read) and scene actions
src/widgets.js              the grohe_overview widget and its buttons
test/helpers/fakeGrohe.js   fake GROHE cloud behind a fetch function
```

### Invariants worth knowing

- **One read covers the whole account** (dashboard + Sense Guard valves +
  notifications), every `poll_frequency` seconds, on a timer of its own — not Gladys'
  per-device poll. The devices are published without `poll_frequency`.
- **The first read after a start is a baseline**: the notifications already in the
  GROHE app never fire scene triggers again at every restart.
- **Gladys' own valve orders never fire `valve_changed`**: `setValve` stores the new
  state at once, so the next read sees no change (a scene bound to the trigger would
  loop otherwise).
- **States are published only for the devices the user added** (`getDevices()`), with
  `publishChangedStates` and a 30-minute heartbeat.
- **Units**: GROHE gives the flow in l/s, Gladys shows m³/h (×3.6).
- **Leak feature** = an unread leak notification (flood, water detected, pipe break,
  micro-leak) for that appliance; it goes back to 0 once read in the GROHE app.
- **Tokens stay in memory**; the password and the tokens are never logged.
- **The GROHE API is unofficial** (the one the app uses): every reader is tolerant,
  a missing value is `null`, never a crash.

## Rules

- **External ids are forever**: `gladys.externalIds('appliance', <GROHE appliance id>)`,
  feature keys in the blueprints. Never derive them from a name or a room. The same
  goes for every key users store: config keys, action, trigger, scene action, widget
  and option values.
- **Every feature carries `name`, `min`, `max`, `read_only` and `has_feedback`**
  (helpers in `src/devices/features.js`; `test/devices.test.js` checks it).
- **The container rootfs is read-only.** Write only under `/data`.
- **Versions belong to the Release workflow.** Never edit `version` in `package.json`
  or the manifest, nor the `docker_image` tag, by hand.
- **Changelog.** Every user-visible change adds a line under `## [Unreleased]` in
  `CHANGELOG.md`. Never write a version heading: the Release workflow does it.
- **Manifest.** Every text is `{ en, fr, de, es }` (test enforced). `keywords` and
  `countries` need `gladys_version >= 5.3.0`. `transports` is `["cloud"]`.
  `test/manifest.test.js` ties the manifest to the code: change both sides together.
- **User-facing text** is in the four languages: messages, widget, manifest and
  `docs/en.md`, `docs/fr.md`, `docs/de.md`, `docs/es.md`, kept in sync.
- **Style.** Prettier formats, ESLint catches mistakes. Comments explain why, in
  English. Tests never touch the network (`test/helpers/fakeGrohe.js`).
