import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

function addLead(db, { name, ownerId = null, notes = 0 }) {
  const lead = db
    .prepare("INSERT INTO leads (name, email, message, owner_id) VALUES (?, 'a@mail.example', 'Hi', ?)")
    .run(name, ownerId);
  for (let i = 0; i < notes; i++) {
    db.prepare("INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, 1, 'Called', 'Called')").run(lead.lastInsertRowid);
  }
}

test('listing leads takes the same number of queries for 1 lead as for 50', async (ctx) => {
  const t = await startTestServer();
  ctx.after(t.close);
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  const prepare = t.db.prepare.bind(t.db);
  async function countQueries() {
    let queries = 0;
    t.db.prepare = (sql) => {
      queries += 1;
      return prepare(sql);
    };
    await t.request('/api/leads', { userId: 1 });
    t.db.prepare = prepare;
    return queries;
  }

  addLead(t.db, { name: 'Lead 1', ownerId: 1 });
  const forOne = await countQueries();
  for (let i = 2; i <= 50; i++) addLead(t.db, { name: `Lead ${i}`, ownerId: 1 });

  assert.equal(await countQueries(), forOne);
});

test('lead list shows the owner name and number of notes', async (ctx) => {
  const t = await startTestServer();
  ctx.after(t.close);
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addLead(t.db, { name: 'Owned', ownerId: 1, notes: 2 });
  addLead(t.db, { name: 'Unassigned' });

  const { body } = await t.request('/api/leads', { userId: 1 });
  const rows = Object.fromEntries(body.map((l) => [l.name, [l.owner_name, l.notes_count]]));

  assert.deepEqual(rows, { Owned: ['User 1', 2], Unassigned: [null, 0] });
});
