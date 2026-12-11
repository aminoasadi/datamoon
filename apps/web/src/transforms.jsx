import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

const types = [["sql", "SQL query"], ["model", "Saved model"]];
const parseInterval = value => value.trim() === "" ? null : Number(value);

function TransformEditor({ draft, sources, request, onSaved, onCancel }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [name, setName] = useState(draft?.name ?? "");
  const [source, setSource] = useState(String(draft?.sourceId ?? sources[0]?.id ?? ""));
  const [type, setType] = useState(draft?.modelId ? "model" : "sql");
  const [model, setModel] = useState(String(draft?.modelId ?? ""));
  const [models, setModels] = useState([]);
  const [sql, setSql] = useState(draft?.sql ?? "");
  const [refresh, setRefresh] = useState(draft?.incrementalKey ? "incremental" : "full");
  const [incrementalKey, setIncrementalKey] = useState(draft?.incrementalKey ?? "");
  const [watermarkColumn, setWatermarkColumn] = useState(draft?.watermarkColumn ?? "");
  const [minutes, setMinutes] = useState(String(draft?.intervalMinutes ?? ""));
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intervalMinutes = parseInterval(minutes);
  const isIncremental = type === "sql" && refresh === "incremental";
  const definitionLocked = Boolean(draft?.incrementalKey);
  const validQuery = source && (type === "sql" ? sql.trim() : model) &&
    (!isIncremental || (incrementalKey.trim() && watermarkColumn.trim() && incrementalKey.trim() !== watermarkColumn.trim()));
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
        modelId: type === "model" ? Number(model) : null,
        incrementalKey: isIncremental ? incrementalKey.trim() : "", watermarkColumn: isIncremental ? watermarkColumn.trim() : "" };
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
    <h2 className="text-headline-medium">{t(draft ? "Edit transform" : "New transform")}</h2>
    <div className="form-grid">
      <Input label={t("Transform name")} value={name} onChange={setName} maxLength={120} isDisabled={busy} />
      <Choice label={t("Source")} value={source} options={sources.map(item => [String(item.id), item.name])}
        onChange={value => { setSource(value); setModel(""); setModels([]); setPreview(null); }} disabled={busy || definitionLocked} />
      <Choice label={t("Definition")} value={type} options={types.map(([id, label]) => [id, t(label)])} onChange={value => { setType(value); setPreview(null); }} disabled={busy || definitionLocked} />
      {type === "sql" && <Choice label={t("Refresh mode")} value={refresh} options={[["full", t("Full refresh")], ["incremental", t("Incremental refresh")]]}
        onChange={setRefresh} disabled={busy || Boolean(draft)} />}
      {isIncremental && <>
        <Input label={t("Unique key column")} value={incrementalKey} onChange={setIncrementalKey} maxLength={63} isDisabled={busy || definitionLocked} />
        <Input label={t("Integer watermark column")} value={watermarkColumn} onChange={setWatermarkColumn} maxLength={63} isDisabled={busy || definitionLocked} />
      </>}
      <Input label={t("Refresh every (minutes)")} type="number" min={1} max={43200} step={1} placeholder={t("Manual only")}
        value={minutes} onChange={setMinutes} isDisabled={busy} />
    </div>
    {type === "model" ? <Choice label={t("Saved model")} value={model} options={models.map(item => [String(item.id), item.name])}
      onChange={value => { setModel(value); setPreview(null); }} disabled={busy} />
      : <Textarea label={t("Transform SQL")} value={sql} onChange={value => { setSql(value); setPreview(null); }} rows={5}
        maxLength={20000} placeholder="SELECT category, SUM(amount) AS revenue FROM public.orders GROUP BY category" isDisabled={busy || definitionLocked} />}
    {isIncremental && <p className="text-caption-1-regular text-text-secondary">{t("Return a unique key and an increasing integer watermark. Use the named watermark parameter in SQL, including rows equal to the checkpoint.")}
      <code dir="ltr" className="block">WHERE ({"{{watermark}}"} IS NULL OR change_id &gt;= {"{{watermark}}"})</code></p>}
    <p className="text-caption-1-regular text-text-secondary">
      The output is a new table in CSV uploads. Anyone with access to that destination source can query it.
    </p>
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {preview && <>
      <ChartTable translateColumns name="Transform preview" result={preview} />
      {preview.truncated && <p className="text-caption-1-regular">{t("Preview shows the first 30 rows.")}</p>}
    </>}
    <div className="flex flex-wrap gap-2">
      <Button size="small" variant="secondary" disabled={busy || !validQuery} onClick={() => perform(false)}>{t("Preview transform")}</Button>
      <Button size="small" type="submit" disabled={busy || !name.trim() || !validQuery || !validInterval}>{t("Save and run")}</Button>
      {draft && <Button size="small" variant="secondary" disabled={busy} onClick={onCancel}>{t("Cancel")}</Button>}
    </div>
  </form>;
}

export function Transforms({ sources, request, onOpenOutput }) {
  const { t, errorText } = useWorkspaceLanguage();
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
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {status && <p role="status" className="notice">{t(status)}</p>}
    {!data ? !error && <p role="status">{t("Loading transforms…")}</p> : !data.enabled ?
      <p className="notice">{t("Configure CSV storage to materialize transform outputs.")}</p> : <>
      <TransformEditor key={editor} draft={draft} sources={sources} request={request}
        onCancel={() => { setDraft(null); setEditor(value => value + 1); }}
        onSaved={() => {
          setDraft(null); setEditor(value => value + 1); setStatus("Transform queued.");
          action(async () => {});
        }} />
      <section className="panel">
        <h2 className="text-headline-medium">{t("Transforms and model snapshots")}</h2>
        {data.transforms.length === 0 && <p className="text-text-secondary">{t("No transforms yet.")}</p>}
        {data.transforms.map(job => <article className="question-row" key={job.id}>
          <div className="min-w-0">
            <h3 className="text-body-medium">{job.name}</h3>
            <p className="text-caption-1-regular text-text-secondary">{job.model || job.source}{job.incrementalKey ? ` · ${t("Incremental refresh")}` : ""} · {job.lastStatus || "Queued"} · {job.intervalMinutes ? `Every ${job.intervalMinutes} min` : "Manual"}</p>
            <p className="text-caption-1-regular text-text-secondary">{t("Next run")} {formatTime(job.nextRun)} · Last successful refresh {formatTime(job.lastSuccess)}</p>
            {job.outputSourceId && <p className="text-caption-1-regular break-all">uploads.{job.outputTable} · {job.rowCount} rows</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant="secondary" disabled={busy} onClick={() => { setDraft(job); setEditor(value => value + 1); }}>{t("Edit")}</Button>
            <Button size="small" variant="secondary" disabled={busy} onClick={() => action(() => request("admin/transforms/run", { id: job.id }))}>{t("Run now")}</Button>
            {job.intervalMinutes && <Button size="small" variant="secondary" disabled={busy}
              onClick={() => action(() => request("admin/transforms/schedule", { id: job.id, intervalMinutes: null }))}>{t("Pause schedule")}</Button>}
            {job.outputSourceId && <Button size="small" variant="secondary" onClick={() => onOpenOutput(job)}>{t("Query output")}</Button>}
          </div>
        </article>)}
      </section>
    </>}
  </div>;
}
