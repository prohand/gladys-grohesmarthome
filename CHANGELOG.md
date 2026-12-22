# Changelog

All notable changes to this integration are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/), bumped by the Release workflow.

## [Unreleased]

## [1.0.2] - 2026-12-22

- Maintenance release, no functional change.

## [1.0.1] - 2026-11-22

### Added

- First version of the GROHE Smarthome integration, built on the official Gladys
  JavaScript template.
- Sign-in with the GROHE Sense app account (GROHE cloud, refreshed every 5 minutes by
  default, one read for the whole account).
- GROHE Sense: water leak, temperature, humidity and battery.
- GROHE Sense Guard: water valve (open / close from Gladys), leak, flow, pressure, water
  temperature and today's water use.
- GROHE Blue Home and Blue Professional: filter and CO2 remaining.
- Scene triggers: a water leak is detected, a GROHE notification arrives, a valve opens
  or closes.
- Scene actions: open or close a valve, measure the water now, tap water from a GROHE
  Blue.
- "GROHE water" dashboard widget: cloud status, leaks, valves, live pressure and water
  use, last notifications, buttons to shut off the water and refresh.
- "Test the connection" button in the Configuration screen.
- Texts and documentation in English, French, German and Spanish.
- Catalog: `cloud` transport, search keywords and the European countries GROHE
  Smarthome is sold in.

[Unreleased]: https://github.com/prohand/gladys-grohesmarthome/compare/v1.0.2...HEAD
[1.0.2]: https://github.com/prohand/gladys-grohesmarthome/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/prohand/gladys-grohesmarthome/releases/tag/v1.0.1
