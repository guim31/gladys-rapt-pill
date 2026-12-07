# RAPT Pill for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
**RAPT Pill** floating hydrometer and thermometer by KegLand, through the
official RAPT cloud API (`https://api.rapt.io`).

> **Developed without the hardware: feedback welcome.** No Pill nor RAPT
> account was used to write it: the code follows the official Swagger
> description of the API, the units used by the community clients, and the
> real answers of the token endpoint to wrong credentials. The test suite runs
> against an in-memory RAPT cloud built from them. Please report what works
> and what does not in the [issues](https://github.com/guim31/gladys-rapt-pill/issues).

## Features

- **One Gladys device per Pill**: gravity and original gravity (SG, °Plato or
  °Brix), estimated ABV, apparent attenuation, temperature (°C or °F),
  battery, signal, and the **age of the last reading**.
- **Original gravity** from the running RAPT profile session, else learnt
  from the readings (the Pill's last four days of telemetry are read once).
- **Scene triggers**: gravity stable for 12, 24, 48 or 72 hours (the end of
  the fermentation), temperature out of the configured range, battery low.
  Each fires once per event, and is remembered across restarts.
- **Scene action** "Read the fermentation": the last values of a Pill for the
  next actions of a scene (a daily message, a chamber to turn off…).
- **"Fermentation" dashboard widget**: one Pill with four tiles, its gravity
  curve of the week and its details, or one line per Pill.
- **Test the connection** button.
- Readings on the integration's own timer (5 to 60 minutes, 15 by default),
  at most 60 API requests an hour, 429 answers honoured.
- Texts and documentation in English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or newer, with Internet access.
- RAPT Pills registered in the RAPT app, and an **API secret** of the account
  (RAPT app → My Account → API Secrets). KegLand provides the API without
  support and may change it without notice.

## Installation

In Gladys: **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-rapt-pill` (or from the store once
published). Then fill in the e-mail of the RAPT account and the API secret,
press **Test the connection**, and add the Pills from the **Discovery** tab.
The full documentation is in [docs/en.md](docs/en.md) (also
[fr](docs/fr.md), [de](docs/de.md), [es](docs/es.md)).

The Pill can also publish its readings locally over MQTT or by webhook (Pill
settings in the RAPT app): this integration does not use them; Gladys' MQTT
integration can receive them.

## Limits

- Cloud only: no reading without Internet, and only as often as the Pill
  sends.
- The units of the API are not documented: the gravity is read in points
  (1012.4 for 1.0124 SG), as the community clients do, SG and Plato values
  being accepted too; the temperature in °C.
- ABV and attenuation are estimates ((OG − SG) × 131.25).
- Other RAPT devices (BrewZilla, Fermentation Chamber, Temperature
  Controller…) are not handled.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [CLAUDE.md](CLAUDE.md) for the architecture and the rules of the project.

## Credits

- The RAPT API, its Swagger description and wiki
  ([gitlab.com/rapt.io/public](https://gitlab.com/rapt.io/public/-/wikis/RAPT-API))
  by KegLand.
- The units of the API and the brewing formulas, as used by
  [sbaird123/rapt-brewing-hacs](https://github.com/sbaird123/rapt-brewing-hacs)
  (MIT), [berra200/home-assistant-rapt-cloud-link](https://github.com/berra200/home-assistant-rapt-cloud-link)
  (MIT) and rapt2mqtt. No code was copied.
- The cover uses the RAPT logo of [rapt.io](https://rapt.io), a trademark of
  KegLand.

This integration is **not affiliated with KegLand**. RAPT and RAPT Pill are
trademarks of KegLand.

## License

[Apache-2.0](LICENSE).
