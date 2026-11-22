import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { GroheService } from '../src/grohe/service.js';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import {
  WIDGET_ACTIONS,
  buildOverviewWidget,
  describeAgo,
  runOverviewAction,
} from '../src/widgets.js';
import { createTestService } from './helpers/service.js';

async function syncedWith(fakeOptions) {
  const context = createTestService(fakeOptions);
  await context.service.sync();
  context.fake.state.notifications = [];
  return context;
}

const notifications = [
  {
    notification_id: 'a',
    appliance_id: 'sense-1',
    category: 30,
    type: 0,
    timestamp: '2026-11-20T10:00:00Z',
  },
  { notification_id: 'b', appliance_id: 'guard-1', category: 20, type: 340 },
  { notification_id: 'c', category: 10, type: 60, timestamp: 'not a date' },
];

test('the content is rendered exactly as sent, in every state', async () => {
  const gladys = createFakeGladys();
  const unconfigured = new GroheService();
  unconfigured.configure(normalizeConfig({}));
  const { service } = await syncedWith({ notifications });
  const failing = await syncedWith();
  failing.fake.state.failDashboard = 500;
  await failing.service.sync().catch(() => {});
  const empty = await syncedWith({ dashboard: { locations: [] } });

  for (const candidate of [unconfigured, service, failing.service, empty.service]) {
    const content = buildOverviewWidget({ gladys, service: candidate });
    assert.deepEqual(validateWidgetContent(content), []);
  }
});

test('a leak shows in red, the notifications are listed', async () => {
  const { service } = await syncedWith({ notifications });
  const content = buildOverviewWidget({ gladys: createFakeGladys(), service, settings: {} });

  const status = content.components.find((c) => c.type === 'status');
  const leaks = status.items.find((item) => item.label.en === 'Leaks');
  assert.equal(leaks.color, 'danger');
  assert.equal(leaks.value, 'Washing machine');
  const list = content.components.find((c) => c.type === 'card-list');
  assert.equal(list.items.length, 3);
  assert.equal(list.items[0].badge.color, 'danger');
});

test('the notification count follows the widget setting', async () => {
  const { service } = await syncedWith({ notifications });
  const gladys = createFakeGladys();
  const list = (settings) =>
    buildOverviewWidget({ gladys, service, settings }).components.find(
      (c) => c.type === 'card-list',
    );

  assert.equal(list({ notifications: 1 }).items.length, 1);
  assert.equal(list({ notifications: 0 }), undefined);
  assert.equal(list({ notifications: 'x' }).items.length, 3);
});

test('the live tiles reference features the integration publishes', async () => {
  const gladys = createFakeGladys();
  for (const dashboardFilter of [null, 'sense-only']) {
    const context = await syncedWith();
    if (dashboardFilter) {
      context.service.appliances.delete('guard-1');
    }
    const published = new Set(
      buildDiscoveredDevices(gladys, context.service.list()).flatMap((d) =>
        d.features.map((f) => f.external_id),
      ),
    );
    const tiles = buildOverviewWidget({ gladys, service: context.service }).components.filter(
      (c) => c.device_feature,
    );
    assert.equal(tiles.length, 2);
    for (const tile of tiles) assert.ok(published.has(tile.device_feature), tile.device_feature);
  }
});

test('every button action is handled and answers a short toast', async () => {
  const { fake, service } = await syncedWith();
  const gladys = createFakeGladys();
  let refreshed = 0;
  const refresh = async () => {
    refreshed += 1;
  };
  const buttons = buildOverviewWidget({ gladys, service }).components.filter(
    (c) => c.type === 'button' && c.action,
  );

  assert.deepEqual(
    buttons.map((b) => b.action.key),
    [WIDGET_ACTIONS.SET_VALVE, WIDGET_ACTIONS.REFRESH],
  );
  for (const { action } of buttons) {
    const toast = await runOverviewAction({
      gladys,
      service,
      refresh,
      actionKey: action.key,
      params: action.params,
    });
    assert.ok(toast.en.length <= 200);
    assert.ok(toast.fr && toast.de && toast.es);
  }
  // The valve was open: the button closed it.
  assert.equal(fake.state.valves['guard-1'], false);
  assert.equal(refreshed, 1);
  // ... and now offers to open it again.
  const next = buildOverviewWidget({ gladys, service }).components.find(
    (c) => c.action?.key === WIDGET_ACTIONS.SET_VALVE,
  );
  assert.equal(next.action.params.open, true);
});

test('an unknown widget action fails', async () => {
  const { service } = await syncedWith();
  await assert.rejects(
    runOverviewAction({
      gladys: createFakeGladys(),
      service,
      refresh: async () => {},
      actionKey: 'x',
    }),
    /Unknown widget action/,
  );
});

test('describeAgo speaks every language', () => {
  assert.equal(describeAgo(10_000, 'en'), 'just now');
  assert.equal(describeAgo(5 * 60_000, 'fr'), 'il y a 5 min');
  assert.equal(describeAgo(3 * 3_600_000, 'de'), 'vor 3 Std.');
  assert.equal(describeAgo(2 * 60_000, 'es'), 'hace 2 min');
});
