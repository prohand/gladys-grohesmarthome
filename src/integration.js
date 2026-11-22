// -----------------------------------------------------------------------------
// The wiring between the SDK and the GROHE account.
//
// Kept out of index.js so the tests can run it against the SDK's fake Gladys
// (`createFakeGladys`) with a fake GROHE cloud: index.js only creates the real
// instances and connects.
//
// The rhythm: one read of the whole GROHE account every `poll_frequency`
// seconds (a timer, not Gladys' per-device poll: one read covers every
// appliance and the notifications, and the scene triggers must fire even for a
// device nobody added). After each read:
//   1. new appliances are published to the Discover tab;
//   2. the values that changed are published, for the devices the user added;
//   3. the transport badges follow (cloud, or unreachable when GROHE says the
//      appliance is offline);
//   4. the scene triggers fire, once per transition;
//   5. the connection status and the widget follow.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { applyLogLevel, normalizeConfig } from './config.js';
import { describeError, describeSuccess } from './connection.js';
import { GroheService } from './grohe/service.js';
import { buildDiscoveredDevices, idsOf, setValue, statesOf } from './devices/index.js';
import { publishSceneEvents, sceneActionHandlers, sceneEventsOf } from './scenes.js';
import { OVERVIEW_WIDGET, buildOverviewWidget, runOverviewAction } from './widgets.js';

const logger = createLogger({ name: 'integration' });

/** Manifest action keys. Never renamed. */
export const ACTIONS = { TEST_CONNECTION: 'test_connection' };

/** An unchanged value is sent again this often, so it stays recently dated. */
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

/**
 * Register every handler on `gladys`. Call before `gladys.connect()`.
 *
 * @param {object} gladys a GladysIntegration (or the fake of the SDK)
 * @param {object} [options]
 * @param {GroheService} [options.service]
 * @param {typeof setTimeout} [options.setTimer]
 * @param {typeof clearTimeout} [options.clearTimer]
 */
export function createIntegration(
  gladys,
  { service = new GroheService(), setTimer = setTimeout, clearTimer = clearTimeout } = {},
) {
  let config = normalizeConfig();
  let timer = null;
  let running = null;
  let publishedDevices = '';
  let publishedTransports = '';
  let lastStatus = '';

  // --- The read of the account ---------------------------------------------

  /** Read the cloud and publish; one read at a time. Never throws. */
  function refresh() {
    if (!running) {
      running = (async () => {
        try {
          return await syncOnce();
        } finally {
          running = null;
        }
      })();
    }
    return running;
  }

  async function syncOnce() {
    let changes;
    try {
      changes = await service.sync();
    } catch (err) {
      logger.warn(`GROHE read failed: ${err.message}`);
      await setStatus(false, describeError(err));
      gladys.requestWidgetRefresh(OVERVIEW_WIDGET);
      return { ok: false, error: err };
    }
    try {
      await publishDevices();
      await publishStates();
      await publishTransports();
      await publishSceneEvents(gladys, sceneEventsOf(gladys, changes, service.list()));
      await setStatus(true);
    } catch (err) {
      logger.error(`Publishing to Gladys failed: ${err.message}`);
    }
    gladys.requestWidgetRefresh(OVERVIEW_WIDGET);
    return { ok: true, changes };
  }

  async function publishDevices({ force = false } = {}) {
    const devices = buildDiscoveredDevices(gladys, service.list());
    const signature = JSON.stringify(devices);
    if (!force && signature === publishedDevices) return;
    await gladys.publishDiscoveredDevices(devices);
    publishedDevices = signature;
    logger.info(`${devices.length} GROHE appliance(s) offered in the Discover tab`);
  }

  /** The values of the devices the user added (Gladys ignores the others). */
  async function publishStates() {
    const created = await gladys.getDevices();
    const known = new Set(
      (created ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const states = service
      .list()
      .flatMap((appliance) => statesOf(gladys, appliance))
      .filter((state) => known.has(state.device_feature_external_id));
    if (states.length > 0) {
      await gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }
  }

  async function publishTransports() {
    const entries = service.list().map((appliance) => ({
      external_id: idsOf(gladys, appliance.applianceId).device,
      transport:
        appliance.readings.online === false
          ? DEVICE_TRANSPORTS.UNREACHABLE
          : DEVICE_TRANSPORTS.CLOUD,
    }));
    const signature = JSON.stringify(entries);
    if (entries.length === 0 || signature === publishedTransports) return;
    await gladys.publishTransports(entries);
    publishedTransports = signature;
  }

  async function setStatus(connected, message) {
    const signature = JSON.stringify([connected, message ?? null]);
    if (signature === lastStatus) return;
    lastStatus = signature;
    await gladys.setConnectionStatus(connected, message).catch((err) => {
      lastStatus = '';
      logger.debug(`Connection status not sent: ${err.message}`);
    });
  }

  // --- The timer -------------------------------------------------------------

  function schedule() {
    stop();
    timer = setTimer(async () => {
      timer = null;
      await refresh();
      schedule();
    }, config.poll_frequency * 1000);
    timer?.unref?.();
  }

  function stop() {
    if (timer) clearTimer(timer);
    timer = null;
  }

  function applyConfig(raw) {
    config = normalizeConfig(raw);
    applyLogLevel(config);
    const changed = service.configure(config);
    if (changed) {
      publishedDevices = '';
      publishedTransports = '';
    }
    return changed;
  }

  // --- Handlers ----------------------------------------------------------------

  gladys.onScanRequest(async () => {
    await refresh();
    await publishDevices({ force: true });
  });

  gladys.onSetValue(async (device, feature, value) => {
    logger.info(`Command ${feature.external_id} = ${value}`);
    await setValue(gladys, service, device, feature, value);
  });

  // A device just added: send its values now, not at the next change.
  gladys.onDeviceCreated(async (device) => {
    gladys.forgetPublishedStates(device.external_id);
    await publishStates().catch((err) => logger.debug(`States not sent: ${err.message}`));
  });

  gladys.onAction(ACTIONS.TEST_CONNECTION, async () => {
    if (!service.configured) return describeError({ kind: 'auth', message: 'missing' });
    const result = await refresh();
    return result.ok ? describeSuccess(service.list()) : describeError(result.error);
  });

  for (const [key, handler] of Object.entries(sceneActionHandlers(gladys, service))) {
    gladys.onSceneAction(key, (fields) => handler(fields));
  }

  gladys.onWidgetGet(OVERVIEW_WIDGET, ({ settings } = {}) =>
    buildOverviewWidget({ gladys, service, settings }),
  );
  gladys.onWidgetAction(OVERVIEW_WIDGET, (actionKey, params) =>
    runOverviewAction({ gladys, service, refresh, actionKey, params }),
  );

  gladys.onConfigUpdated(async (raw) => {
    logger.info('New configuration received');
    applyConfig(raw);
    lastStatus = '';
    await refresh();
    schedule();
  });

  gladys.on('connected', async () => {
    try {
      applyConfig(await gladys.getConfig());
      lastStatus = '';
      // The nudges and publications sent while disconnected were dropped.
      publishedDevices = '';
      publishedTransports = '';
      await refresh();
    } catch (err) {
      logger.error(`Initialization failed: ${err.message}`);
    }
    schedule();
  });

  gladys.on('disconnected', () => stop());

  return {
    refresh,
    stop,
    get config() {
      return config;
    },
  };
}
