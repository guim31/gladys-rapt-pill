// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, the "Test the connection" report, the scene
// action failures. Four languages, the four of the Gladys interface; German
// says "du", Spanish "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './rapt/client.js';

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noCredentials: {
    en: 'Enter the e-mail of your RAPT account and an API secret in the configuration.',
    fr: "Saisissez l'e-mail de votre compte RAPT et un secret d'API dans la configuration.",
    de: 'Gib die E-Mail deines RAPT-Kontos und ein API-Secret in der Konfiguration ein.',
    es: 'Introduzca el correo de su cuenta RAPT y un secreto de API en la configuración.',
  },
  noPill: {
    en: 'Connected, but this RAPT account has no Pill.',
    fr: "Connecté, mais ce compte RAPT n'a aucune Pill.",
    de: 'Verbunden, aber dieses RAPT-Konto hat keine Pill.',
    es: 'Conectado, pero esta cuenta RAPT no tiene ninguna Pill.',
  },
};

// One short explanation per error kind (src/rapt/client.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.AUTH]: {
    en: 'e-mail or API secret refused: check them in the RAPT app',
    fr: "e-mail ou secret d'API refusé : vérifiez-les dans l'application RAPT",
    de: 'E-Mail oder API-Secret abgelehnt: Prüfe sie in der RAPT-App',
    es: 'correo o secreto de API rechazado: compruébelos en la aplicación RAPT',
  },
  [ERROR_KINDS.RATE_LIMIT]: {
    en: 'too many requests to the RAPT cloud, readings resume later',
    fr: 'trop de requêtes au cloud RAPT, la relève reprendra plus tard',
    de: 'zu viele Anfragen an die RAPT-Cloud, die Abfrage geht später weiter',
    es: 'demasiadas solicitudes a la nube RAPT, la lectura se reanudará',
  },
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the RAPT cloud does not answer',
    fr: 'le cloud RAPT ne répond pas',
    de: 'die RAPT-Cloud antwortet nicht',
    es: 'la nube RAPT no responde',
  },
  [ERROR_KINDS.SERVER]: {
    en: 'the RAPT cloud answers with an error',
    fr: 'le cloud RAPT répond par une erreur',
    de: 'die RAPT-Cloud antwortet mit einem Fehler',
    es: 'la nube RAPT responde con un error',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the RAPT cloud',
    fr: 'réponse inattendue du cloud RAPT',
    de: 'unerwartete Antwort der RAPT-Cloud',
    es: 'respuesta inesperada de la nube RAPT',
  },
};

// "Test the connection" report (≤ 200 characters once filled).
export const REPORT_TEXT = {
  en: {
    ok: (count, names) => `Connected: ${count} Pill(s)${names ? ` (${names})` : ''}.`,
    quota: (used) => `API requests this hour: ${used}.`,
    failed: (reason) => `Connection failed: ${reason}.`,
  },
  fr: {
    ok: (count, names) => `Connecté : ${count} Pill(s)${names ? ` (${names})` : ''}.`,
    quota: (used) => `Requêtes d'API cette heure : ${used}.`,
    failed: (reason) => `Échec de la connexion : ${reason}.`,
  },
  de: {
    ok: (count, names) => `Verbunden: ${count} Pill(s)${names ? ` (${names})` : ''}.`,
    quota: (used) => `API-Anfragen in dieser Stunde: ${used}.`,
    failed: (reason) => `Verbindung fehlgeschlagen: ${reason}.`,
  },
  es: {
    ok: (count, names) => `Conectado: ${count} Pill(s)${names ? ` (${names})` : ''}.`,
    quota: (used) => `Solicitudes de API en esta hora: ${used}.`,
    failed: (reason) => `Fallo de la conexión: ${reason}.`,
  },
};

// Failures of the scene action (shown in red by Gladys).
export const ACTION_TEXT = {
  noCredentials: CONNECTION_TEXT.noCredentials,
  unknownPill: {
    en: 'This Pill is not in the RAPT account (any more): choose another one.',
    fr: "Cette Pill n'est pas (plus) dans le compte RAPT : choisissez-en une autre.",
    de: 'Diese Pill ist nicht (mehr) im RAPT-Konto: Wähle eine andere.',
    es: 'Esta Pill ya no está en la cuenta RAPT: elija otra.',
  },
  noReading: {
    en: 'No recent reading of this Pill in the RAPT cloud.',
    fr: 'Aucun relevé récent de cette Pill dans le cloud RAPT.',
    de: 'Keine aktuelle Messung dieser Pill in der RAPT-Cloud.',
    es: 'Ninguna lectura reciente de esta Pill en la nube RAPT.',
  },
};

/** An error whose message Gladys shows in red, in the user's language. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** The text of a multi-language object in a language, English as fallback. */
export const pick = (text, language) => text?.[language] ?? text?.en ?? '';

/** Every language of a multi-language table, rendered by `render(language)`. */
export const allLanguages = (render) =>
  Object.fromEntries(Object.keys(INIT_FAILED).map((language) => [language, render(language)]));
