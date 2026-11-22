// -----------------------------------------------------------------------------
// GROHE notifications: the alerts the GROHE app shows (water detected, pipe
// break, frost, low battery...), turned into something Gladys can use.
//
// A notification is identified by a `category` (10 info, 20 warning, 30 alarm;
// 0 advertising and 40 web links are ignored) and a `type` inside it. The
// codes below are the ones the community integrations documented; an unknown
// code is kept, with a generic text, rather than dropped.
// -----------------------------------------------------------------------------

/** The levels a scene can filter on. Never renamed: scenes store them. */
export const LEVELS = { INFO: 'info', WARNING: 'warning', ALARM: 'alarm' };

const CATEGORY_LEVELS = { 10: LEVELS.INFO, 20: LEVELS.WARNING, 30: LEVELS.ALARM };

const firmware = {
  en: 'Firmware update available',
  fr: 'Mise à jour du micrologiciel disponible',
  de: 'Firmware-Update verfügbar',
  es: 'Actualización de firmware disponible',
};
const frost = {
  en: 'Frost warning',
  fr: 'Alerte gel',
  de: 'Frostwarnung',
  es: 'Aviso de helada',
};
const wifi = {
  en: 'Wi-Fi connection lost',
  fr: 'Connexion Wi-Fi perdue',
  de: 'WLAN-Verbindung verloren',
  es: 'Conexión Wi-Fi perdida',
};
const waterDetected = {
  en: 'Water detected',
  fr: "Présence d'eau détectée",
  de: 'Wasser erkannt',
  es: 'Agua detectada',
};

/** Known notifications, keyed `category:type`. */
export const NOTIFICATIONS = {
  '10:60': firmware,
  '10:460': firmware,
  '20:11': {
    en: 'Battery low',
    fr: 'Pile faible',
    de: 'Batterie schwach',
    es: 'Batería baja',
  },
  '20:12': {
    en: 'Battery empty',
    fr: 'Pile vide',
    de: 'Batterie leer',
    es: 'Batería agotada',
  },
  '20:20': {
    en: 'Temperature below the threshold',
    fr: 'Température sous le seuil',
    de: 'Temperatur unter dem Grenzwert',
    es: 'Temperatura por debajo del umbral',
  },
  '20:21': {
    en: 'Temperature above the threshold',
    fr: 'Température au-dessus du seuil',
    de: 'Temperatur über dem Grenzwert',
    es: 'Temperatura por encima del umbral',
  },
  '20:30': {
    en: 'Humidity below the threshold',
    fr: 'Humidité sous le seuil',
    de: 'Luftfeuchtigkeit unter dem Grenzwert',
    es: 'Humedad por debajo del umbral',
  },
  '20:31': {
    en: 'Humidity above the threshold',
    fr: 'Humidité au-dessus du seuil',
    de: 'Luftfeuchtigkeit über dem Grenzwert',
    es: 'Humedad por encima del umbral',
  },
  '20:40': frost,
  '20:340': frost,
  '20:80': wifi,
  '20:380': wifi,
  '20:320': {
    en: 'Unusual water use: the water was shut off',
    fr: "Consommation d'eau inhabituelle : l'eau a été coupée",
    de: 'Ungewöhnlicher Wasserverbrauch: Das Wasser wurde abgestellt',
    es: 'Consumo de agua inusual: se ha cortado el agua',
  },
  '20:321': {
    en: 'Unusual water use: the water is still on',
    fr: "Consommation d'eau inhabituelle : l'eau est toujours ouverte",
    de: 'Ungewöhnlicher Wasserverbrauch: Das Wasser läuft noch',
    es: 'Consumo de agua inusual: el agua sigue abierta',
  },
  '20:330': {
    en: 'Micro-leak detected',
    fr: 'Micro-fuite détectée',
    de: 'Mikroleck erkannt',
    es: 'Microfuga detectada',
  },
  '30:0': {
    en: 'Flooding detected',
    fr: 'Inondation détectée',
    de: 'Überschwemmung erkannt',
    es: 'Inundación detectada',
  },
  '30:310': {
    en: 'Pipe break',
    fr: 'Rupture de canalisation',
    de: 'Rohrbruch',
    es: 'Rotura de tubería',
  },
  '30:400': {
    en: 'Maximum water use reached',
    fr: "Consommation d'eau maximale atteinte",
    de: 'Maximaler Wasserverbrauch erreicht',
    es: 'Consumo máximo de agua alcanzado',
  },
  '30:430': waterDetected,
  '30:431': {
    en: 'Water detected: the water was shut off',
    fr: "Présence d'eau détectée : l'eau a été coupée",
    de: 'Wasser erkannt: Das Wasser wurde abgestellt',
    es: 'Agua detectada: se ha cortado el agua',
  },
};

/** The codes that mean water where it should not be. */
export const LEAK_CODES = new Set(['30:0', '30:310', '30:430', '30:431', '20:330']);

/**
 * One notification of the cloud, in the shape the integration uses, or null
 * for the categories it ignores (advertising, web links).
 *
 * @param {object} raw a notification of GET /profile/notifications
 */
export function parseNotification(raw) {
  const category = Number(raw?.category);
  const type = Number(raw?.type);
  const level = CATEGORY_LEVELS[category];
  if (!level || !Number.isFinite(type)) return null;
  const code = `${category}:${type}`;
  const applianceId =
    raw.appliance_id === undefined || raw.appliance_id === null ? null : String(raw.appliance_id);
  const timestamp = raw.timestamp ?? null;
  return {
    id: String(raw.notification_id ?? raw.id ?? `${applianceId}:${code}:${timestamp}`),
    applianceId,
    code,
    level,
    leak: LEAK_CODES.has(code),
    read: raw.is_read === true,
    timestamp,
    message: messageOf(category, type),
  };
}

/** The text of a notification, in every language. */
export function messageOf(category, type) {
  const known = NOTIFICATIONS[`${category}:${type}`];
  if (known) return known;
  if (category === 30 && type >= 90 && type <= 110) {
    return {
      en: `System error ${type}`,
      fr: `Erreur système ${type}`,
      de: `Systemfehler ${type}`,
      es: `Error del sistema ${type}`,
    };
  }
  return {
    en: `GROHE notification ${category}:${type}`,
    fr: `Notification GROHE ${category}:${type}`,
    de: `GROHE-Benachrichtigung ${category}:${type}`,
    es: `Notificación GROHE ${category}:${type}`,
  };
}
