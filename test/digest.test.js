import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

// Lambda runs in UTC in every region. Without this the bug hides on a laptop set to IST.
process.env.TZ = 'UTC';

test('daily summary covers the whole previous IST day', async (ctx) => {
  const t = await startTestServer({ clock: () => new Date('2026-03-11T09:00:00+05:30') });
  ctx.after(t.close);
  const insert = t.db.prepare("INSERT INTO leads (name, email, message, created_at) VALUES (?, 'a@mail.example', 'Hi', ?)");
  const received = {
    'day before': '2026-03-09T23:59:59.999+05:30',
    'at midnight': '2026-03-10T00:00:00+05:30',
    'late night': '2026-03-10T01:30:00+05:30',
    'end of day': '2026-03-10T23:59:59.999+05:30',
    'next day': '2026-03-11T00:00:00+05:30',
  };
  for (const [name, time] of Object.entries(received)) insert.run(name, new Date(time).toISOString());

  const res = await t.request('/api/internal/digest', { method: 'POST' });

  assert.equal(res.body.date, '2026-03-10');
  assert.deepEqual(res.body.leads.map((l) => l.name), ['at midnight', 'late night', 'end of day']);
});
