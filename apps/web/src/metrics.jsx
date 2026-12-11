import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

export function Metrics({ sources, request, onOpen, onDashboard, collectionId, dashboardId }) {
  const { errorText } = useWorkspaceLanguage();
  const [selectedSource, setSource] = useState("");
  const [items, setItems] = useState([]);
  const [selectedModel, setModel] = useState("");
  const [columns, setColumns] = useState([]);
  const [name, setName] = useState("");
  const [operation, setOperation] = useState("count");
  const [measure, setMeasure] = useState("");
  const [group, setGroup] = useState("");
  const [bindCategory, setBindCategory] = useState(true);
  const [previewId, setPreviewId] = useState(null);
  const [category, setCategory] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [revision, setRevision] = useState(0);
  const source = sources.some(item => String(item.id) === selectedSource) ? selectedSource : String(sources[0]?.id ?? "");
  const models = items.filter(item => !item.definition);
  const model = models.find(item => String(item.id) === selectedModel);
  const metrics = items.filter(item => item.definition);

  useEffect(() => {
    let active = true;
    if (source) request(`metrics/${source}`).then(rows => { if (active) setItems(rows); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [source, request, revision]);

  useEffect(() => {
    let active = true;
    setColumns([]);
    setMeasure("");
    setGroup("");
    if (model) request(`metrics/columns/${model.id}`).then(rows => { if (active) setColumns(rows); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [model?.id, request]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await request("metrics", { modelId: model.id, name, operation, measure, group });
      setName("");
      setStatus("Metric saved.");
      setRevision(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function queryFor(metric, defaultValue = null) {
    const base = `SELECT * FROM {{model: ${metric.id}}} AS metric_result`;
    if (!metric.definition.group || !bindCategory) return { sql: base, parameters: [] };
    return {
      sql: base + "\nWHERE ({{metric_category}} IS NULL OR dimension::text = {{metric_category}})",
      parameters: [{ name: "metric_category", type: "text", binding: "category", defaultValue }],
    };
  }

  async function runPreview(metric) {
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const result = await request("preview", {
        sourceId: Number(source), ...queryFor(metric, category.trim() || null), start: null, end: null,
      });
      setPreview(result);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function add(metric) {
    setBusy(true);
    setError("");
    try {
      const grouped = Boolean(metric.definition.group);
      await request("questions", { sourceId: Number(source), collectionId: metric.collectionId, name: metric.name,
        dashboardId: metric.collectionId === collectionId ? dashboardId : null,
        ...queryFor(metric), x: grouped ? "dimension" : "value", y: "value", chartType: grouped ? "bar" : "kpi", addToDashboard: true });
      await onDashboard(metric.collectionId);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const columnOptions = columns.map(value => [value, value]);
  return <div className="flex flex-col gap-4">
    {sources.length ? <Choice label="Data source" value={source} options={sources.map(item => [String(item.id), item.name])}
      disabled={busy} onChange={value => { setItems([]); setModel(""); setError(""); setStatus(""); setPreviewId(null); setCategory(""); setPreview(null); setSource(value); }} />
      : <p>No PostgreSQL sources are available.</p>}
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    {status && <p role="status">{status}</p>}
    {source && <form className="panel" onSubmit={save}>
      <h2 className="text-headline-medium">Define a metric</h2>
      {models.length ? <>
        <Choice label="Base model" value={selectedModel} options={models.map(item => [String(item.id), `${item.name} · ${item.collection}`])}
          disabled={busy} onChange={setModel} />
        <Input label="Metric name" value={name} onChange={setName} maxLength={120} isDisabled={busy} />
        <Choice label="Calculation" value={operation} options={[["count", "Count rows"], ["sum", "Sum"], ["avg", "Average"]]}
          disabled={busy} onChange={setOperation} />
        {operation !== "count" && <Choice label="Numeric column" value={measure} options={columnOptions} disabled={busy || !columns.length} onChange={setMeasure} />}
        <Choice label="Group by" value={group ? `column:${group}` : "none"} options={[["none", "No grouping"], ...columnOptions.map(([key]) => [`column:${key}`, key])]}
          disabled={busy || !columns.length} onChange={value => setGroup(value === "none" ? "" : value.slice(7))} />
        <Button type="submit" disabled={busy || !model || !name.trim() || (operation !== "count" && !measure)}>Save metric</Button>
      </> : <p>In SQL questions, use Create model on a saved question to make a base model.</p>}
    </form>}
    {metrics.length > 0 && <section className="panel">
      <h2 className="text-headline-medium">Saved metrics</h2>
      {metrics.some(metric => metric.definition.group) && <Checkbox isSelected={bindCategory} isDisabled={busy}
        onChange={value => { setBindCategory(value); setPreview(null); }}>Bind grouped metrics to the dashboard Category filter</Checkbox>}
      <ul className="flex flex-col gap-3">{metrics.map(metric => <li key={metric.id} className="flex flex-col gap-2"><div className="row-between">
        <div><strong>{metric.name}</strong><p className="text-caption-1-regular text-text-secondary">{metric.collection} · {metric.definition.operation}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="small" disabled={busy} onClick={() => onOpen({ source, metric, ...queryFor(metric) })}>Open in SQL</Button>
          <Button variant="secondary" size="small" disabled={busy} aria-expanded={previewId === metric.id}
            onClick={() => { setPreviewId(previewId === metric.id ? null : metric.id); setCategory(""); setPreview(null); }}>Preview</Button>
          <Button size="small" disabled={busy} onClick={() => add(metric)}>Add to dashboard</Button>
        </div>
      </div>
      {previewId === metric.id && <form className="panel" aria-label={`Preview ${metric.name}`}
        onSubmit={event => { event.preventDefault(); void runPreview(metric); }}>
        {metric.definition.group && bindCategory && <Input label="Category for preview" placeholder="All categories" value={category}
          maxLength={500} onChange={value => { setCategory(value); setPreview(null); }} isDisabled={busy} />}
        <Button type="submit" variant="secondary" disabled={busy}>Run preview</Button>
        {preview && <ChartTable name={`Results for ${metric.name}`} result={preview} />}
      </form>}
      </li>)}</ul>
    </section>}
  </div>;
}
