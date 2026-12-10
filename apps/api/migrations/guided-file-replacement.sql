-- Recover the destination for older guided dashboards when all cards point
-- to one managed upload and no other collection claims that destination.
WITH candidates AS (
  SELECT q.collection_id, q.source_id,
    substring(q.sql FROM ' FROM uploads\."(guided_[0-9a-f]{32})"') AS table_name
  FROM questions q JOIN sources s ON s.id = q.source_id
  WHERE q.on_dashboard AND s.settings->>'managed' = 'csv'
), matches AS (
  SELECT collection_id, min(source_id) AS source_id, min(table_name) AS table_name
  FROM candidates GROUP BY collection_id
  HAVING count(*) = count(table_name) AND count(DISTINCT table_name) = 1 AND count(DISTINCT source_id) = 1
), unambiguous AS (
  SELECT * FROM matches m
  WHERE (SELECT count(*) FROM matches other WHERE other.table_name = m.table_name) = 1
  AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.collection_id = m.collection_id AND q.on_dashboard
    AND NOT EXISTS (SELECT 1 FROM candidates c WHERE c.collection_id = q.collection_id AND c.source_id = q.source_id))
)
INSERT INTO guided_sheet_refresh(collection_id, source_id, table_name, origin)
SELECT collection_id, source_id, table_name, '{"kind":"file"}'::jsonb FROM unambiguous
ON CONFLICT DO NOTHING;
