import test from 'node:test';
import assert from 'node:assert/strict';
import {isNightAt, nightWindowFromEnv, parseClockMinutes} from '../src/night-schedule.js';

test('night window defaults to 20:00–07:00', () => {
  const window = nightWindowFromEnv({});
  assert.deepEqual(window, {startMinutes: 20 * 60, endMinutes: 7 * 60});
  const at = (hours: number, minutes = 0) => new Date(2026, 11, 25, hours, minutes);
  assert.equal(isNightAt(at(19, 59), window!), false);
  assert.equal(isNightAt(at(20, 0), window!), true);
  assert.equal(isNightAt(at(23, 59), window!), true);
  assert.equal(isNightAt(at(0, 0), window!), true);
  assert.equal(isNightAt(at(6, 59), window!), true);
  assert.equal(isNightAt(at(7, 0), window!), false);
  assert.equal(isNightAt(at(12, 0), window!), false);
});

test('night window can be moved or disabled from the environment', () => {
  assert.deepEqual(nightWindowFromEnv({AGENT_COMPANION_NIGHT_START: '21:30', AGENT_COMPANION_NIGHT_END: '06:15'}),
    {startMinutes: 21 * 60 + 30, endMinutes: 6 * 60 + 15});
  assert.equal(nightWindowFromEnv({AGENT_COMPANION_NIGHT_START: '08:00', AGENT_COMPANION_NIGHT_END: '08:00'}), null);
  assert.deepEqual(nightWindowFromEnv({AGENT_COMPANION_NIGHT_START: 'nonsense'}), {startMinutes: 20 * 60, endMinutes: 7 * 60});
});

test('clock parsing accepts only real times', () => {
  assert.equal(parseClockMinutes('20:00'), 1200);
  assert.equal(parseClockMinutes('7:05'), 425);
  assert.equal(parseClockMinutes('24:00'), null);
  assert.equal(parseClockMinutes('12:60'), null);
  assert.equal(parseClockMinutes('noon'), null);
});
