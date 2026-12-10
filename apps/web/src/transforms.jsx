import { useWorkspaceTime } from "./workspace-time";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

const types = [["sql", "SQL query"], ["model", "Saved model"]];
const parseInterval = value => value.trim() === "" ? null : Number(value);

function TransformEditor({ draft, sources, request, onSaved, onCancel }) {
  const [name, setName] = useState(draft?.name ?? "");
  const [source, setSource] = useState(String(draft?.sourceId ?? sources[0]?.id ?? ""));
  const [type, setType] = useState(draft?.modelId ? "model" : "sql");
  const [model, setModel] = useState(String(draft?.modelId ?? ""));
  const [models, setModels] = useState([]);
  const [sql, setSql] = useState(draft?.sql ?? "");
  const [minutes, setMinutes] = useState(String(draft?.intervalMinutes ?? ""));
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intervalMinutes = parseInterval(minutes);
  const validQuery = source && (type === "sql" ? sql.trim() : model);
  const validInterval = intervalMinutes === null || (Number.isInteger(intervalMinutes) && intervalMinutes >= 1 && intervalMinutes <= 43200);

  useEffect(() => {
    if (type !== "model" || !source) return;
    let active = true;
    request(`models/${source}`).then(result => { if (active) setModels(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [type, source, request]);

  async function perform(save) {
    setBusy(true);
    setError("");
    try {
      const payload = { sourceId: Number(source), sql: type === "sql" ? sql.trim() : "",
        modelId: type === "model" ? Number(model) : null };
      if (save) {
        await request("admin/transforms", { ...payload, id: draft?.id ?? null, name: name.trim(), intervalMinutes });
        onSaved();
      } else {
        setPreview(await request("admin/transforms/preview", payload));
      }
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <form className="panel" onSubmit={event => { event.preventDefault(); perform(true); }}>
    <h2 className="text-headline-medium">{draft ? "Edit transform" : "New transform"}</h2>
    <div className="form-grid">
      <Input label="Transform name" value={name} onChange={setName} maxLength={120} isDisabled={busy} />
      <Choice label="Source" value={source} options={sources.map(item => [String(item.id), item.name])}
        onChange={value => { setSource(value); setModel(""); setModels([]); setPreview(null); }} disabled={busy} />
      <Choice label="Definition" value={type} options={types} onChange={value => { setType(value); setPreview(null); }} disabled={busy} />
      <Input label="Refresh every (minutes)" type="number" min={1} max={43200} step={1} placeholder="Manual only"
        value={minutes} onChange={setMinutes} isDisabled={busy} />
    </div>
    {type === "model" ? <Choice label="Saved model" value={model} options={models.map(item => [String(item.id), item.name])}
      onChange={value => { setModel(value); setPreview(null); }} disabled={busy} />
      : <Textarea label="Transform SQL" value={sql} onChange={value => { setSql(value); setPreview(null); }} rows={5}
        maxLength={20000} placeholder="SELECT category, SUM(amount) AS revenue FROM public.orders GROUP BY category" isDisabled={busy} />}
    <p className="text-caption-1-regular text-text-secondary">
      The output is a new table in CSV uploads. Anyone with access to that destination source can query it.
    </p>
    {error && <p role="alert" className="notice">{error}</p>}
    {preview && <>
      <ChartTable name="Transform preview" result={preview} />
      {preview.truncated && <p className="text-caption-1-regular">Preview shows the first 30 rows.</p>}
    </>}
    <div className="flex flex-wrap gap-2">
      <Button size="small" variant="secondary" disabled={busy || !validQuery} onClick={() => perform(false)}>Preview transform</Button>
      <Button size="small" type="submit" disabled={busy || !name.trim() || !validQuery || !validInterval}>Save and run</Button>
      {draft && <Button size="small" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>}
    </div>
  </form>;
}

export function Transforms({ sources, request, onOpenOutput }) {
  const formatTime = useWorkspaceTime();
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [editor, setEditor] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    function load() {
      request("admin/transforms").then(result => { if (active) setData(result); })
        .catch(error => { if (active) setError(error.message); });
    }
    load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [request]);

  async function action(task) {
    setBusy(true);
    setError("");
    try {
      await task();
      setData(await request("admin/transforms"));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <div className="flex flex-col gap-4">
    {error && <p role="alert" className="notice">{error}</p>}
    {status && <p role="status" className="notice">{status}</p>}
    {!data ? !error && <p role="status">Loading transforms…</p> : !data.enabled ?
      <p className="notice">Configure CSV storage to materialize transform outputs.</p> : <>
      <TransformEditor key={editor} draft={draft} sources={sources} request={request}
        onCancel={() => { setDraft(null); setEditor(value => value + 1); }}
        onSaved={() => {
          setDraft(null); setEditor(value => value + 1); setStatus("Transform queued.");
          action(async () => {});
        }} />
      <section className="panel">
        <h2 className="text-headline-medium">Transforms and model snapshots</h2>
        {data.transforms.length === 0 && <p className="text-text-secondary">No transforms yet.</p>}
        {data.transforms.map(job => <article className="question-row" key={job.id}>
          <div className="min-w-0">
            <h3 className="text-body-medium">{job.name}</h3>
            <p className="text-caption-1-regular text-text-secondary">{job.model || job.source} · {job.lastStatus || "Queued"} · {job.intervalMinutes ? `Every ${job.intervalMinutes} min` : "Manual"}</p>
            <p className="text-caption-1-regular text-text-secondary">Next run {formatTime(job.nextRun)} · Last successful refresh {formatTime(job.lastSuccess)}</p>
            {job.outputSourceId && <p className="text-caption-1-regular break-all">uploads.{job.outputTable} · {job.rowCount} rows</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant="secondary" disabled={busy} onClick={() => { setDraft(job); setEditor(value => value + 1); }}>Edit</Button>
            <Button size="small" variant="secondary" disabled={busy} onClick={() => action(() => request("admin/transforms/run", { id: job.id }))}>Run now</Button>
            {job.intervalMinutes && <Button size="small" variant="secondary" disabled={busy}
              onClick={() => action(() => request("admin/transforms/schedule", { id: job.id, intervalMinutes: null }))}>Pause schedule</Button>}
            {job.outputSourceId && <Button size="small" variant="secondary" onClick={() => onOpenOutput(job)}>Query output</Button>}
          </div>
        </article>)}
      </section>
    </>}
  </div>;
}
