# RAPT API fixtures

No RAPT account was available: the shapes come from the official Swagger
specification of the API (`https://api.rapt.io/swagger/v1/swagger.json`,
schemas `HydrometerModel`, `HydrometerTelemetryModel`,
`ProfileSessionStatusModel`, read on 2026-12-07), the values from the units the
community clients use (gravity in points, 1012.4 for 1.0124 SG; temperature in
°C; battery in %; RSSI in dBm: rapt-brewing-hacs, rapt2mqtt, rapt-predict).
Ids, serial numbers, MAC addresses (locally administered `02:…`) and the e-mail
are invented.

- `hydrometers.json`: GetHydrometers. A Pill without a profile session (its
  original gravity is learnt by the integration), a Pill with a running
  session (`originalGravity` 1056) and a date without a zone, and a deleted
  Pill the integration leaves out.
- `telemetry.json`: GetTelemetry, two records of the first Pill.
- `token.json`: the answer of `https://id.rapt.io/connect/token` (the token
  is fake).
- `token-invalid-grant.json`: the **real** answer of the token endpoint to a
  wrong API secret (HTTP 400), captured on 2026-12-07. A request without a
  token, or with an invalid one, gets the real `401` with an empty body and
  `WWW-Authenticate: Bearer` (`error="invalid_token"`), as the fake cloud does.
