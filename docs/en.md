# RAPT Pill

Brings your **RAPT Pill** floating hydrometers (KegLand) into Gladys: gravity, original gravity, estimated ABV, apparent attenuation, temperature, battery, signal and age of the last reading, read from the official RAPT cloud API. Scene triggers tell you when the fermentation is over (stable gravity), when the fermenter is too cold or too hot, and when a Pill needs a new battery. A dashboard widget shows where each batch stands.

> **Developed without the hardware: feedback welcome.** This integration was written from the official Swagger description of the RAPT API and the units used by the community clients, without a Pill nor a RAPT account. If something looks wrong, open an issue: https://github.com/guim31/gladys-rapt-pill/issues

This integration is not affiliated with KegLand. RAPT and RAPT Pill are trademarks of KegLand.

## Requirements

- Gladys Assistant **5.1.0** or newer, with Internet access: the values come from the RAPT cloud, not from the Pill.
- One or more RAPT Pills registered in the RAPT app (https://app.rapt.io), sending over Wi-Fi or through a RAPT Bluetooth bridge (Fermentation Chamber, Temperature Controller, BrewZilla…).
- An **API secret** of your RAPT account. KegLand provides the API without support, and may change it without notice.

## Configuration

1. In the RAPT app, open **My Account → API Secrets** and create a secret. Copy it at once: it is shown only once.
2. In Gladys, open **Integrations**, install **RAPT Pill** (Integrations → Install from GitHub, address `https://github.com/guim31/gladys-rapt-pill`, or from the store), then fill in its configuration:
   - **RAPT account e-mail** and **API secret** (the secret, not your password);
   - **Gravity unit**: SG (1.050), degrees Plato or degrees Brix. Choose it before adding the Pills: another unit later creates new gravity features, named with the unit, and Gladys proposes "Update";
   - **Temperature unit**: °C or °F, for the temperature feature, the widget and the range below;
   - **Refresh interval**: 5 to 60 minutes (15 by default, the default sending interval of a Pill);
   - **Lowest / highest fermentation temperature**: the range of the "Temperature out of range" trigger, in the unit above;
   - **Low battery threshold**: 10, 20 or 30 %;
   - **Language of the feature names**: French by default.
3. Press **Test the connection**: the message lists the Pills found and the API requests of the hour.
4. Open the **Discovery** tab of the integration and add the Pills to Gladys.

## Devices and features

One Gladys device per Pill of the account, named as in the RAPT app:

| Feature (English names) | Unit          | What it is                                                                                     |
| ----------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| Gravity                 | SG, °P or °Bx | the last gravity sent by the Pill                                                              |
| Original gravity        | SG, °P or °Bx | the one of the running RAPT profile session, else the highest gravity of the batch (see below) |
| Estimated ABV           | %             | (OG − SG) × 131.25                                                                             |
| Apparent attenuation    | %             | (OG − SG) / (OG − 1)                                                                           |
| Temperature             | °C or °F      | the temperature of the liquid                                                                  |
| Battery                 | %             |                                                                                                |
| Signal (dBm)            | dBm           | Wi-Fi or Bluetooth signal of the Pill                                                          |
| Age of the last reading | minutes       | a Pill that stops sending (flat battery, out of range) shows a growing age                     |

Without a profile session in the RAPT app, the integration learns the original gravity itself: the highest gravity of the batch, a new batch starting when the gravity rises by 0.010 or more (the Pill moved to a new wort). The first time it sees a Pill, it reads its last four days of telemetry.

A Pill silent for more than six hours shows as unreachable, and its values are no longer published.

## Widget

The **Fermentation** widget shows, for one Pill, the gravity, the estimated ABV, the apparent attenuation and the temperature, the gravity curve of the week (once the Pill is added to Gladys), and the details: original gravity, "Stable for 30 h" once the gravity holds still, battery, signal, last reading. Without a Pill chosen, it shows one line per Pill. The curve and the details can be hidden in the widget settings.

## Triggers and actions

Three scene triggers, each fired once per event:

- **Gravity stable (end of fermentation)**: the gravity of a fermenting batch has held still (within ±0.001) for 12, 24, 48 or 72 hours. Choose the duration in the trigger; the gravity, ABV and attenuation are scene variables. A Pill resting in water never fires it: the gravity must have dropped by 0.005 at least. A plateau already reached when the Pill is added to Gladys is not announced: only the next durations are.
- **Temperature out of range**: the temperature left the range of the configuration, too cold or too hot (filter on the direction). It fires again only after coming back 0.5° inside the range.
- **Battery low**: the battery fell to the threshold of the configuration; it fires again after a battery rose 10 points above it.

One scene action, **Read the fermentation**: it gives the last gravity, original gravity, ABV, attenuation, temperature, battery and hours of stable gravity of a Pill to the next actions of the scene (to build a message, for example). It fails when the Pill has no recent reading.

## Scene examples

- "Gravity stable (end of fermentation)" for 48 hours → send a message "Pale ale: {{gravity}}, {{abv}} %, ready to bottle".
- "Temperature out of range", too hot → turn on the fan of the fermentation room, and send a message.
- Every morning at 8:00 → **Read the fermentation** → send a message with the gravity and the hours of stable gravity.

## Refresh and API quota

The integration reads the RAPT cloud on its own timer: one request per reading for every Pill of the account, plus a token every 55 minutes (the RAPT wiki asks to reuse tokens until they expire) and, once per new Pill, its last four days of telemetry. At 15 minutes that is about five requests an hour. KegLand publishes no quota but tracks API requests and can revoke abusive accesses: the integration never sends more than 60 requests an hour, and waits as long as asked after an HTTP 429. Reading faster than the Pill sends brings nothing.

The Pill can also send its readings locally over MQTT or by webhook (settings of the Pill in the RAPT app). This integration does not use them; Gladys' MQTT integration can receive them.

## Troubleshooting

- "e-mail or API secret refused": check the e-mail of the account, and create a new secret (an API secret cannot be displayed again).
- "too many requests to the RAPT cloud": the readings resume by themselves; lengthen the interval if another tool reads the same account.
- No Pill: check that the Pill is registered in the RAPT app with the same account.
- To see the details, set `LOG_LEVEL=debug` in the integration settings: the logs never show the secret nor the token.

## Limits

- Values come from the cloud: no reading without Internet, and only as often as the Pill sends.
- The units of the API are not documented: the integration reads the gravity in points (1012.4 for 1.0124), as the community clients do, and accepts SG or Plato; the temperature in °C.
- ABV and attenuation are estimates; the original gravity learnt from the readings misses what happened before the Pill was in the wort.
- The other RAPT devices (BrewZilla, Fermentation Chamber, Temperature Controller…) are not handled.
