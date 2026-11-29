/**
 * A whitelabel copy's game catalogues, copied from the parent's database: the original games
 * (`og_games`, with the parent's on/off), Slotegrator's providers and games (`gis_providers_new`,
 * `gisgamesnew`). A copy plays on the parent's provider accounts (casino-service modules/wl-hub),
 * so the parent's catalogue IS the copy's — and a fresh copy only has the seed's handful.
 *
 * Every column but the serial `id`; a row whose unique key (game code, uuid, provider name)
 * the copy already has is kept as it is, so this can run again at any time.
 *
 * `parent` / `copy`: `{ query(sql, params) → rows }` (the setup worker's, or sync-catalogue.mjs's).
 */

export const CATALOGUES = Object.freeze([
  { table: 'og_games', columns: ['code', 'name', 'position', 'data', 'synced_at', 'enabled'], order: 'code' },
  { table: 'gis_providers_new', columns: ['name', 'created_at', 'enabled'], order: 'name' },
  {
    table: 'gisgamesnew',
    columns: [
      'uuid', 'name', 'provider', 'provider_id', 'type', 'image', 'technology', 'has_lobby', 'is_mobile', 'has_freespins',
      'freespin_valid_until_full_day', 'updated_at', 'label', 'parameters', 'tags', 'images', 'created_at', 'image3', 'aggregator',
    ],
    order: 'uuid',
  },
]);

const BATCH = 500;

export async function copyCatalogue(parent, copy, log = () => {}) {
  const counts = {};
  for (const { table, columns, order } of CATALOGUES) {
    const list = columns.join(', ');
    let added = 0;
    for (let offset = 0; ; offset += BATCH) {
      // Fixed table and column names from the list above; only the batch is a parameter.
      const rows = await parent.query(`SELECT ${list} FROM ${table} ORDER BY ${order} LIMIT ${BATCH} OFFSET ${offset}`);
      if (!rows.length) break;
      const inserted = await copy.query(
        `INSERT INTO ${table} (${list})
         SELECT ${list} FROM json_populate_recordset(NULL::${table}, $1::json)
         ON CONFLICT DO NOTHING RETURNING 1`,
        [JSON.stringify(rows)]
      );
      added += inserted.length;
      if (rows.length < BATCH) break;
    }
    counts[table] = added;
  }
  log(`catalogues from the parent: ${Object.entries(counts).map(([t, n]) => `${t} +${n}`).join(', ')}`);
  return counts;
}

/** The aggregators a site can run (casino-service games/catalogueSwitch.js `AGGREGATORS`). */
const AGGREGATORS = Object.freeze(['js_games', 'slotegrator']);

/**
 * The copy's casino aggregator (`casino_aggregator` policy) is the parent's. A copy plays on the
 * parent's provider accounts, so it can only open what the parent runs: under the seed's default
 * (`js_games`) a copy of a Slotegrator parent shows a JSGames lobby whose games the launcher
 * refuses (404 GAMES_NOT_FOUND, "Under Maintenance" on the player site). The copy's casino-service
 * moves the catalogue to match within its switch interval — no restart.
 *
 * A parent with no row runs the default, which is what a fresh copy has; nothing is written.
 * Returns the aggregator set, or null when nothing was written.
 */
export async function copyAggregator(parent, copy, log = () => {}) {
  const [row] = await parent.query(`SELECT variant FROM site_features WHERE feature = 'casino_aggregator'`);
  const aggregator = row?.variant;
  if (!AGGREGATORS.includes(aggregator)) return null;
  await copy.query(
    `INSERT INTO site_features (feature, enabled, variant, updated_by) VALUES ('casino_aggregator', true, $1, 'parent')
     ON CONFLICT (feature) DO UPDATE SET enabled = true, variant = EXCLUDED.variant, updated_by = 'parent', updated_at = NOW()
     RETURNING feature`,
    [aggregator]
  );
  log(`casino aggregator as the parent: ${aggregator}`);
  return aggregator;
}

/**
 * The parent's lobby provider settings (`casino_provider_settings`, migration 067): the logos the
 * parent's admin uploaded (Casino → Providers), display names, order and on/off. Without them a
 * copy's Providers row is plain names in A–Z order, since a copy's admin starts with no rows.
 *
 * A provider the copy has no row for gets the parent's whole row. A provider it has a row for
 * keeps its own name, order and switch, and gets the parent's logo only while it has none of its
 * own — so a logo uploaded on the parent later reaches the copy on its next update, and one the
 * copy's admin uploaded is never replaced.
 *
 * `logo_data` is bytea: it crosses as `\x…` hex text, which json_populate_recordset reads back.
 */
const PROVIDER_SETTING_COLUMNS = ['provider', 'enabled', 'display_name', 'sort_order', 'logo_data', 'logo_content_type', 'logo_byte_size', 'logo_updated_at'];
const PROVIDER_BATCH = 10;

export async function copyProviderSettings(parent, copy, log = () => {}) {
  const select = PROVIDER_SETTING_COLUMNS.map((c) => (c === 'logo_data' ? `CASE WHEN logo_data IS NULL THEN NULL ELSE '\\x' || encode(logo_data, 'hex') END AS logo_data` : c)).join(', ');
  const list = PROVIDER_SETTING_COLUMNS.join(', ');
  let added = 0;
  let logos = 0;
  for (let offset = 0; ; offset += PROVIDER_BATCH) {
    const rows = await parent.query(`SELECT ${select} FROM casino_provider_settings ORDER BY provider LIMIT ${PROVIDER_BATCH} OFFSET ${offset}`);
    if (!rows.length) break;
    const written = await copy.query(
      `INSERT INTO casino_provider_settings AS s (${list})
       SELECT ${list} FROM json_populate_recordset(NULL::casino_provider_settings, $1::json)
       ON CONFLICT (provider) DO UPDATE SET
         logo_data = EXCLUDED.logo_data, logo_content_type = EXCLUDED.logo_content_type,
         logo_byte_size = EXCLUDED.logo_byte_size, logo_updated_at = EXCLUDED.logo_updated_at, updated_at = NOW()
       WHERE s.logo_data IS NULL AND EXCLUDED.logo_data IS NOT NULL
       RETURNING (xmax = 0) AS inserted`,
      [JSON.stringify(rows)]
    );
    for (const row of written) row.inserted ? (added += 1) : (logos += 1);
    if (rows.length < PROVIDER_BATCH) break;
  }
  log(`provider settings from the parent: +${added} provider(s), ${logos} logo(s) filled in`);
  return { added, logos };
}
