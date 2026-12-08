# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-08

### Added

- RAPT Pill hydrometers of a RAPT account in Gladys, read from the official
  RAPT cloud API: gravity and original gravity (SG, °Plato or °Brix),
  estimated ABV, apparent attenuation, temperature (°C or °F), battery, signal
  and age of the last reading.
- Original gravity from the running RAPT profile session, else learnt from the
  readings (four days of telemetry read once per Pill).
- Scene triggers: gravity stable for 12, 24, 48 or 72 hours (end of
  fermentation), temperature out of the configured range, battery low.
- Scene action "Read the fermentation": the last values of a Pill for the next
  actions of a scene.
- Dashboard widget "Fermentation": tiles, gravity curve of the week and
  details of a Pill, or one line per Pill.
- "Test the connection" button; texts in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-rapt-pill/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-rapt-pill/releases/tag/v1.0.0
