import test from 'node:test';
import assert from 'node:assert/strict';
import {bubblePacket, nightPacket} from '../src/actuator.js';

test('bubble and night packets use the protocol 14 forms', () => {
  assert.equal(bubblePacket(null), '?\n');
  assert.equal(bubblePacket({role: 'user', text: 'hi'}), `?${Buffer.from('u|hi').toString('base64')}\n`);
  assert.equal(bubblePacket({role: 'assistant', text: 'hello'}),
    `?${Buffer.from('a|hello').toString('base64')}\n`);
  assert.equal(nightPacket(true), '#1\n');
  assert.equal(nightPacket(false), '#0\n');
});
