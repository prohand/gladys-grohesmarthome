# GROHE Smarthome for Gladys Assistant

External integration for [Gladys Assistant](https://gladysassistant.com) that brings
your **GROHE Smarthome** appliances into Gladys: watch for water leaks, shut off the
water, follow the pressure and the consumption, and tap water from a GROHE Blue — from
the dashboard, scenes and the Gladys app.

Built from the official template
[GladysAssistant/integration-template-js](https://github.com/GladysAssistant/integration-template-js)
with the SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

> **Cloud integration.** GROHE Smarthome appliances only talk to the GROHE cloud: the
> integration signs in with the account of the GROHE Sense app and needs Internet
> access. GROHE publishes no official API; the integration uses the one of the app, as
> the other home automation projects do.

## Supported appliances

| Appliance                      | In Gladys                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------- |
| GROHE Sense                    | water leak, temperature, humidity, battery                                       |
| GROHE Sense Guard              | water valve (open / close), leak, flow, pressure, water temperature, today's use |
| GROHE Blue Home / Professional | filter remaining, CO2 remaining (tapping water is a scene action)                |

On top of the devices:

| Capability                                  | Key                     |
| ------------------------------------------- | ----------------------- |
| Scene trigger: a water leak is detected     | `leak_detected`         |
| Scene trigger: a GROHE notification arrives | `notification_received` |
| Scene trigger: a valve opens or closes      | `valve_changed`         |
| Scene action: open or close a valve         | `set_valve`             |
| Scene action: measure the water now         | `measure_now`           |
| Scene action: tap water from a GROHE Blue   | `dispense_water`        |
| Dashboard widget: GROHE water               | `grohe_overview`        |

User documentation: [English](docs/en.md) · [Français](docs/fr.md) ·
[Deutsch](docs/de.md) · [Español](docs/es.md).

## Catalog

- Transport: `cloud`.
- Categories: security, appliances, environment.
- Countries: the European countries GROHE Smarthome is sold in (`countries` in the
  manifest: AT, BE, CH, CZ, DE, DK, ES, FI, FR, GB, HU, IE, IT, LU, NL, NO, PL, PT, SE,
  SK). The integration stays findable by search everywhere.
- Requires **Gladys 5.3.0** or newer (`keywords`, `countries`, widgets and scenes).

## Project structure

```
.
├─ index.js                          # SDK instance + connect
├─ src/
│  ├─ integration.js                 # wiring: handlers, read timer, publications
│  ├─ config.js                      # config defaults + normalization
│  ├─ connection.js                  # status line and "Test the connection" texts
│  ├─ i18n.js                        # en, fr, de, es
│  ├─ grohe/
│  │  ├─ client.js                   # GROHE cloud: login, tokens, API
│  │  ├─ appliances.js               # dashboard -> appliances and readings
│  │  ├─ notifications.js            # GROHE notification codes
│  │  └─ service.js                  # the account between two reads
│  ├─ devices/                       # one file per family of appliances
│  ├─ scenes.js                      # scene triggers and actions
│  └─ widgets.js                     # dashboard widget
├─ docs/                             # user documentation (en, fr, de, es)
├─ test/                             # node --test, fake Gladys + fake GROHE cloud
├─ gladys-assistant-integration.json # manifest
├─ Dockerfile                        # Node 24 Alpine, read-only rootfs ready
├─ CHANGELOG.md                      # Keep a Changelog, rolled by the Release workflow
├─ CLAUDE.md                         # project rules for coding assistants & contributors
├─ SECURITY.md                       # how to report a vulnerability privately
└─ .github/                          # CI, release, build, GitHub releases, dependabot
```

## Development

```bash
npm install
npm run format:check
npm run lint
npm test
```

The tests use the fake Gladys of the SDK (`createFakeGladys`) and a fake GROHE cloud
(`test/helpers/fakeGrohe.js`): they never touch the network.

Run it against a real Gladys:

```bash
GLADYS_HOST_API_URL="http://localhost:1443" \
GLADYS_INTEGRATION_TOKEN="<token>" \
GLADYS_INTEGRATION_SELECTOR="grohe-smarthome" \
LOG_LEVEL=debug \
npm start
```

## Workflows

The same as [prohand/gladys-devmel](https://github.com/prohand/gladys-devmel):

- `ci.yml` — Prettier, ESLint and tests on Node 22 and 24; on pull requests, the store
  admission checks and a Docker build.
- `release.yml` — **Actions → Release → Run workflow** (patch / minor / major): bumps
  `package.json` and the manifest, rolls `CHANGELOG.md`, tags, builds the image and
  publishes the GitHub Release, then runs the full store checks.
- `build.yml` — multi-arch image (`linux/amd64` + `linux/arm64`) to `ghcr.io`.
- `github-release.yml` — a GitHub Release for every `vX.Y.Z` tag.
- `dependabot.yml` — npm weekly, GitHub Actions and the Docker image monthly.

## Publish

1. Add the GitHub topic `gladys-assistant-integration` to the repository.
2. Describe the changes under `## [Unreleased]` in `CHANGELOG.md`.
3. Run **Actions → Release**. The store indexer picks up the new version.
4. Turn on **Private vulnerability reporting** in the repository settings
   ([SECURITY.md](SECURITY.md) sends reporters there).

## License

Apache-2.0. GROHE is a trademark of its owner; this project is not affiliated with
GROHE.
