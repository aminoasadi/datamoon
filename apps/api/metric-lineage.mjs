import { problem } from "./access.mjs";

export const metricFields = `m.id, m.name, m.metric_definition AS definition, m.metric_revision AS revision,
  base.name AS "modelName", s.name AS "sourceName",
  EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = m.id) AS governed,
  EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = m.id AND v.revision = m.metric_revision AND v.decision = 'approved') AS verified`;

export function metricLineage(row) {
  if (!row.definition) return null;
  if (row.governed && row.revision == null) throw problem(403, "This metric is awaiting approval.");
  // Legacy metrics remain runnable, with a null revision visibly identifying unreviewed definitions.
  return {
    id: row.id, name: row.name, revision: row.verified ? row.revision : null, modelName: row.modelName, sourceName: row.sourceName,
    operation: row.definition.operation, measure: row.definition.measure, group: row.definition.group,
    provenance: row.definition.provenance ?? null,
  };
}


export function metricRequestName(message) {
  const query = message.trim().replace(/[?؟]$/, "").trim();
  const candidate = /^(?:what is|show me) (.+)$/i.exec(query)?.[1] ??
    /^(.+?) (?:چقدر است|چقدر هست|چقدره)$/.exec(query)?.[1] ?? query;
  return candidate.replace(/^["«](.+)["»]$/, "$1").trim();
}
