export function dbtMetricDrafts(manifest) {
  const semanticModels = Object.values(manifest?.semantic_models ?? {});
  return Object.entries(manifest?.metrics ?? {}).flatMap(([id, metric]) => {
    if (metric?.type !== "simple" || metric.filter) return [];
    const requested = metric.type_params?.measure ?? metric.type_params?.metric_input_measures?.[0];
    if (metric.type_params?.metric_input_measures?.length > 1 ||
        requested?.filter || requested?.join_to_timespine || requested?.fill_nulls_with != null) return [];
    const name = typeof requested === "string" ? requested : requested?.name;
    if (typeof name !== "string" || !name) return [];
    const dependencies = metric.depends_on?.nodes?.filter(node => typeof node === "string" && node.startsWith("semantic_model.")) ?? [];
    const candidates = semanticModels.filter(model => !dependencies.length || dependencies.includes(model.unique_id))
      .flatMap(model => (model.measures ?? []).filter(measure => measure.name === name));
    if (candidates.length !== 1) return [];
    const measure = candidates[0];
    const operation = { sum: "sum", avg: "avg", average: "avg", count: "count" }[measure.agg];
    const expression = String(measure.expr ?? measure.name);
    if (!operation || measure.agg_params || measure.non_additive_dimension ||
        (operation === "count" ? expression !== "1" : !/^[A-Za-z_][A-Za-z0-9_]*$/.test(expression))) return [];
    const label = metric.label || metric.name;
    if (typeof label !== "string" || !label.trim() || typeof id !== "string") return [];
    return [{ id, name: label, operation, measure: operation === "count" ? "" : expression,
      path: metric.original_file_path ?? "" }];
  });
}
