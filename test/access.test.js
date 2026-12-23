import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

const ADMIN = 1;
const MANAGER = 2;
const MEMBER = 3;
const COLLEAGUE = 4;

const visibleLeads = {
  [ADMIN]: ['accounts', 'colleague', 'own', 'unassigned'],
  [MANAGER]: ['colleague', 'own', 'unassigned'],
  [MEMBER]: ['own', 'unassigned'],
};

async function startWithLeads(ctx) {
  const t = await startTestServer();
  ctx.after(t.close);
  addUser(t.db, { id: ADMIN, role: 'admin', team: 'sales' });
  addUser(t.db, { id: MANAGER, role: 'manager', team: 'sales' });
  addUser(t.db, { id: MEMBER, role: 'member', team: 'sales' });
  addUser(t.db, { id: COLLEAGUE, role: 'member', team: 'sales' });

  const insert = t.db.prepare("INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, 'a@mail.example', 'Hi', ?, ?)");
  const ids = {
    own: insert.run('own', 'sales', MEMBER).lastInsertRowid,
    unassigned: insert.run('unassigned', 'sales', null).lastInsertRowid,
    colleague: insert.run('colleague', 'sales', COLLEAGUE).lastInsertRowid,
    accounts: insert.run('accounts', 'accounts', null).lastInsertRowid,
  };
  return { ...t, ids };
}

for (const [role, userId] of Object.entries({ admin: ADMIN, manager: MANAGER, member: MEMBER })) {
  const visible = visibleLeads[userId];

  test(`${role} lists only the leads in their scope`, async (ctx) => {
    const t = await startWithLeads(ctx);
    const { body } = await t.request('/api/leads', { userId });
    assert.deepEqual(body.map((l) => l.name).sort(), visible);
  });

  test(`${role} opens only the leads in their scope`, async (ctx) => {
    const t = await startWithLeads(ctx);
    for (const [name, id] of Object.entries(t.ids)) {
      const { status } = await t.request(`/api/leads/${id}`, { userId });
      assert.equal(status, visible.includes(name) ? 200 : 404, name);
    }
  });

  test(`${role} adds notes only to the leads in their scope`, async (ctx) => {
    const t = await startWithLeads(ctx);
    for (const [name, id] of Object.entries(t.ids)) {
      const { status } = await t.request(`/api/leads/${id}/notes`, { method: 'POST', userId, body: { text: 'Called' } });
      assert.equal(status, visible.includes(name) ? 201 : 404, name);
    }
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, visible.length);
  });
}
