import test from 'node:test';
import assert from 'node:assert/strict';

import { copyAggregator, copyProviderSettings } from '../catalogue.mjs';

const dbs = (parentRows) => {
  const written = [];
  return {
    written,
    parent: { query: async () => parentRows },
    copy: { query: async (sql, params) => (written.push({ sql, params }), [{ feature: 'casino_aggregator' }]) },
  };
};

test('a copy runs the parent\'s casino aggregator, not the seed\'s default', async () => {
  const m = dbs([{ variant: 'slotegrator' }]);
  assert.equal(await copyAggregator(m.parent, m.copy), 'slotegrator');
  assert.equal(m.written.length, 1);
  assert.match(m.written[0].sql, /INSERT INTO site_features[\s\S]+ON CONFLICT \(feature\) DO UPDATE/);
  assert.deepEqual(m.written[0].params, ['slotegrator']);
});

test('a parent with no aggregator row (or an unknown one) leaves the copy as it is', async () => {
  for (const rows of [[], [{ variant: 'none' }], [{ variant: null }]]) {
    const m = dbs(rows);
    assert.equal(await copyAggregator(m.parent, m.copy), null);
    assert.equal(m.written.length, 0);
  }
});

test('provider settings: the parent\'s logos cross as hex, and a copy\'s own logo is never replaced', async () => {
  const rows = [
    { provider: 'evolution', enabled: true, display_name: 'Evolution', sort_order: 2, logo_data: '\\x89504e47', logo_content_type: 'image/png', logo_byte_size: 4, logo_updated_at: '2026-11-20T00:00:00Z' },
    { provider: 'amarix', enabled: true, display_name: null, sort_order: null, logo_data: null, logo_content_type: null, logo_byte_size: null, logo_updated_at: null },
  ];
  const reads = [];
  const written = [];
  const parent = { query: async (sql) => (reads.push(sql), reads.length === 1 ? rows : []) };
  const copy = { query: async (sql, params) => (written.push({ sql, params }), [{ inserted: true }, { inserted: false }]) };
  assert.deepEqual(await copyProviderSettings(parent, copy), { added: 1, logos: 1 });
  assert.match(reads[0], /'\\x' \|\| encode\(logo_data, 'hex'\)/);
  assert.equal(written.length, 1);
  assert.deepEqual(JSON.parse(written[0].params[0]), rows);
  assert.match(written[0].sql, /ON CONFLICT \(provider\) DO UPDATE SET[\s\S]+WHERE s\.logo_data IS NULL AND EXCLUDED\.logo_data IS NOT NULL/);
  assert.doesNotMatch(written[0].sql, /SET[\s\S]*(display_name|sort_order|enabled) =/);
});
