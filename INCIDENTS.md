# Incidents

## 1. Late-night leads missing from the morning summary

**How I found it:** The summary takes its date range from `digestWindow` in `server/lib/digest.js`. The end of the range had an explicit `+05:30` offset, but the start did not, so the start depended on the server's timezone. I ran the test with the timezone set to UTC and the leads from 12:00 AM and 1:30 AM IST were left out.

**Cause:** The code and the README both assumed that a Lambda in Mumbai runs on IST. The region does not set the clock: Lambda uses UTC by default everywhere. "Midnight" was therefore 00:00 UTC, which is 5:30 AM IST, and every lead between midnight and 5:30 AM was skipped. The next day's summary starts even later, so those leads never appeared in any summary. On a laptop set to IST the two midnights match, which hides the bug.

**Fix:** The start of the range now has the `+05:30` offset too, so the server's timezone no longer matters. I also corrected the README note about the clock.

**Test:** `test/digest.test.js` sets the timezone to UTC and checks leads on both edges of the IST day.

## 2. "Leads today" drops back to zero

**How I found it:** `/api/stats` returned a variable, `leadsToday`, that was created inside `createApp` and never read from the database. The README says Lambda runs several copies of the API and shuts idle ones down. I started two copies on one database and sent a lead to the first. The first reported 1 and the second reported 0.

**Cause:** Each copy of the API kept its own count in memory. The number on the dashboard depended on which copy answered, and a newly started copy always began at zero. A laptop runs a single long-lived process, so the count looked right there until a restart. The daily reset also used the server's local date, which on Lambda changes at 5:30 AM IST, and it only happened when a new lead arrived.

**Fix:** I removed the variable. `/api/stats` now counts today's leads in the database. "Today" is the IST day, worked out by `istDay`, which the daily summary uses too.

**Tests:** `test/stats.test.js` checks that two copies sharing a database give the same count, and that the count starts at midnight IST.

## 3. The leads list takes several seconds to load

**How I found it:** `GET /api/leads` ran queries inside a loop over the leads. I counted them on the seed data, adding a 10 ms wait to each query to match the round trip in the README. The list of 400 leads took 669 queries and about 8.4 seconds.

**Cause:** After loading the leads, the code ran one query per lead for its note count, plus another for the owner's name if it had one. The time grew with every new lead. Locally each query takes well under a millisecond, so the page still felt fast.

**Fix:** One query now loads the leads with their owner names and note counts. The same request takes 2 queries (one of them looks up the signed-in user) and about 50 ms.

**Tests:** `test/lead-list.test.js` checks that listing 50 leads takes as many queries as listing 1. It counts queries because timings vary between machines. A second test checks that the owner names and note counts are still right, including for leads with no owner or notes. That one also passed before the fix.

## Other changes

- `npm test` failed on Node 22, which the README lists as supported, because that version treats `test/` as a file to run. The script now uses `test/*.test.js`.
