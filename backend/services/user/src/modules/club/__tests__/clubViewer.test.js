'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { ClubService } = require('../club.service');

/* Audit 2026-12-12: members / earnings of a club are for its leader, its members (own share) and staff. */
function service({ memberOf = null } = {}) {
  const seen = {};
  const models = {
    Clubs: { findByPk: async () => ({ id: 5, owner_id: 100 }) },
    ClubMembership: {
      findOne: async ({ where }) => (memberOf === where.club_id ? { id: 1 } : null),
      findAndCountAll: async () => ({
        count: 2,
        rows: [
          { id: 1, user_id: 7, club_id: 5, role: 'agent', unique_agent_code: 'MINE' },
          { id: 2, user_id: 8, club_id: 5, role: 'agent', unique_agent_code: 'THEIRS' },
        ],
      }),
    },
    ClubEarningsLog: { findAndCountAll: async ({ where }) => ((seen.where = where), { count: 0, rows: [] }) },
    Users: { findAll: async () => [] },
  };
  return { svc: new ClubService({ models }), seen };
}

test('outsider is refused', async () => {
  const { svc } = service();
  await assert.rejects(svc.listMembers({ clubId: 5, actorId: 7 }), (e) => /NOT_A_MEMBER/.test(e.code));
  await assert.rejects(svc.earningsLog({ clubId: 5, actorId: 7 }), (e) => /NOT_A_MEMBER/.test(e.code));
});

test('member sees only their own agent code and earnings', async () => {
  const { svc, seen } = service({ memberOf: 5 });
  const { rows } = await svc.listMembers({ clubId: 5, actorId: 7 });
  assert.deepEqual(rows.map((r) => r.agentCode), ['MINE', null]);
  await svc.earningsLog({ clubId: 5, actorId: 7 });
  assert.equal(seen.where.beneficiary_id, 7);
});

test('leader and staff see everything', async () => {
  for (const actorId of [100, null]) {
    const { svc, seen } = service();
    const { rows } = await svc.listMembers({ clubId: 5, actorId });
    assert.deepEqual(rows.map((r) => r.agentCode), ['MINE', 'THEIRS']);
    await svc.earningsLog({ clubId: 5, actorId });
    assert.equal(seen.where.beneficiary_id, undefined);
  }
});
