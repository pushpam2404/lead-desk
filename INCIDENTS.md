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

## 4. A sales manager can see Accounts leads

**How I found it:** The comment at the top of `server/lib/access.js` says a manager sees every lead in their team, but the code below it gave managers the same unrestricted access as admins. I then checked every route that reads a lead and found that only the list used this rule. Opening a lead or adding a note only checked that the user was signed in.

**Cause:** `leadScope` treated managers as admins, so the list showed them both teams. Separately, `GET /api/leads/:id` and `POST /api/leads/:id/notes` looked leads up by id alone, so any user, including a member, could reach any lead by changing the number in the URL.

**Fix:** Managers are now limited to their own team. Both single-lead routes look the lead up through `findLead`, which applies `leadScope`. A lead outside the user's scope returns 404, the same as one that does not exist, so the response does not reveal which ids are real.

**Tests:** `test/access.test.js` checks all three routes as an admin, a manager and a member, against their own, a colleague's, an unassigned and an Accounts lead.

## 5. Notes on every lead show up empty

**How I found it:** The lead page reads `notes.content`, a column added by migration `003`. That migration is meant to copy the old `body` text into `content`, so I checked its `WHERE` clause.

**Cause:** The copy ran with `WHERE content IS NOT NULL`. The column had just been added, so it was NULL on every row and nothing was copied. The notes were not lost: the text is still in `body`. Notes added after the migration were fine because the app writes both columns.

**Fix:** `003` has already run in production, so editing it would do nothing there. I added `004_backfill_notes_content.sql`, which copies `body` into `content` only where `content` is NULL, so newer notes are not overwritten. The seed script had the same symptom because it only filled `body`, so it now fills both.

**Tests:** `test/notes.test.js` repeats the production order: it adds a note, runs `003`, adds a newer note, then runs the remaining migrations and checks both notes through the API. A second test runs the seed script and checks that no note is empty.

**When deploying:** `body` must not be dropped until `004` has run, because it holds the only copy of the older notes.

## 6. Thank-you message sent twice and duplicate leads

**How I found it:** The README says mobile users often tap Send more than once. The form already sends the same `submission_id` for every tap until one succeeds, and the API saved that id, but nothing ever checked it. Posting the same submission three times gave three leads and three emails.

**Cause:** Neither the route nor the database treated `submission_id` as unique, so every request was handled as a new enquiry. The route also waited for the email to be sent before saving the lead, so even a check for an existing lead could have missed a second tap that arrived during that wait.

**Fix:**
- `005_unique_submission_id.sql` adds a unique index on `submission_id`. The database has to enforce this, because two taps can reach two different copies of the API at the same moment.
- The route saves the lead first and sends the email only if a new row was added. A repeat gets the id of the existing lead and no second email.
- The index cannot be created while duplicates exist, so the migration merges them first. It moves their notes to the earliest lead, fills in the owner if only a copy has one, and deletes the copies. If both have an owner, the earliest lead keeps its own.
- An enquiry with no `submission_id`, or an empty one, is always saved as a new lead.

**Tests:** `test/duplicates.test.js` sends the same submission to two copies of the API at once and then retries it. Other tests cover enquiries without an id and the merging of existing duplicates.

**Trade-offs:** If the email fails after the lead is saved, a retry does not send it again. I preferred a missing thank-you to a lost lead. The migration deletes rows, so the database should be backed up before it runs.

## Other changes

- `npm test` failed on Node 22, which the README lists as supported, because that version treats `test/` as a file to run. The script now uses `test/*.test.js`.

## Noticed but not changed

- `POST /api/internal/digest` has no authentication, and its response lists leads from both teams. The scheduler and the dashboard button both call it, so locking it down needs a decision on how each should sign in.
- The API trusts the `x-user-id` header, so anyone who can reach it can act as any user. The README describes this as the current design, but the access rules only hold once there is a real login.
