import { requireRole } from "./access.mjs";
import { sqlReferences } from "./sql-references.mjs";

export function analyzeContent(questions, models, snippets) {
  const findings = [];
  const names = new Map();
  const usedModels = new Set();
  const usedSnippets = new Set();
  let skippedSql = 0;

  for (const question of questions) {
    const key = JSON.stringify([question.collectionId, question.name.trim().toLowerCase()]);
    const peers = names.get(key) ?? [];
    peers.push(question);
    names.set(key, peers);

    if (!question.onDashboard && !question.hasAlert) findings.push({
      ...question, kind: "Standalone question", detail: "Outside dashboards and query alerts",
    });
    if (!question.hasCatalog) findings.push({ ...question, kind: "Metadata missing", detail: "Source catalog has not been synced" });

    try {
      for (const ref of sqlReferences(question.sql ?? "", question.engine)) {
        if (ref.kind === "model") usedModels.add(JSON.stringify([question.sourceId, Number(ref.name)]));
        if (ref.kind === "snippet") usedSnippets.add(ref.name);
      }
    } catch {
      skippedSql++;
    }
  }

  for (const peers of names.values()) {
    if (peers.length < 2) continue;
    for (const question of peers) findings.push({
      ...question, kind: "Duplicate question name", detail: `${peers.length} questions with this name in the collection`,
    });
  }

  // A failed scan might contain references, so refrain from labeling definitions as unreferenced.
  if (!skippedSql) {
    for (const model of models) {
      if (!usedModels.has(JSON.stringify([model.sourceId, model.id]))) {
        findings.push({ ...model, kind: "Unreferenced model", detail: "No matching model reference in saved questions" });
      }
    }
    for (const snippet of snippets) {
      if (!usedSnippets.has(snippet.name)) findings.push({
        name: snippet.name, kind: "Unreferenced SQL snippet", detail: "No snippet reference in saved questions",
      });
    }
  }

  return { skippedSql, findings: findings.map(({ id, name, collection, collectionId, visual, kind, detail }) =>
    ({ id, name, collection, collectionId, visual, kind, detail })) };
}

export function registerContentDiagnostics(app, db) {
  app.get("/api/admin/content-diagnostics", async req => {
    requireRole(req, "admin");
    const [questions, models, snippets] = await Promise.all([
      db.query(`SELECT q.id, q.name, q.collection_id AS "collectionId", c.name AS collection,
        q.source_id AS "sourceId", q.sql, q.visual_query IS NOT NULL AS visual, q.on_dashboard AS "onDashboard",
        COALESCE(s.settings->>'engine', 'postgres') AS engine, s.metadata_catalog IS NOT NULL AS "hasCatalog",
        EXISTS (SELECT 1 FROM email_schedules es WHERE es.question_id = q.id AND es.kind = 'alert') AS "hasAlert"
        FROM questions q JOIN collections c ON c.id = q.collection_id JOIN sources s ON s.id = q.source_id
        ORDER BY c.name, q.name, q.id`),
      db.query(`SELECT m.id, m.name, m.source_id AS "sourceId", m.collection_id AS "collectionId", c.name AS collection
        FROM models m JOIN collections c ON c.id = m.collection_id ORDER BY c.name, m.name, m.id`),
      db.query("SELECT name FROM sql_snippets ORDER BY name"),
    ]);
    return analyzeContent(questions.rows, models.rows, snippets.rows);
  });
}
