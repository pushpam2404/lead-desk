-- Merge leads created by the same form submission into the earliest one,
-- then stop new duplicates. Leads without a submission_id are left alone.
UPDATE leads SET submission_id = NULL WHERE submission_id = '';

UPDATE notes SET lead_id = (
  SELECT MIN(original.id)
  FROM leads AS copy JOIN leads AS original ON original.submission_id = copy.submission_id
  WHERE copy.id = notes.lead_id
)
WHERE lead_id IN (SELECT id FROM leads WHERE submission_id IS NOT NULL);

UPDATE leads SET owner_id = (
  SELECT copy.owner_id FROM leads AS copy
  WHERE copy.submission_id = leads.submission_id AND copy.owner_id IS NOT NULL
  ORDER BY copy.id LIMIT 1
)
WHERE owner_id IS NULL AND submission_id IS NOT NULL;

DELETE FROM leads
WHERE submission_id IS NOT NULL
  AND id NOT IN (SELECT MIN(id) FROM leads WHERE submission_id IS NOT NULL GROUP BY submission_id);

CREATE UNIQUE INDEX leads_submission_id ON leads (submission_id);
