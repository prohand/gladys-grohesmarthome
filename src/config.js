// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys, from the `config_schema` of
// `gladys-assistant-integration.json`. The SDK fetches it (`gladys.getConfig()`)
// and notifies every change (`gladys.onConfigUpdated()`). This module only
// provides the defaults and normalizes the received object, so the rest of the
// code never deals with `undefined` or with numbers typed as strings.
// -----------------------------------------------------------------------------

/** Slowest and fastest refresh of the GROHE cloud, in seconds. */
export const MIN_POLL_SECONDS = 60;
export const MAX_POLL_SECONDS = 3600;

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (test/manifest.test.js checks it).
export const DEFAULT_CONFIG = {
  // The e-mail address and password of the GROHE ONDUS / GROHE Sense app.
  username: '',
  password: '',
  // Seconds between two reads of the GROHE cloud. One read covers every
  // appliance of the account, so it does not grow with the number of devices.
  poll_frequency: 300,
  // Turns the debug logs on from the Configuration screen.
  debug_logs: false,
};

/**
 * Merge the user config with the defaults and force the types.
 *
 * @param {Record<string, unknown>} [raw] config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw ?? {};
  const poll = Math.trunc(Number(source.poll_frequency ?? DEFAULT_CONFIG.poll_frequency));
  return {
    ...DEFAULT_CONFIG,
    ...source,
    username: String(source.username ?? '').trim(),
    // A password may start or end with a space: never trim it.
    password: String(source.password ?? ''),
    poll_frequency: Number.isFinite(poll)
      ? Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, poll))
      : DEFAULT_CONFIG.poll_frequency,
    debug_logs: source.debug_logs === true || source.debug_logs === 'true',
  };
}

/** Whether the configuration holds what the cloud login needs. */
export function hasCredentials(config) {
  return Boolean(config?.username && config?.password);
}

/**
 * `LOG_LEVEL` as the container was started with, read once: the debug switch
 * raises the level while it is on, and gives the operator's value back after.
 */
const BASELINE_LOG_LEVEL = process.env.LOG_LEVEL;

/**
 * Apply the log level the configuration asks for. The SDK logger reads
 * `LOG_LEVEL` on every line, so writing the variable is enough: no restart.
 *
 * @returns {string} the level in force afterwards
 */
export function applyLogLevel(config) {
  const wanted = config?.debug_logs ? 'debug' : BASELINE_LOG_LEVEL;
  if (wanted === undefined) {
    delete process.env.LOG_LEVEL;
  } else {
    process.env.LOG_LEVEL = wanted;
  }
  return process.env.LOG_LEVEL ?? 'info';
}
