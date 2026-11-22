// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The store indexer validates the manifest, but nothing there can know which
// handlers the code registers: these tests keep both sides in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { DEFAULT_CONFIG, MAX_POLL_SECONDS, MIN_POLL_SECONDS } from '../src/config.js';
import { ACTIONS } from '../src/integration.js';
import { LEVELS } from '../src/grohe/notifications.js';
import { WATER_TYPES, TAP_MAX_ML, TAP_MIN_ML } from '../src/grohe/service.js';
import { SCENE_ACTIONS, SCENE_TRIGGERS, VALVE_STATES, sceneActionHandlers } from '../src/scenes.js';
import { DEFAULT_NOTIFICATIONS, OVERVIEW_WIDGET } from '../src/widgets.js';
import { LANGUAGES } from '../src/i18n.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('../gladys-assistant-integration.json'));
const pkg = JSON.parse(await read('../package.json'));
const integrationSource = await read('../src/integration.js');

test('the version is the same everywhere, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.docker_image, `ghcr.io/prohand/gladys-grohesmarthome:${pkg.version}`);
});

test('the name and description fit what the store allows', () => {
  assert.ok(manifest.name.length >= 3 && manifest.name.length <= 30);
  for (const [language, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `description.${language}: ${text.length}`);
  }
});

test('GROHE Smarthome is a cloud integration', () => {
  assert.deepEqual(manifest.transports, ['cloud']);
});

test('the countries are ISO codes, unique, 20 at most', () => {
  const { countries } = manifest;
  assert.ok(Array.isArray(countries) && countries.length >= 1 && countries.length <= 20);
  assert.equal(new Set(countries).size, countries.length);
  for (const country of countries) assert.match(country, /^[A-Z]{2}$/);
  for (const country of ['FR', 'DE', 'ES', 'BE', 'CH']) assert.ok(countries.includes(country));
});

test('the search keywords follow the store rules', () => {
  const { keywords } = manifest;
  assert.ok(Array.isArray(keywords) && keywords.length >= 1 && keywords.length <= 10);
  const normalized = keywords.map((keyword) => keyword.trim().toLowerCase());
  assert.equal(new Set(normalized).size, keywords.length);
  for (const keyword of normalized) assert.ok(keyword.length >= 2 && keyword.length <= 30, keyword);
});

const CATEGORIES = [
  'climate',
  'lighting',
  'energy',
  'security',
  'multimedia',
  'appliances',
  'environment',
  'protocols',
  'network',
  'notifications',
  'assistants',
  'services',
  'transport',
  'vehicles',
  'servers',
  'leisure',
];

test('the categories stay inside the vocabulary the store indexes', () => {
  const { categories } = manifest;
  assert.ok(categories.length >= 1 && categories.length <= 3);
  assert.equal(new Set(categories).size, categories.length);
  for (const category of categories) assert.ok(CATEGORIES.includes(category), category);
});

test('the Gladys floor covers every field the manifest declares', () => {
  // categories: 4.86; widgets and scenes: 5.1; keywords and countries: 5.3.
  const [major, minor] = manifest.gladys_version.replace(/^>=/, '').split('.').map(Number);
  assert.ok(major > 5 || (major === 5 && minor >= 3), manifest.gladys_version);
});

const FIELD_TYPES = ['string', 'number', 'boolean', 'select', 'multi_select', 'secret', 'section'];

const allFields = () => [
  ...manifest.config_schema,
  ...(manifest.actions ?? []).flatMap((a) => a.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((w) => w.settings ?? []),
  ...(manifest.scene_triggers ?? []).flatMap((t) => t.fields ?? []),
  ...(manifest.scene_actions ?? []).flatMap((a) => a.fields ?? []),
];

test('every field uses a type the store accepts, placeholders and ranges included', () => {
  for (const field of allFields()) {
    assert.ok(FIELD_TYPES.includes(field.type), `${field.key}: ${field.type}`);
    assert.match(field.key, /^[a-z0-9_]+$/);
    if (field.placeholder !== undefined) {
      assert.equal(typeof field.placeholder, 'object', `${field.key}: placeholder object`);
      assert.ok(['string', 'number', 'secret'].includes(field.type));
    }
    if (field.min !== undefined || field.max !== undefined) {
      assert.equal(field.type, 'number', `${field.key}: min/max are number-only`);
    }
    if (field.source !== undefined) {
      assert.equal(field.source, 'devices');
      assert.equal(field.options, undefined, `${field.key}: source and options together`);
      assert.equal(field.default, undefined, `${field.key}: no default with a source`);
    }
    if (field.type === 'secret') assert.equal(field.default, undefined);
  }
});

test('config_schema defaults stay consistent with DEFAULT_CONFIG', () => {
  for (const field of manifest.config_schema) {
    if (field.type === 'section') {
      assert.ok(!(field.key in DEFAULT_CONFIG), field.key);
      continue;
    }
    assert.ok(field.key in DEFAULT_CONFIG, `config key "${field.key}" unknown to the code`);
    if (field.default !== undefined) assert.equal(DEFAULT_CONFIG[field.key], field.default);
  }
  const poll = manifest.config_schema.find((f) => f.key === 'poll_frequency');
  assert.equal(poll.min, MIN_POLL_SECONDS);
  assert.equal(poll.max, MAX_POLL_SECONDS);
  const password = manifest.config_schema.find((f) => f.key === 'password');
  assert.equal(password.type, 'secret');
});

test('every manifest action is registered', () => {
  assert.deepEqual(
    manifest.actions.map((a) => a.key),
    Object.values(ACTIONS),
  );
  assert.match(integrationSource, /onAction\(ACTIONS\.TEST_CONNECTION/);
});

test('every scene action has a handler, and the other way round', () => {
  const handlers = sceneActionHandlers(createFakeGladys(), { list: () => [] });
  assert.deepEqual(manifest.scene_actions.map((a) => a.key).sort(), Object.keys(handlers).sort());
  assert.deepEqual(Object.keys(handlers).sort(), Object.values(SCENE_ACTIONS).sort());
});

test('the scene triggers the code fires are the ones the manifest declares', () => {
  assert.deepEqual(
    manifest.scene_triggers.map((t) => t.key).sort(),
    Object.values(SCENE_TRIGGERS).sort(),
  );
  const options = (list, key, fieldKey) =>
    manifest[list]
      .find((entry) => entry.key === key)
      .fields.find((field) => field.key === fieldKey)
      .options.map((option) => option.value)
      .sort();
  assert.deepEqual(
    options('scene_triggers', SCENE_TRIGGERS.NOTIFICATION_RECEIVED, 'level'),
    Object.values(LEVELS).sort(),
  );
  assert.deepEqual(
    options('scene_triggers', SCENE_TRIGGERS.VALVE_CHANGED, 'state'),
    Object.values(VALVE_STATES).sort(),
  );
  assert.deepEqual(
    options('scene_actions', SCENE_ACTIONS.SET_VALVE, 'state'),
    Object.values(VALVE_STATES).sort(),
  );
  assert.deepEqual(
    options('scene_actions', SCENE_ACTIONS.DISPENSE_WATER, 'water_type'),
    Object.keys(WATER_TYPES).sort(),
  );
  const amount = manifest.scene_actions
    .find((a) => a.key === SCENE_ACTIONS.DISPENSE_WATER)
    .fields.find((f) => f.key === 'amount');
  assert.equal(amount.min, TAP_MIN_ML);
  assert.equal(amount.max, TAP_MAX_ML);
});

test('the widget is the one the code serves', () => {
  assert.deepEqual(
    manifest.widgets.map((w) => w.key),
    [OVERVIEW_WIDGET],
  );
  assert.match(integrationSource, /onWidgetGet\(OVERVIEW_WIDGET/);
  assert.match(integrationSource, /onWidgetAction\(OVERVIEW_WIDGET/);
  const setting = manifest.widgets[0].settings.find((s) => s.key === 'notifications');
  assert.equal(setting.default, DEFAULT_NOTIFICATIONS);
});

/** Every multi-language object of the manifest, with where it sits. */
function multiLanguageTexts(node, path = 'manifest') {
  if (Array.isArray(node)) {
    return node.flatMap((child, index) => multiLanguageTexts(child, `${path}[${index}]`));
  }
  if (node === null || typeof node !== 'object') return [];
  const keys = Object.keys(node);
  if (keys.includes('en') && keys.every((key) => /^[a-z]{2}$/.test(key))) {
    return [{ path, text: node }];
  }
  return keys.flatMap((key) => multiLanguageTexts(node[key], `${path}.${key}`));
}

test('every text of the manifest carries en, fr, de and es', () => {
  const texts = multiLanguageTexts(manifest);
  assert.ok(texts.length > 50, `only ${texts.length} texts found`);
  for (const { path, text } of texts) {
    assert.deepEqual(Object.keys(text).sort(), [...LANGUAGES].sort(), path);
    for (const [language, value] of Object.entries(text)) {
      assert.ok(typeof value === 'string' && value.trim(), `${path}.${language} is empty`);
    }
  }
});

test('the documentation exists in every language', async () => {
  for (const language of LANGUAGES) {
    const text = await read(`../docs/${language}.md`);
    assert.ok(text.length > 1000, `docs/${language}.md`);
  }
});

test('links are https', () => {
  for (const field of manifest.config_schema) {
    for (const link of field.links ?? []) assert.match(link.url, /^https:\/\//);
  }
  assert.match(manifest.cover_image, /^https:\/\//);
});
