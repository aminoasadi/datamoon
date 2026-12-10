import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Choice } from "./choice";

const sections = [
  ["sources", "Source references"], ["tabs", "Dashboard tabs"], ["questions", "Questions"],
  ["models", "Models and metrics"], ["linkedFilters", "Linked filters"], ["glossary", "Glossary terms"], ["snippets", "SQL snippets"],
];

export function CollectionSnapshot({ collections, request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [selected, setSelected] = useState("");
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");
  const id = collections.some(item => String(item.id) === selected) ? selected : String(collections[0]?.id ?? "");

  useEffect(() => {
    let active = true;
    setSnapshot(null);
    setError("");
    if (id) request(`admin/collection-snapshot/${id}`).then(data => { if (active) setSnapshot({ id, data }); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [id, request]);

  const current = snapshot?.id === id ? snapshot.data : null;
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `datamoon-collection-${id}-v${current.version}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="panel">
    <Choice label={t("Collection to export")} value={id} onChange={setSelected}
      options={collections.map(collection => [String(collection.id), collection.name])} />
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    {!id ? <p>{t("No collections to export.")}</p> : !error && !current && <p role="status">{t("Loading snapshot…")}</p>}
    {current && <>
      <h2 className="text-headline-medium">{current.collection.name} · Snapshot v{current.version}</h2>
      <dl className="form-grid">
        {sections.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{current[key].length}</dd></div>)}
      </dl>
      {current.warnings.length > 0 && <ul className="notice">{current.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
      <p className="text-caption-1-regular text-text-secondary">{t("The file includes SQL and parameter defaults. Review them before sharing or committing it.")}</p>
      <Button className="self-start" onClick={download}>{t("Download snapshot JSON")}</Button>
    </>}
  </section>;
}
