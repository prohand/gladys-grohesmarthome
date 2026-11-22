// -----------------------------------------------------------------------------
// Dashboard widget (Gladys 5.1+): the water of the house, at a glance.
//
// `grohe_overview` shows whether the GROHE cloud answers, the leaks in
// progress, the valve of each Sense Guard, two live tiles (water pressure and
// today's use, or the room temperature and humidity of a Sense when there is
// no Sense Guard) and the last GROHE notifications. Its buttons close or open
// the water and refresh now.
//
// The content is declarative (the core renders it, no HTML): at most 8
// components, 1 status list, 6 tiles, 1 focal component and 4 buttons.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { APPLIANCE_TYPES } from './grohe/appliances.js';
import { LEVELS } from './grohe/notifications.js';
import { findAppliance, idsOf } from './devices/index.js';
import { localize, pick } from './i18n.js';

const logger = createLogger({ name: 'widgets' });

/** Key of the manifest widget. Never renamed: dashboards store it. */
export const OVERVIEW_WIDGET = 'grohe_overview';

/** Keys of the widget buttons. Never renamed: they are relayed back by key. */
export const WIDGET_ACTIONS = { SET_VALVE: 'set_valve', REFRESH: 'refresh' };

/** Notifications listed when the widget instance says nothing. */
export const DEFAULT_NOTIFICATIONS = 5;

/** The card list holds 8 rows at most. */
const MAX_NOTIFICATIONS = 8;

/** Valve rows of the status list, at most. */
const MAX_VALVES = 3;

const DOCS_URL = 'https://github.com/prohand/gladys-grohesmarthome/blob/main/docs/en.md';

const LEVEL_BADGES = {
  [LEVELS.INFO]: {
    text: { en: 'info', fr: 'info', de: 'Info', es: 'info' },
    color: WIDGET_COLORS.INFO,
  },
  [LEVELS.WARNING]: {
    text: { en: 'warning', fr: 'alerte', de: 'Warnung', es: 'aviso' },
    color: WIDGET_COLORS.WARNING,
  },
  [LEVELS.ALARM]: {
    text: { en: 'alarm', fr: 'alarme', de: 'Alarm', es: 'alarma' },
    color: WIDGET_COLORS.DANGER,
  },
};

/**
 * The content of the `grohe_overview` widget.
 *
 * @param {object} state
 * @param {object} state.gladys the SDK instance (for the external ids)
 * @param {import('./grohe/service.js').GroheService} state.service
 * @param {object} [state.settings] instance settings of the widget
 * @param {number} [state.now] clock
 */
export function buildOverviewWidget({ gladys, service, settings = {}, now = Date.now() }) {
  const components = [];
  const appliances = service.list();
  const guards = appliances.filter((a) => a.type === APPLIANCE_TYPES.SENSE_GUARD);
  const senses = appliances.filter((a) => a.type === APPLIANCE_TYPES.SENSE);

  const notice = setupNotice(service, appliances);
  if (notice) components.push({ type: 'text', variant: 'caption', text: notice });

  const leaks = appliances.filter((a) => a.leak);
  components.push({
    type: 'status',
    items: [
      cloudItem(service, now),
      {
        label: { en: 'Leaks', fr: 'Fuites', de: 'Lecks', es: 'Fugas' },
        icon: 'droplet',
        value:
          leaks.length === 0
            ? { en: 'none', fr: 'aucune', de: 'keine', es: 'ninguna' }
            : clip(leaks.map((a) => a.name).join(', '), 40),
        color: leaks.length === 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
      },
      ...guards.slice(0, MAX_VALVES).map(valveItem),
    ],
  });

  // Live tiles: bound to the features, they follow the published states.
  const guard = guards[0];
  const sense = senses[0];
  if (guard) {
    const ids = idsOf(gladys, guard.applianceId);
    components.push(
      {
        type: 'value',
        device_feature: ids.feature('pressure'),
        label: { en: 'Pressure', fr: 'Pression', de: 'Druck', es: 'Presión' },
        icon: 'activity',
      },
      {
        type: 'value',
        device_feature: ids.feature('daily-consumption'),
        label: { en: 'Used today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
        icon: 'droplet',
      },
    );
  } else if (sense) {
    const ids = idsOf(gladys, sense.applianceId);
    components.push(
      {
        type: 'value',
        device_feature: ids.feature('temperature'),
        label: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
        icon: 'thermometer',
      },
      {
        type: 'value',
        device_feature: ids.feature('humidity'),
        label: { en: 'Humidity', fr: 'Humidité', de: 'Feuchtigkeit', es: 'Humedad' },
        icon: 'cloud-drizzle',
      },
    );
  }

  const shown = notificationsShown(settings);
  const notifications = service.notifications.slice(0, shown);
  if (notifications.length > 0) {
    components.push({
      type: 'card-list',
      display: 'list',
      items: notifications.map((notification) => notificationItem(service, notification)),
    });
  }

  if (guard) {
    const open = guard.valveOpen !== false;
    components.push({
      type: 'button',
      label: open
        ? {
            en: 'Close the water',
            fr: "Couper l'eau",
            de: 'Wasser abstellen',
            es: 'Cortar el agua',
          }
        : { en: 'Open the water', fr: "Ouvrir l'eau", de: 'Wasser öffnen', es: 'Abrir el agua' },
      icon: open ? 'x-circle' : 'play-circle',
      style: open ? 'danger' : 'primary',
      action: {
        key: WIDGET_ACTIONS.SET_VALVE,
        params: { device: idsOf(gladys, guard.applianceId).device, open: !open },
      },
    });
  }
  components.push(
    {
      type: 'button',
      label: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: WIDGET_ACTIONS.REFRESH },
    },
    {
      type: 'button',
      label: { en: 'Documentation', fr: 'Documentation', de: 'Dokumentation', es: 'Documentación' },
      icon: 'book-open',
      style: 'secondary',
      link: { url: DOCS_URL },
    },
  );

  return { ttl_seconds: 120, components };
}

/**
 * A tapped button of the widget. `params` are the ones the content declared,
 * never user input.
 *
 * @param {object} context
 * @param {object} context.gladys the SDK instance
 * @param {import('./grohe/service.js').GroheService} context.service
 * @param {() => Promise<void>} context.refresh reads the cloud and publishes
 * @param {string} context.actionKey
 * @param {object} [context.params]
 * @returns {Promise<object>} the toast
 */
export async function runOverviewAction({ gladys, service, refresh, actionKey, params = {} }) {
  logger.info(`Widget action ${actionKey}`);
  if (actionKey === WIDGET_ACTIONS.SET_VALVE) {
    const appliance = findAppliance(gladys, service.list(), params.device);
    if (!appliance) throw new Error('Unknown GROHE device');
    const open = params.open === true;
    await service.setValve(appliance.applianceId, open);
    await gladys
      .publishState(idsOf(gladys, appliance.applianceId).feature('valve'), open ? 1 : 0)
      .catch(() => {});
    return open
      ? {
          en: 'Water opened.',
          fr: 'Eau ouverte.',
          de: 'Wasser geöffnet.',
          es: 'Agua abierta.',
        }
      : {
          en: 'Water shut off.',
          fr: 'Eau coupée.',
          de: 'Wasser abgestellt.',
          es: 'Agua cortada.',
        };
  }
  if (actionKey === WIDGET_ACTIONS.REFRESH) {
    await refresh();
    return { en: 'Refreshed.', fr: 'Actualisé.', de: 'Aktualisiert.', es: 'Actualizado.' };
  }
  // Throwing acks the action as failed: the message reaches the user.
  throw new Error(`Unknown widget action: ${actionKey}`);
}

/** What is missing before anything can show, or null. */
function setupNotice(service, appliances) {
  if (!service.configured) {
    return {
      en: 'Enter your GROHE e-mail and password in the configuration.',
      fr: 'Saisissez votre e-mail et votre mot de passe GROHE dans la configuration.',
      de: 'Gib deine GROHE-E-Mail und dein Passwort in der Konfiguration ein.',
      es: 'Introduzca su correo y su contraseña GROHE en la configuración.',
    };
  }
  if (service.lastSync?.ok && appliances.length === 0) {
    return {
      en: 'No GROHE Sense, Sense Guard or Blue found on this account.',
      fr: 'Aucun GROHE Sense, Sense Guard ou Blue trouvé sur ce compte.',
      de: 'Kein GROHE Sense, Sense Guard oder Blue in diesem Konto gefunden.',
      es: 'No se ha encontrado ningún GROHE Sense, Sense Guard o Blue en esta cuenta.',
    };
  }
  return null;
}

function cloudItem(service, now) {
  const label = { en: 'GROHE cloud', fr: 'Cloud GROHE', de: 'GROHE-Cloud', es: 'Nube GROHE' };
  const last = service.lastSync;
  if (!service.configured) {
    return {
      label,
      icon: 'cloud',
      value: {
        en: 'not set up',
        fr: 'non configuré',
        de: 'nicht eingerichtet',
        es: 'sin configurar',
      },
      color: WIDGET_COLORS.WARNING,
    };
  }
  if (!last) {
    return {
      label,
      icon: 'cloud',
      value: { en: 'connecting', fr: 'connexion', de: 'verbindet', es: 'conectando' },
      color: WIDGET_COLORS.NEUTRAL,
    };
  }
  if (!last.ok) {
    return {
      label,
      icon: 'cloud-off',
      value:
        last.error?.kind === 'auth'
          ? {
              en: 'login refused',
              fr: 'connexion refusée',
              de: 'Anmeldung abgelehnt',
              es: 'acceso rechazado',
            }
          : { en: 'unreachable', fr: 'injoignable', de: 'nicht erreichbar', es: 'inaccesible' },
      color: WIDGET_COLORS.DANGER,
    };
  }
  return {
    label,
    icon: 'cloud',
    value: localize((language) => describeAgo(now - last.at, language)),
    color: WIDGET_COLORS.SUCCESS,
  };
}

function valveItem(appliance) {
  const label = clip(appliance.name, 40);
  if (appliance.valveOpen === true) {
    return {
      label,
      icon: 'git-commit',
      value: { en: 'open', fr: 'ouverte', de: 'offen', es: 'abierta' },
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  if (appliance.valveOpen === false) {
    return {
      label,
      icon: 'git-commit',
      value: { en: 'closed', fr: 'fermée', de: 'geschlossen', es: 'cerrada' },
      color: WIDGET_COLORS.WARNING,
    };
  }
  return {
    label,
    icon: 'git-commit',
    value: { en: 'unknown', fr: 'inconnue', de: 'unbekannt', es: 'desconocida' },
    color: WIDGET_COLORS.NEUTRAL,
  };
}

function notificationItem(service, notification) {
  const appliance = notification.applianceId ? service.get(notification.applianceId) : null;
  const date = new Date(notification.timestamp ?? NaN);
  return {
    title: localize((language) => clip(pick(language, notification.message), 60)),
    ...(appliance ? { subtitle: clip(appliance.name, 60) } : {}),
    ...(Number.isNaN(date.getTime()) ? {} : { date: date.toISOString() }),
    badge: LEVEL_BADGES[notification.level],
  };
}

/** "2 min ago", in one language. */
export function describeAgo(milliseconds, language) {
  const minutes = Math.max(0, Math.round(milliseconds / 60000));
  if (minutes < 1) {
    return pick(language, {
      en: 'just now',
      fr: "à l'instant",
      de: 'gerade eben',
      es: 'ahora mismo',
    });
  }
  if (minutes < 60) {
    return pick(language, {
      en: `${minutes} min ago`,
      fr: `il y a ${minutes} min`,
      de: `vor ${minutes} Min.`,
      es: `hace ${minutes} min`,
    });
  }
  const hours = Math.round(minutes / 60);
  return pick(language, {
    en: `${hours} h ago`,
    fr: `il y a ${hours} h`,
    de: `vor ${hours} Std.`,
    es: `hace ${hours} h`,
  });
}

function notificationsShown(settings) {
  const raw = settings?.notifications;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_NOTIFICATIONS;
  const number = Math.trunc(Number(raw));
  return Number.isFinite(number)
    ? Math.max(0, Math.min(MAX_NOTIFICATIONS, number))
    : DEFAULT_NOTIFICATIONS;
}

function clip(text, length) {
  const value = String(text);
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}
