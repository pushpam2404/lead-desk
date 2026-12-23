import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

process.env.TZ = 'UTC';

test('every copy of the API reports the same leads today', async (ctx) => {
  const first = await startTestServer();
  ctx.after(first.close);
  const second = await startTestServer({ db: first.db });
  ctx.after(second.close);

  await first.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });

  assert.deepEqual((await first.request('/api/stats')).body, { leadsToday: 1 });
  assert.deepEqual((await second.request('/api/stats')).body, { leadsToday: 1 });
});

test('leads today starts at midnight IST', async (ctx) => {
  const t = await startTestServer({ clock: () => new Date('2026-03-10T09:00:00+05:30') });
  ctx.after(t.close);
  const insert = t.db.prepare("INSERT INTO leads (name, email, message, created_at) VALUES ('A', 'a@mail.example', 'Hi', ?)");
  for (const time of ['2026-03-09T23:59:59.999+05:30', '2026-03-10T00:00:00+05:30', '2026-03-10T08:00:00+05:30']) {
    insert.run(new Date(time).toISOString());
  }

  assert.deepEqual((await t.request('/api/stats')).body, { leadsToday: 2 });
});
