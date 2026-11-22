import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, NOTIFICATIONS, messageOf, parseNotification } from '../src/grohe/notifications.js';
import { LANGUAGES } from '../src/i18n.js';

test('a flooding alarm is an alarm and a leak', () => {
  const notification = parseNotification({
    notification_id: 'n1',
    appliance_id: 'sense-1',
    category: 30,
    type: 0,
    timestamp: '2026-11-20T10:00:00Z',
  });

  assert.equal(notification.id, 'n1');
  assert.equal(notification.level, LEVELS.ALARM);
  assert.equal(notification.leak, true);
  assert.equal(notification.code, '30:0');
  assert.equal(notification.message.fr, 'Inondation détectée');
});

test('a low battery is a warning, not a leak', () => {
  const notification = parseNotification({ id: 7, category: 20, type: 11, appliance_id: 's' });
  assert.equal(notification.level, LEVELS.WARNING);
  assert.equal(notification.leak, false);
  assert.equal(notification.id, '7');
});

test('advertising and web links are ignored', () => {
  assert.equal(parseNotification({ category: 0, type: 1 }), null);
  assert.equal(parseNotification({ category: 40, type: 1 }), null);
  assert.equal(parseNotification(null), null);
});

test('an unknown code keeps a generic text, a system error says its number', () => {
  assert.equal(messageOf(20, 999).en, 'GROHE notification 20:999');
  assert.equal(messageOf(30, 101).de, 'Systemfehler 101');
});

test('a notification without an id still gets a stable one', () => {
  const raw = { appliance_id: 'g', category: 30, type: 310, timestamp: 't1' };
  assert.equal(parseNotification(raw).id, parseNotification({ ...raw }).id);
});

test('every known notification is written in every language', () => {
  for (const [code, text] of Object.entries(NOTIFICATIONS)) {
    assert.deepEqual(Object.keys(text).sort(), [...LANGUAGES].sort(), code);
  }
});
