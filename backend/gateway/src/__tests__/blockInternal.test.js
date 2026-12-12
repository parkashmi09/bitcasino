'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { isInternalReach } = require('../middleware/blockInternal');

/* Audit 2026-12-12: the /internal refusal runs on the pathname the proxy forwards, not only the raw one. */
test('refuses every spelling that resolves to /internal', () => {
  for (const url of [
    '/internal/user/x',
    '/api/v1/user/internal/x',
    '/api/v1/user/..\\..\\..\\internal\\user/x',
    '/api/v1/user/..%5c..%5cinternal%5cuser/x',
    '/api/v1/user/../../../internal/user/x',
    '/api/v1/user/%2e%2e/%2e%2e/internal/user/x',
    '/api/v1/user/./x',
    '/api/v1/user/%69nternal/x',
    '/api/v1/user/%zz',
  ]) {
    assert.strictEqual(isInternalReach(url), true, url);
  }
});

test('ordinary routes pass', () => {
  for (const url of [
    '/api/v1/user/auth/login',
    '/api/v1/casino/games?q=internal-ish',
    '/api/v1/user/internals/x',
    '/api/v1/admin/staff/1.5',
    '/health',
  ]) {
    assert.strictEqual(isInternalReach(url), false, url);
  }
});
