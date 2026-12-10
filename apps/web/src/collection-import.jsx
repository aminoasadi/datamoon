import React, { useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { FileUpload } from "@/components/base/file-upload/file-upload";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";

export function CollectionImport({ sources, request, onImported }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [snapshot, setSnapshot] = useState(null);
  const [name, setName] = useState("");
  const [mapping, setMapping] = useState({});
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function read(file) {
    setSnapshot(null);
    setSummary(null);
    setMapping({});
    setError("");
    setStatus("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 1_950_000) throw Error("Choose a JSON file smaller than 1.95 MB.");
      const value = JSON.parse(await file.text());
      if (value?.format !== "datamoon.collection" || value.version !== 1 ||
          typeof value.collection?.name !== "string" || !Array.isArray(value.sources) ||
          value.sources.some(source => !Number.isSafeInteger(source?.id) || typeof source?.name !== "string" || typeof source?.engine !== "string")) {
        throw Error("Choose a DataMoon collection snapshot v1.");
      }
      setSnapshot(value);
      setName(`${value.collection.name} copy`.slice(0, 120));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function submit(preview) {
    setBusy(true);
    setError("");
    setStatus("");
    if (preview) setSummary(null);
    try {
      const result = await request("admin/collection-import", {
        snapshot, name: name.trim(), preview,
        sourceMap: snapshot.sources.map(source => ({ from: source.id, to: Number(mapping[source.id]) })),
      });
      if (preview) setSummary(result);
      else {
        setSummary(null);
        setSnapshot(null);
        setStatus(t('Imported "{name}". Open it from the dashboard collection selector.', { name: result.name }));
        await onImported();
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <h2 className="text-headline-medium">{t("Import a collection")}</h2>
    <FileUpload allowedExtensions={["json"]} maxBytes={1_950_000} onFileSelect={read} disabled={busy} />
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    {status && <p role="status">{t(status)}</p>}
    {snapshot && <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void submit(true); }}>
      <Input label={t("New collection name")} value={name} maxLength={120} isDisabled={busy}
        onChange={value => { setName(value); setSummary(null); }} />
      {snapshot.sources.map(source => <label key={source.id} className="flex flex-col gap-2">
        Destination for {source.name}
        <select className="field" value={mapping[source.id] ?? ""} onChange={event => {
          const value = event.target.value;
          setMapping(current => ({ ...current, [source.id]: value }));
          setSummary(null);
        }} disabled={busy}>
          <option value="">Select a {source.engine} source</option>
          {sources.filter(item => item.engine === source.engine).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>)}
      <Button className="self-start" variant="secondary" type="submit"
        disabled={busy || !name.trim() || snapshot.sources.some(source => !mapping[source.id])}>{t("Validate and preview")}</Button>
      {summary && <div className="notice flex flex-col gap-2" role="status">
        <p>{summary.name} · {summary.questions} questions · {summary.models} models and metrics · {summary.tabs} tabs</p>
        <p>{t("Queries will run against the mapped sources when opened.")}</p>
        <Button className="self-start" type="button" disabled={busy} onClick={() => submit(false)}>{t("Import into new collection")}</Button>
      </div>}
    </form>}
  </section>;
}
