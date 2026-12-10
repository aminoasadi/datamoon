import { buildDependencyGraph } from "./dependency-graph.mjs";
import { requireRole } from "./access.mjs";
import { sqlReferences } from "./sql-references.mjs";

export function inspectDependencies(question, models, snippets, tablesBySource, graph = false) {
  const dependencies = [];
  if (question.visual) {
    const tables = tablesBySource.get(question.sourceId);
    for (const { schema, table } of [question.visual, question.visual.join].filter(Boolean)) {
      dependencies.push({ type: "Source table", name: `${schema}.${table}`, ...(graph ? { tableKey: [schema, table] } : {}),
        status: !tables ? "Sync needed" : tables.has(JSON.stringify([schema, table])) ? "Available" : "Missing table" });
    }
  } else {
    let refs;
    try {
      refs = sqlReferences(question.sql ?? "", question.engine);
    } catch {
      return [{ type: "SQL", name: "Dependency scan", status: "Could not read SQL" }];
    }
    for (const { kind, name } of new Map(refs.map(ref => [`${ref.kind}:${ref.name}`, ref])).values()) {
      if (kind === "snippet") {
        dependencies.push({ type: "SQL snippet", name, status: snippets.has(name) ? "Available" : "Missing snippet" });
      }
      if (kind === "model") {
        const model = models.get(Number(name));
        dependencies.push({ type: "Model", name: model?.name ?? `#${name}`, ...(graph ? { referenceId: Number(name) } : {}),
          status: !model ? "Missing model" : model.sourceId === question.sourceId ? "Available" : "Different source" });
      }
    }
  }
  return dependencies;
}

export function registerDependencyDiagnostics(app, db) {
  async function dependencies(req, adminOnly, graph = false) {
    requireRole(req, adminOnly ? "admin" : "author");
    const access = [req.user.role === "admin", req.user.id];
    const [questions, models, snippets, sources] = await Promise.all([
      db.query(`SELECT q.id, q.name, q.source_id AS "sourceId", q.sql, q.visual_query AS visual,
        c.id AS "collectionId", c.name AS collection, q.on_dashboard AS "onDashboard", s.name AS "sourceName", COALESCE(s.settings->>'engine', 'postgres') AS engine
        FROM questions q JOIN collections c ON c.id = q.collection_id JOIN sources s ON s.id = q.source_id
        WHERE $1::boolean OR (
          EXISTS (SELECT 1 FROM effective_collection_access a WHERE a.collection_id = q.collection_id AND a.user_id = $2)
          AND EXISTS (SELECT 1 FROM effective_source_access a WHERE a.source_id = q.source_id AND a.user_id = $2))
        ORDER BY c.name, q.name, q.id`, access),
      db.query(`SELECT m.id, m.name, m.source_id AS "sourceId", m.metric_definition AS metric, c.name AS collection
        FROM models m JOIN collections c ON c.id = m.collection_id WHERE $1::boolean OR (
        EXISTS (SELECT 1 FROM effective_collection_access a WHERE a.collection_id = m.collection_id AND a.user_id = $2)
        AND EXISTS (SELECT 1 FROM effective_source_access a WHERE a.source_id = m.source_id AND a.user_id = $2))`, access),
      db.query("SELECT name FROM sql_snippets"),
      db.query(`SELECT s.id, (SELECT jsonb_agg(jsonb_build_array(entry->>'schema', entry->>'name'))
        FROM jsonb_array_elements(s.metadata_catalog) entry) AS tables
        FROM sources s WHERE s.metadata_catalog IS NOT NULL AND ($1::boolean OR (
          s.settings->>'restricted' IS DISTINCT FROM 'true' AND
          EXISTS (SELECT 1 FROM effective_source_access a WHERE a.source_id = s.id AND a.user_id = $2)))`, access),
    ]);
    const modelIndex = new Map(models.rows.map(row => [row.id, row]));
    const snippetIndex = new Set(snippets.rows.map(row => row.name));
    const tableIndex = new Map(sources.rows.map(row => [row.id, new Set((row.tables ?? []).map(table => JSON.stringify(table)))]));
    const records = questions.rows.flatMap(question => inspectDependencies(question, modelIndex, snippetIndex, tableIndex, graph)
      .map(dep => ({ questionId: question.id, question: question.name, collection: question.collection, ...dep,
        status: !adminOnly && dep.status === "Missing model" ? "Unavailable model" : dep.status })));
    if (!graph) return records;
    const questionsById = new Map(questions.rows.map(question => [question.id, question]));
    for (const record of records) {
      const question = questionsById.get(record.questionId);
      record.sourceId = question.sourceId;
      record.sourceName = question.sourceName;
    }
    const transforms = req.user.role === "admin" ? (await db.query(
      'SELECT id, name, model_id AS "modelId" FROM data_transforms WHERE model_id IS NOT NULL',
    )).rows : [];
    return buildDependencyGraph({ questions: questions.rows, models: models.rows, transforms, records });
  }
  app.get("/api/admin/dependencies", req => dependencies(req, true));
  app.get("/api/studio/dependencies", req => dependencies(req, false));
  app.get("/api/studio/dependency-graph", req => dependencies(req, false, true));
}
