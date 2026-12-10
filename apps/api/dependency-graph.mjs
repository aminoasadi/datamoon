export function buildDependencyGraph({ questions, models, transforms, records }) {
  const nodes = new Map();
  const edges = new Map();

  function add(node) {
    nodes.set(node.id, node);
    return node.id;
  }

  function link(from, to) {
    edges.set(JSON.stringify([from, to]), { from, to });
  }

  for (const model of models) {
    add({ id: `model:${model.id}`, name: model.name, type: model.metric ? "Metric" : "Model", context: model.collection });
  }
  for (const model of models) {
    const parent = `model:${model.metric?.modelId}`;
    if (nodes.has(parent)) link(parent, `model:${model.id}`);
  }
  for (const question of questions) {
    const id = add({ id: `question:${question.id}`, name: question.name, type: "Question", context: question.collection });
    if (question.onDashboard) {
      link(id, add({ id: `dashboard:${question.collectionId}`, name: question.collection, type: "Dashboard" }));
    }
  }
  for (const record of records) {
    if (record.type === "SQL") continue;
    const key = record.type === "Model" ? `model:${record.referenceId}` : record.type === "SQL snippet"
      ? `snippet:${record.name}` : `table:${JSON.stringify([record.sourceId, record.tableKey])}`;
    const dependency = nodes.has(key) ? key : add({
      id: key, name: record.name, type: record.type, status: record.status === "Available" ? undefined : record.status, context: record.type === "Source table" ? record.sourceName : undefined,
    });
    link(dependency, `question:${record.questionId}`);
  }
  for (const transform of transforms) {
    const model = `model:${transform.modelId}`;
    if (nodes.has(model)) link(model, add({ id: `transform:${transform.id}`, name: transform.name, type: "Transform" }));
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
