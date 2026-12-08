# RAPT Pill

Bringt deine schwimmenden **RAPT-Pill**-Spindeln (KegLand) in Gladys: Dichte, Stammwürze, geschätzter Alkohol, scheinbarer Vergärungsgrad, Temperatur, Batterie, Signal und Alter der letzten Messung, gelesen über die offizielle Cloud-API von RAPT. Szenen-Auslöser sagen dir, wann die Gärung fertig ist (stabile Dichte), wann der Gärbehälter zu kalt oder zu warm ist und wann eine Pill eine neue Batterie braucht. Ein Dashboard-Widget zeigt, wo jeder Sud steht.

> **Developed without the hardware: feedback welcome.** Ohne die Hardware entwickelt: Rückmeldungen sind willkommen. Diese Integration wurde nach der offiziellen Swagger-Beschreibung der RAPT-API und den Einheiten der Community-Clients geschrieben, ohne Pill und ohne RAPT-Konto. Wenn dir etwas falsch vorkommt, eröffne ein Ticket: https://github.com/guim31/gladys-rapt-pill/issues

Diese Integration ist nicht mit KegLand verbunden. RAPT und RAPT Pill sind Marken von KegLand.

## Voraussetzungen

- Gladys Assistant **5.1.0** oder neuer, mit Internetzugang: Die Werte kommen aus der RAPT-Cloud, nicht direkt von der Pill.
- Eine oder mehrere RAPT Pills, in der RAPT-App (https://app.rapt.io) registriert, die per WLAN oder über eine RAPT-Bluetooth-Brücke senden (Fermentation Chamber, Temperature Controller, BrewZilla…).
- Ein **API-Secret** deines RAPT-Kontos. KegLand stellt die API ohne Support bereit und kann sie ohne Vorankündigung ändern.

## Konfiguration

1. Öffne in der RAPT-App **Mein Konto → API Secrets** und erstelle ein Secret. Kopiere es sofort: Es wird nur einmal angezeigt.
2. Öffne in Gladys **Integrationen**, installiere **RAPT Pill** (Integrationen → Von GitHub installieren, Adresse `https://github.com/guim31/gladys-rapt-pill`, oder aus dem Store) und fülle die Konfiguration aus:
   - **E-Mail des RAPT-Kontos** und **API-Secret** (das Secret, nicht dein Passwort);
   - **Einheit der Dichte**: SG (1,050), Grad Plato oder Grad Brix. Wähle sie vor dem Hinzufügen der Pills: Eine andere Einheit erzeugt später neue Dichte-Funktionen, mit der Einheit im Namen, und Gladys schlägt „Aktualisieren“ vor;
   - **Temperatureinheit**: °C oder °F, für die Temperatur-Funktion, das Widget und den Bereich unten;
   - **Aktualisierungsintervall**: 5 bis 60 Minuten (standardmäßig 15, das Standard-Sendeintervall einer Pill);
   - **Niedrigste / höchste Gärtemperatur**: der Bereich des Auslösers „Temperatur außerhalb des Bereichs“, in der Einheit oben;
   - **Schwelle für schwache Batterie**: 10, 20 oder 30 %;
   - **Sprache der Funktionsnamen**: standardmäßig Französisch.
3. Drücke **Verbindung testen**: Die Meldung listet die gefundenen Pills und die API-Anfragen der Stunde.
4. Öffne den Tab **Entdeckung** der Integration und füge die Pills zu Gladys hinzu.

## Geräte und Funktionen

Ein Gladys-Gerät pro Pill des Kontos, benannt wie in der RAPT-App:

| Funktion (deutsche Namen)  | Einheit         | Was es ist                                                                                      |
| -------------------------- | --------------- | ----------------------------------------------------------------------------------------------- |
| Dichte                     | SG, °P oder °Bx | die letzte von der Pill gesendete Dichte                                                        |
| Stammwürze                 | SG, °P oder °Bx | die der laufenden RAPT-Profilsitzung, sonst die höchste Dichte des Suds (siehe unten)           |
| Geschätzter Alkohol        | %               | (StW − D) × 131,25                                                                              |
| Scheinbarer Vergärungsgrad | %               | (StW − D) / (StW − 1)                                                                           |
| Temperatur                 | °C oder °F      | die Temperatur der Flüssigkeit                                                                  |
| Batterie                   | %               |                                                                                                 |
| Signal (dBm)               | dBm             | WLAN- oder Bluetooth-Signal der Pill                                                            |
| Alter der letzten Messung  | Minuten         | eine Pill, die nicht mehr sendet (leere Batterie, außer Reichweite), zeigt ein wachsendes Alter |

Ohne Profilsitzung in der RAPT-App lernt die Integration die Stammwürze selbst: die höchste Dichte des Suds, wobei ein neuer Sud beginnt, wenn die Dichte um 0,010 oder mehr steigt (die Pill ist in eine neue Würze gewandert). Beim ersten Mal, wenn sie eine Pill sieht, liest sie deren Telemetrie der letzten vier Tage.

Eine Pill, die seit mehr als sechs Stunden schweigt, erscheint als nicht erreichbar, und ihre Werte werden nicht mehr veröffentlicht.

## Widget

Das Widget **Gärung** zeigt für eine Pill die Dichte, den geschätzten Alkohol, den scheinbaren Vergärungsgrad und die Temperatur, die Dichtekurve der Woche (sobald die Pill zu Gladys hinzugefügt ist) und die Details: Stammwürze, „Stabil seit 30 h“, wenn sich die Dichte nicht mehr bewegt, Batterie, Signal, letzte Messung. Ohne gewählte Pill zeigt es eine Zeile pro Pill. Die Kurve und die Details lassen sich in den Widget-Einstellungen ausblenden.

## Auslöser und Aktionen

Drei Szenen-Auslöser, jeder einmal pro Ereignis:

- **Dichte stabil (Gärende)**: Die Dichte eines gärenden Suds bleibt seit 12, 24, 48 oder 72 Stunden gleich (auf ±0,001). Wähle die Dauer im Auslöser; Dichte, Alkohol und Vergärungsgrad sind Szenen-Variablen. Eine Pill, die in Wasser liegt, löst ihn nie aus: Die Dichte muss um mindestens 0,005 gefallen sein. Ein Plateau, das beim Hinzufügen der Pill zu Gladys schon erreicht ist, wird nicht gemeldet: nur die folgenden Dauern.
- **Temperatur außerhalb des Bereichs**: Die Temperatur hat den Bereich der Konfiguration verlassen, zu kalt oder zu warm (Filter auf die Richtung). Er löst erst wieder aus, nachdem die Temperatur 0,5° in den Bereich zurückgekehrt ist.
- **Batterie schwach**: Die Batterie ist auf die Schwelle der Konfiguration gefallen; er löst wieder aus, nachdem eine Batterie 10 Punkte darüber gestiegen ist.

Eine Szenen-Aktion, **Gärung auslesen**: Diese Aktion gibt die letzte Dichte, die Stammwürze, den Alkohol, den Vergärungsgrad, die Temperatur, die Batterie und die Stunden stabiler Dichte einer Pill an die nächsten Aktionen der Szene weiter (zum Beispiel für eine Nachricht). Die Aktion schlägt fehl, wenn die Pill keine aktuelle Messung hat.

## Szenen-Beispiele

- „Dichte stabil (Gärende)“ seit 48 Stunden → eine Nachricht senden „Pale Ale: {{gravity}}, {{abv}} %, bereit zum Abfüllen“.
- „Temperatur außerhalb des Bereichs“, zu warm → den Lüfter des Gärraums einschalten und eine Nachricht senden.
- Jeden Morgen um 8:00 → **Gärung auslesen** → eine Nachricht mit der Dichte und den Stunden stabiler Dichte senden.

## Aktualisierung und API-Kontingent

Die Integration liest die RAPT-Cloud mit ihrem eigenen Timer: eine Anfrage pro Abfrage für alle Pills des Kontos, dazu ein Token alle 55 Minuten (das RAPT-Wiki bittet, Tokens bis zum Ablauf wiederzuverwenden) und, einmal pro neuer Pill, deren Telemetrie der letzten vier Tage. Bei 15 Minuten sind das etwa fünf Anfragen pro Stunde. KegLand veröffentlicht kein Kontingent, verfolgt aber die API-Anfragen und kann missbräuchliche Zugänge sperren: Die Integration sendet nie mehr als 60 Anfragen pro Stunde und wartet nach einem HTTP 429 so lange wie verlangt. Schneller lesen, als die Pill sendet, bringt nichts.

Die Pill kann ihre Messungen auch lokal per MQTT oder Webhook senden (Einstellungen der Pill in der RAPT-App). Diese Integration nutzt sie nicht; die MQTT-Integration von Gladys kann sie empfangen.

## Fehlerbehebung

- „E-Mail oder API-Secret abgelehnt“: Prüfe die E-Mail des Kontos und erstelle ein neues Secret (ein API-Secret lässt sich nicht erneut anzeigen).
- „zu viele Anfragen an die RAPT-Cloud“: Die Abfrage geht von selbst weiter; verlängere das Intervall, wenn ein anderes Tool dasselbe Konto liest.
- Keine Pill: Prüfe, dass die Pill in der RAPT-App mit demselben Konto registriert ist.
- Für Details setze `LOG_LEVEL=debug` in den Einstellungen der Integration: Die Protokolle zeigen nie das Secret oder das Token.

## Grenzen

- Die Werte kommen aus der Cloud: keine Messung ohne Internet, und nur so oft, wie die Pill sendet.
- Die Einheiten der API sind nicht dokumentiert: Die Integration liest die Dichte in Punkten (1012,4 für 1,0124), wie die Community-Clients, und akzeptiert SG oder Plato; die Temperatur in °C.
- Alkohol und Vergärungsgrad sind Schätzungen; die aus den Messungen gelernte Stammwürze kennt nicht, was vor dem Einsetzen der Pill in die Würze geschah.
- Die anderen RAPT-Geräte (BrewZilla, Fermentation Chamber, Temperature Controller…) werden nicht unterstützt.
