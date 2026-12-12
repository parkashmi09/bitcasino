'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { LITERAL_EVENTS } = require('@ibitplay/socket');
const preferenceSockets = require('../sockets');

/* Audit 2026-12-12 #7: subscribeUserConfig is scoped to the staff caller's tree (assertPlayerVisible). */
test('subscribeUserConfig refuses a player outside the staff tree', async () => {
  const registered = new Map();
  const deps = {
    models: { Users: { findOne: async () => null } },
    clients: { admin: { get: async () => ({ ids: [42] }) } },
    config: { ROOT_STAFF_ID: 1 },
  };
  preferenceSockets.register({ on: (event, spec) => registered.set(event, spec), deps });

  const joined = [];
  const context = { staff: { id: 42 }, socket: { join: (room) => joined.push(room), emit: () => {} } };
  const reply = await registered.get(LITERAL_EVENTS.SUBSCRIBE_USER_CONFIG).handle({ uid: 7 }, context);

  assert.equal(reply.status, false);
  assert.equal(reply.error.code, 'PLAYER_SCOPE_PLAYER_NOT_IN_YOUR_TREE');
  assert.deepEqual(joined, []);
});
