// -----------------------------------------------------------------------------
// The GROHE account, as the integration sees it between two reads.
//
// One `sync()` reads the whole account: the dashboard (every appliance and its
// latest measurement), the valve state of each Sense Guard, and the
// notifications. It returns what CHANGED since the previous read — new
// notifications and valves that moved — so index.js can fire the scene
// triggers, once per transition.
//
// The first read after a start only takes the baseline: the notifications
// already in the GROHE app are not replayed as new ones at every restart.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { GroheClient, GroheError } from './client.js';
import { APPLIANCE_TYPES, SUPPORTED_TYPES, flattenDashboard, readingsOf } from './appliances.js';
import { parseNotification } from './notifications.js';

const logger = createLogger({ name: 'service' });

/** How many notifications are kept for the widget. */
const KEPT_NOTIFICATIONS = 50;

/** Notification ids remembered, at most (they only grow). */
const MAX_SEEN = 1000;

/** The water a GROHE Blue taps, and the code its command expects. */
export const WATER_TYPES = { still: 1, medium: 2, carbonated: 3 };

/** Bounds of one GROHE Blue tap, in millilitres (the tap counts in steps of 50). */
export const TAP_MIN_ML = 50;
export const TAP_MAX_ML = 2000;
export const TAP_STEP_ML = 50;

export class GroheService {
  /**
   * @param {object} [options]
   * @param {(credentials: {username: string, password: string}) => GroheClient} [options.createClient]
   * @param {() => number} [options.now]
   */
  constructor({
    createClient = (credentials) => new GroheClient(credentials),
    now = Date.now,
  } = {}) {
    this.createClient = createClient;
    this.now = now;
    this.client = null;
    this.credentials = '';
    /** @type {Map<string, object>} applianceId -> appliance */
    this.appliances = new Map();
    this.notifications = [];
    this.seen = new Set();
    this.baselined = false;
    this.lastSync = null;
  }

  /** Apply a configuration: a new client when the credentials changed. */
  configure(config) {
    const key = `${config.username}\u0000${config.password}`;
    if (key === this.credentials) return false;
    this.credentials = key;
    this.client =
      config.username && config.password
        ? this.createClient({ username: config.username, password: config.password })
        : null;
    // Another account: what was known belongs to the previous one.
    this.appliances = new Map();
    this.notifications = [];
    this.seen = new Set();
    this.baselined = false;
    this.lastSync = null;
    return true;
  }

  get configured() {
    return this.client !== null;
  }

  /** The appliances known, in the order of the dashboard. */
  list() {
    return [...this.appliances.values()];
  }

  get(applianceId) {
    return this.appliances.get(String(applianceId)) ?? null;
  }

  /**
   * Read the whole account.
   *
   * @returns {Promise<{appliances: object[], newNotifications: object[], valveChanges: object[], applianceSetChanged: boolean}>}
   */
  async sync() {
    if (!this.client) {
      throw new GroheError('Missing GROHE e-mail or password', { kind: 'auth' });
    }
    try {
      const dashboard = await this.client.getDashboard();
      const previous = this.appliances;
      const next = new Map();
      const skipped = new Set();
      for (const appliance of flattenDashboard(dashboard)) {
        if (!SUPPORTED_TYPES.includes(appliance.type)) {
          skipped.add(appliance.type);
          continue;
        }
        const before = previous.get(appliance.applianceId);
        next.set(appliance.applianceId, {
          ...appliance,
          readings: readingsOf(appliance),
          valveOpen: before?.valveOpen ?? null,
          leak: before?.leak ?? false,
        });
      }
      if (skipped.size > 0) {
        logger.debug(`Appliance types not handled (yet): ${[...skipped].join(', ')}`);
      }

      const valveChanges = await this.readValves(next, previous);
      const newNotifications = await this.readNotifications(next);

      const applianceSetChanged =
        previous.size !== next.size || [...next.keys()].some((id) => !previous.has(id));
      this.appliances = next;
      this.lastSync = { at: this.now(), ok: true, error: null };
      logger.debug(
        `GROHE read: ${next.size} appliance(s), ${newNotifications.length} new notification(s), ` +
          `${valveChanges.length} valve change(s)`,
      );
      return { appliances: this.list(), newNotifications, valveChanges, applianceSetChanged };
    } catch (err) {
      this.lastSync = { at: this.now(), ok: false, error: err };
      throw err;
    }
  }

  /** The valve of every Sense Guard; the changes since the previous read. */
  async readValves(next, previous) {
    const changes = [];
    for (const appliance of next.values()) {
      if (appliance.type !== APPLIANCE_TYPES.SENSE_GUARD) continue;
      try {
        const body = await this.client.getCommand(appliance);
        const open = body?.command?.valve_open;
        if (typeof open === 'boolean') appliance.valveOpen = open;
      } catch (err) {
        // The last known state stays: one failed read is no reason to show a
        // valve as unknown.
        logger.debug(`Valve of ${appliance.name} not read: ${err.message}`);
      }
      const before = previous.get(appliance.applianceId)?.valveOpen;
      if (typeof before === 'boolean' && before !== appliance.valveOpen) {
        changes.push({ appliance, open: appliance.valveOpen });
      }
    }
    return changes;
  }

  /** The notifications; the new ones since the previous read. */
  async readNotifications(next) {
    let parsed;
    try {
      parsed = (await this.client.getNotifications(KEPT_NOTIFICATIONS))
        .map(parseNotification)
        .filter(Boolean);
    } catch (err) {
      logger.debug(`Notifications not read: ${err.message}`);
      return [];
    }
    const fresh = parsed.filter((notification) => !this.seen.has(notification.id));
    for (const notification of fresh) this.seen.add(notification.id);
    while (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value);

    this.notifications = parsed.slice(0, KEPT_NOTIFICATIONS);
    for (const appliance of next.values()) {
      appliance.leak = parsed.some(
        (n) => n.leak && !n.read && n.applianceId === appliance.applianceId,
      );
    }
    const firstRead = !this.baselined;
    this.baselined = true;
    // Oldest first, so scenes see them in the order they happened.
    return firstRead ? [] : fresh.reverse();
  }

  /** Open (true) or close (false) the valve of a Sense Guard. */
  async setValve(applianceId, open) {
    const appliance = this.require(applianceId, [APPLIANCE_TYPES.SENSE_GUARD]);
    await this.client.sendCommand(appliance, { valve_open: Boolean(open) });
    // Known at once: the next read must not report Gladys' own order as a
    // change, or a scene bound to the trigger would loop through it.
    appliance.valveOpen = Boolean(open);
    return appliance;
  }

  /** Ask a Sense Guard for a fresh measurement. */
  async measureNow(applianceId) {
    const appliance = this.require(applianceId, [APPLIANCE_TYPES.SENSE_GUARD]);
    await this.client.sendCommand(appliance, { measure_now: true });
    return appliance;
  }

  /**
   * Tap water from a GROHE Blue.
   *
   * @param {string} applianceId
   * @param {string} waterType a key of WATER_TYPES
   * @param {number} amount millilitres, rounded to the step of the tap
   * @returns {Promise<number>} the amount asked for, in millilitres
   */
  async dispense(applianceId, waterType, amount) {
    const appliance = this.require(applianceId, [
      APPLIANCE_TYPES.BLUE_HOME,
      APPLIANCE_TYPES.BLUE_PROFESSIONAL,
    ]);
    const tapType = WATER_TYPES[waterType];
    if (!tapType) throw new Error(`Unknown water type "${waterType}"`);
    const millilitres = clampAmount(amount);
    await this.client.sendCommand(appliance, { tap_type: tapType, tap_amount: millilitres });
    return millilitres;
  }

  require(applianceId, types) {
    const appliance = this.get(applianceId);
    if (!appliance) throw new Error(`Unknown GROHE appliance ${applianceId}`);
    if (!types.includes(appliance.type)) {
      throw new Error(`${appliance.name} cannot do that (type ${appliance.type})`);
    }
    if (!this.client) throw new GroheError('Missing GROHE e-mail or password', { kind: 'auth' });
    return appliance;
  }
}

/** An amount of water, in the bounds and steps of the GROHE Blue tap. */
export function clampAmount(amount) {
  const number = Number(amount);
  const value = Number.isFinite(number) ? number : 250;
  const stepped = Math.round(value / TAP_STEP_ML) * TAP_STEP_ML;
  return Math.min(TAP_MAX_ML, Math.max(TAP_MIN_ML, stepped));
}
