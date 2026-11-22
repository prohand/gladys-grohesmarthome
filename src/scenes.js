// -----------------------------------------------------------------------------
// Scene triggers and scene actions (Gladys 5.1+).
//
// Triggers (manifest `scene_triggers`), fired by index.js after each read of
// the GROHE cloud, once per transition:
//
//   notification_received  a new notification in the GROHE app (info, warning
//                          or alarm): frost, low battery, unusual use...
//   leak_detected          a new notification that means water where it should
//                          not be: flooding, water detected, pipe break,
//                          micro-leak. The one to wire to a siren.
//   valve_changed          a Sense Guard valve opened or closed by itself or
//                          from the GROHE app. Gladys' own orders never fire
//                          it (a scene bound to it would loop).
//
// Actions (manifest `scene_actions`), registered with `gladys.onSceneAction`:
//
//   set_valve        open or close a Sense Guard valve;
//   measure_now      ask a Sense Guard for a fresh measurement;
//   dispense_water   tap still, medium or sparkling water from a GROHE Blue.
//
// A trigger's `data` is flat, and only the keys declared in the manifest
// `fields` / `variables` reach the scene. The text of a notification is given
// in the four languages, so a scene can send it in the user's own.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { APPLIANCE_TYPES } from './grohe/appliances.js';
import { WATER_TYPES } from './grohe/service.js';
import { findAppliance, idsOf } from './devices/index.js';

const logger = createLogger({ name: 'scenes' });

/** Keys of the manifest `scene_triggers`. Never renamed: scenes store them. */
export const SCENE_TRIGGERS = {
  NOTIFICATION_RECEIVED: 'notification_received',
  LEAK_DETECTED: 'leak_detected',
  VALVE_CHANGED: 'valve_changed',
};

/** Keys of the manifest `scene_actions`. Same rule. */
export const SCENE_ACTIONS = {
  SET_VALVE: 'set_valve',
  MEASURE_NOW: 'measure_now',
  DISPENSE_WATER: 'dispense_water',
};

/** Values of the valve `state` fields. Never renamed. */
export const VALVE_STATES = { OPEN: 'open', CLOSED: 'closed' };

/**
 * The scene events of one read of the cloud.
 *
 * @param {object} gladys the SDK instance
 * @param {object} changes what `GroheService.sync()` returned
 * @param {Map<string, object>|object[]} appliances the appliances known
 * @returns {Array<{key: string, data: object}>}
 */
export function sceneEventsOf(gladys, { newNotifications = [], valveChanges = [] }, appliances) {
  const byId = new Map(
    (appliances instanceof Map ? [...appliances.values()] : appliances).map((appliance) => [
      appliance.applianceId,
      appliance,
    ]),
  );
  const events = [];
  for (const notification of newNotifications) {
    const appliance = byId.get(notification.applianceId);
    const data = {
      device: appliance ? idsOf(gladys, appliance.applianceId).device : '',
      device_name: appliance?.name ?? '',
      code: notification.code,
      message_en: notification.message.en,
      message_fr: notification.message.fr,
      message_de: notification.message.de,
      message_es: notification.message.es,
    };
    events.push({
      key: SCENE_TRIGGERS.NOTIFICATION_RECEIVED,
      data: { ...data, level: notification.level },
    });
    if (notification.leak) {
      events.push({ key: SCENE_TRIGGERS.LEAK_DETECTED, data });
    }
  }
  for (const { appliance, open } of valveChanges) {
    events.push({
      key: SCENE_TRIGGERS.VALVE_CHANGED,
      data: {
        device: idsOf(gladys, appliance.applianceId).device,
        device_name: appliance.name,
        state: open ? VALVE_STATES.OPEN : VALVE_STATES.CLOSED,
      },
    });
  }
  return events;
}

/**
 * Publish scene events. Never throws: a Gladys too old for scene triggers
 * answers 404, a burst 429, and neither may cost the states of the read.
 *
 * @returns {Promise<number>} how many were published
 */
export async function publishSceneEvents(gladys, events) {
  let published = 0;
  for (const { key, data } of events) {
    try {
      await gladys.publishSceneEvent(key, data);
      published += 1;
      logger.debug(`Scene event ${key}: ${data.device_name || data.device || ''}`);
    } catch (err) {
      logger.warn(`Could not publish the scene event ${key}: ${err.message}`);
    }
  }
  return published;
}

/**
 * The handlers of the scene actions, keyed by manifest key. Each one receives
 * the RESOLVED fields (a `"source": "devices"` field is the chosen device
 * external id) and returns the declared outputs.
 *
 * @param {object} gladys the SDK instance
 * @param {import('./grohe/service.js').GroheService} service
 */
export function sceneActionHandlers(gladys, service) {
  const applianceOf = (fields, types) => {
    const appliance = findAppliance(gladys, service.list(), fields?.device);
    if (!appliance) {
      throw new Error(`Unknown GROHE device ${fields?.device ?? ''}`.trim());
    }
    if (!types.includes(appliance.type)) {
      throw new Error(`${appliance.name} cannot do that`);
    }
    return appliance;
  };

  return {
    async [SCENE_ACTIONS.SET_VALVE](fields) {
      const appliance = applianceOf(fields, [APPLIANCE_TYPES.SENSE_GUARD]);
      const open = fields.state === VALVE_STATES.OPEN;
      logger.info(`Scene action: ${open ? 'open' : 'close'} the valve of ${appliance.name}`);
      await service.setValve(appliance.applianceId, open);
      await gladys
        .publishState(idsOf(gladys, appliance.applianceId).feature('valve'), open ? 1 : 0)
        .catch(() => {});
      return { valve_open: open };
    },

    async [SCENE_ACTIONS.MEASURE_NOW](fields) {
      const appliance = applianceOf(fields, [APPLIANCE_TYPES.SENSE_GUARD]);
      logger.info(`Scene action: measure now on ${appliance.name}`);
      await service.measureNow(appliance.applianceId);
      return { requested: true };
    },

    async [SCENE_ACTIONS.DISPENSE_WATER](fields) {
      const appliance = applianceOf(fields, [
        APPLIANCE_TYPES.BLUE_HOME,
        APPLIANCE_TYPES.BLUE_PROFESSIONAL,
      ]);
      const waterType = fields.water_type in WATER_TYPES ? fields.water_type : 'still';
      logger.info(`Scene action: tap ${waterType} water from ${appliance.name}`);
      const amount = await service.dispense(appliance.applianceId, waterType, fields.amount);
      return { amount_ml: amount };
    },
  };
}
