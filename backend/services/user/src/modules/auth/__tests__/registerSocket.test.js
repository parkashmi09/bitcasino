'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { EVENTS } = require('@ibitplay/socket');
const { register } = require('../sockets');

/* Audit 2026-12-12 #4: REGISTER_USER runs the POST /auth/register body schema before register(). */
const CONFIG = {
  JWT_ACCESS_SECRET: 'test-access-secret-that-is-long-enough-000000',
  JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-long-enough-00000',
  JWT_ADMIN_SECRET: 'test-admin-secret-that-is-long-enough-000000',
};

test('REGISTER_USER refuses what the HTTP schema refuses', async () => {
  const handlers = {};
  register({ on: (event, spec) => (handlers[event] = spec.handle), deps: { models: {}, db: {}, config: CONFIG, logger: null } });
  const handle = handlers[EVENTS.REGISTER_USER];
  const bad = [
    { username: 'player1', password: 'x' },
    { username: 'a@b.co', password: 'longenough' },
    { username: 'player1', password: 'longenough', email: 'not-an-email' },
    { username: 'player1', password: 'longenough', phone: '123' },
  ];
  for (const payload of bad) {
    const reply = await handle(payload, { ip: '203.0.113.5' });
    // Refused before register(): with empty stub models register() itself would throw, not reply.
    assert.equal(typeof reply.error, 'string', JSON.stringify(payload));
    assert.match(reply.error, /password|username|email|mobile/i);
  }
});
