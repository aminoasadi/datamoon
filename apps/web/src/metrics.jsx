import { WorkspaceToolbar } from "./workspace-toolbar";
import { MetricSources } from "./metric-source";
import { dbtMetricDrafts } from "../../../packages/dbt-metric-drafts.mjs";
import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { FileUpload } from "@/components/base/file-upload/file-upload";
import { Input } from "@/components/base/input/input";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

export function Metrics({ sources, request, onOpen, onDashboard, collectionId, dashboardId, admin, compact = false }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const [repository, setRepository] = useState("");
  const [commit, setCommit] = useState("");
  const [path, setPath] = useState("");
  const [manifestPath, setManifestPath] = useState("target/manifest.json");
  const [dbtDrafts, setDbtDrafts] = useState([]);
  const [dbtId, setDbtId] = useState("");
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
  const metrics = items.filter(item => item.definition && (!compact || (item.collectionId === collectionId && item.verified)));
  const canUse = metric => !metric.governed || metric.revision != null;
  const provenance = repository.trim() || commit.trim() || path.trim() || dbtId
    ? { repository: repository.trim(), commit: commit.trim(), path: path.trim(), dbtId } : null;
  const provenanceReady = !provenance || (repository.trim() && commit.trim() && path.trim());

  useEffect(() => {
    let active = true;
    if (source) request(`metrics/${source}`).then(rows => { if (active) setItems(rows); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [source, request, revision]);

  useEffect(() => {
    let active = true;
    setColumns([]);
    setMeasure(editing?.definition.measure ?? "");
    setGroup(editing?.definition.group ?? "");
    if (model) request(`metrics/columns/${model.id}`).then(rows => { if (active) setColumns(rows); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [model?.id, request, editing]);

  function resetEditor(metric = null) {
    setEditing(metric);
    setModel(metric ? String(metric.definition.modelId) : "");
    setName(metric?.name ?? "");
    setOperation(metric?.definition.operation ?? "count");
    const provenance = metric?.definition.provenance;
    setRepository(provenance?.repository ?? "");
    setCommit(provenance?.commit ?? "");
    setPath(provenance?.path ?? "");
    setDbtId(provenance?.dbtId ?? "");
    setDbtDrafts([]);
  }

  async function readManifest(file) {
    setError("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Choose a dbt manifest up to 10 MB.");
      const drafts = dbtMetricDrafts(JSON.parse(await file.text()));
      if (!drafts.length) throw new Error("No compatible simple dbt metrics were found.");
      setDbtDrafts(drafts);
    } catch (error) {
      setDbtDrafts([]);
      setError(error instanceof SyntaxError ? "Choose a valid dbt manifest JSON file." : error.message);
    }
  }

  async function importGitManifest() {
    setBusy(true);
    setError("");
    setDbtDrafts([]);
    try {
      const drafts = await request("metrics/dbt-git", { repository: repository.trim(), commit: commit.trim(), manifestPath: manifestPath.trim() });
      if (!drafts.length) throw new Error("No compatible simple dbt metrics were found.");
      setDbtDrafts(drafts);
    } catch (error) {
      setError(error.message);
    } finally { setBusy(false); }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const definition = { operation, measure, group, provenance };
      if (editing) await request("metrics/propose", { metricId: editing.id, ...definition });
      else await request("metrics", { modelId: model.id, name, ...definition });
      resetEditor();
      setHistory(null);
      setStatus("Metric submitted for review.");
      setRevision(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function review(metric, decision, version) {
    setBusy(true);
    setError("");
    try {
      if (decision) {
        await request("metrics/review", { metricId: metric.id, revision: version, decision });
        setRevision(value => value + 1);
      }
      const versions = await request("metrics/history", { metricId: metric.id });
      setHistory({ id: metric.id, versions });
    } catch (error) { setError(error.message); }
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
    {sources.length ? <WorkspaceToolbar label={t("Metric source")}>
      <Choice label={t("Data source")} value={source} options={sources.map(item => [String(item.id), item.name])}
        disabled={busy} onChange={value => { setItems([]); resetEditor(); setHistory(null); setError(""); setStatus(""); setPreviewId(null); setCategory(""); setPreview(null); setSource(value); }} />
    </WorkspaceToolbar> : <p>{t("No PostgreSQL sources are available.")}</p>}
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    {status && <p role="status">{t(status)}</p>}
    {source && !compact && <form className="panel" onSubmit={save}>
      <h2 className="text-headline-medium">{t(editing ? "Propose a metric revision" : "Define a metric")}</h2>
      {models.length ? <>
        <Choice label="Base model" value={selectedModel} options={models.map(item => [String(item.id), `${item.name} · ${item.collection}`])}
          disabled={busy || Boolean(editing)} onChange={setModel} />
        <Input label={t("Metric name")} value={name} onChange={setName} maxLength={120} isDisabled={busy || Boolean(editing)} />
        <Choice label="Calculation" value={operation} options={[["count", "Count rows"], ["sum", "Sum"], ["avg", "Average"]]}
          disabled={busy} onChange={setOperation} />
        {operation !== "count" && <Choice label="Numeric column" value={measure} options={columnOptions} disabled={busy || !columns.length} onChange={setMeasure} />}
        <Choice label="Group by" value={group ? `column:${group}` : "none"} options={[["none", "No grouping"], ...columnOptions.map(([key]) => [`column:${key}`, key])]}
          disabled={busy || !columns.length} onChange={value => setGroup(value === "none" ? "" : value.slice(7))} />
        <details className="builder-advanced">
          <summary>{t("dbt and Git provenance")}</summary>
          <div className="builder-section">
            <section aria-label={t("dbt manifest")}>
              <p>{t("dbt manifest")}</p>
              <FileUpload allowedExtensions={["json"]} maxBytes={10 * 1024 * 1024} disabled={busy} onFileSelect={readManifest} />
            </section>
            {dbtDrafts.length > 0 && <Choice label={t("dbt metric")} value={dbtId} options={dbtDrafts.map(draft => [draft.id, draft.name])}
              onChange={id => {
                const draft = dbtDrafts.find(item => item.id === id);
                if (!draft) return;
                setDbtId(id);
                if (!editing) setName(draft.name);
                setOperation(draft.operation);
                setMeasure(draft.measure);
                setPath(draft.path);
              }} disabled={busy || !model || !columns.length} />}
            <Input label={t("GitHub repository URL")} value={repository} onChange={setRepository} maxLength={250} isDisabled={busy} />
            <Input label={t("Git commit SHA")} value={commit} onChange={setCommit} maxLength={64} isDisabled={busy} />
            <Input label={t("Git manifest path")} value={manifestPath} onChange={setManifestPath} maxLength={500} isDisabled={busy} />
            <Button type="button" variant="secondary" disabled={busy || !repository.trim() || !commit.trim() || !manifestPath.trim()}
              onClick={importGitManifest}>{t("Load manifest from GitHub")}</Button>
            <Input label={t("Definition file path")} value={path} onChange={setPath} maxLength={500} isDisabled={busy} />
          </div>
        </details>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !model || !name.trim() || !provenanceReady || (operation !== "count" && !measure)}>{t("Submit for review")}</Button>
          {editing && <Button type="button" variant="secondary" onClick={() => resetEditor()}>{t("Cancel")}</Button>}
        </div>
      </> : <p>In SQL questions, use Create model on a saved question to make a base model.</p>}
    </form>}
    {compact && !metrics.length && <p>{t("No approved metrics in this collection for this source.")}</p>}
    {metrics.length > 0 && <section className="panel">
      <h2 className="text-headline-medium">{t(compact ? "Approved metrics" : "Saved metrics")}</h2>
      {metrics.some(metric => metric.definition.group) && <Checkbox isSelected={bindCategory} isDisabled={busy}
        onChange={value => { setBindCategory(value); setPreview(null); }}>Bind grouped metrics to the dashboard Category filter</Checkbox>}
      <ul className="flex flex-col gap-3">{metrics.map(metric => <li key={metric.id} className="flex flex-col gap-2"><div className="row-between">
        <div><strong><bdi>{metric.name}</bdi></strong>
          {canUse(metric) && <MetricSources showName={false} sources={[{ ...metric, revision: metric.verified ? metric.revision : null, provenance: metric.definition.provenance }]} />}
          {metric.pendingRevision && <p className="text-caption-1-regular text-text-secondary">{t("Pending review")} · {metric.pendingRevision}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {!compact && <Button variant="secondary" size="small" disabled={busy || !canUse(metric)} onClick={() => onOpen({ source, metric, ...queryFor(metric) })}>{t("Open in SQL")}</Button>}
          <Button variant="secondary" size="small" disabled={busy || !canUse(metric)} aria-expanded={previewId === metric.id}
            onClick={() => { setPreviewId(previewId === metric.id ? null : metric.id); setCategory(""); setPreview(null); }}>Preview</Button>
          <Button size="small" disabled={busy || !canUse(metric)} onClick={() => add(metric)}>{t("Add to dashboard")}</Button>
          {!compact && <>
            <Button size="small" variant="secondary" disabled={busy || Boolean(metric.pendingRevision)}
              onClick={() => resetEditor(metric)}>{t("Propose revision")}</Button>
            <Button size="small" variant="secondary" disabled={busy} onClick={() => review(metric)}>{t("Revision history")}</Button>
          </>}
        </div>
      </div>
      {history?.id === metric.id && <section className="panel flex flex-col gap-2">
        {history.versions.map(version => <details key={version.revision} open={version.decision == null || undefined}>
          <summary>{t("Revision")} {version.revision} · {t({ approved: "Approved", rejected: "Rejected", baseline: "Unreviewed definition" }[version.decision] ?? "Pending review")}</summary>
          <div className="flex flex-col gap-2">
            <p>{version.definition.operation} · <bdi>{version.definition.measure || "∗"}</bdi>
              {version.definition.group && <> · <bdi>{version.definition.group}</bdi></>}</p>
            <p>{version.proposedBy && <bdi>{version.proposedBy}</bdi>} {version.reviewedBy && <>· <bdi>{version.reviewedBy}</bdi></>}</p>
            {version.definition.provenance && <p><bdi>{version.definition.provenance.repository}</bdi> · <bdi>{version.definition.provenance.commit}</bdi> · <bdi>{version.definition.provenance.path}</bdi></p>}
            <pre dir="ltr" className="whitespace-pre-wrap break-all">{version.sql}</pre>
            {admin && !version.decision && <div className="flex gap-2">
              <Button size="small" disabled={busy} onClick={() => review(metric, "approved", version.revision)}>{t("Approve revision")}</Button>
              <Button size="small" variant="secondary" disabled={busy} onClick={() => review(metric, "rejected", version.revision)}>{t("Reject revision")}</Button>
            </div>}
          </div>
        </details>)}
      </section>}
      {previewId === metric.id && <form className="panel" aria-label={`Preview ${metric.name}`}
        onSubmit={event => { event.preventDefault(); void runPreview(metric); }}>
        {metric.definition.group && bindCategory && <Input label="Category for preview" placeholder="All categories" value={category}
          maxLength={500} onChange={value => { setCategory(value); setPreview(null); }} isDisabled={busy} />}
        <Button type="submit" variant="secondary" disabled={busy}>Run preview</Button>
        {preview && <><MetricSources sources={preview.metricSources} /><ChartTable name={`Results for ${metric.name}`} result={preview} /></>}
      </form>}
      </li>)}</ul>
    </section>}
  </div>;
}
