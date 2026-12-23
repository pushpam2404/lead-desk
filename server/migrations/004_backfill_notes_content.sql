-- 003 only updated rows that already had content, so older notes were left empty.
UPDATE notes SET content = body WHERE content IS NULL;
