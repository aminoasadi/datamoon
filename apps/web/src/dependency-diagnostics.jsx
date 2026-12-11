import { WorkspaceToolbar } from "./workspace-toolbar";
import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Input } from "@/components/base/input/input";
import { Button } from "@/components/base/buttons/button";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

export function DependencyDiagnostics({ request, studio = false }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [records, setRecords] = useState(null);
  const [scope, setScope] = useState(studio ? "all" : "issues");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request(studio ? "studio/dependencies" : "admin/dependencies").then(rows => {
      if (active) setRecords(rows);
    }).catch(error => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [refresh, request, studio]);

  const term = search.trim().toLowerCase();
  const displayed = records?.filter(row => (scope === "all" || row.status !== "Available") &&
    [row.question, row.collection, row.name].some(value => value.toLowerCase().includes(term)));
  return <section className="panel">
    <p className="text-body-regular text-text-secondary">
      Checks saved SQL references to models and snippets, and visual query tables against synced metadata.
    </p>
    <WorkspaceToolbar label={t("Dependency filters")} actions={<Button variant="secondary" disabled={busy} onClick={() => {
      setError(""); setBusy(true); setRefresh(value => value + 1);
    }}>{t("Refresh diagnostics")}</Button>}>
      <Choice label={t("Show")} options={[["issues", t("Needs attention")], ["all", t("All tracked dependencies")]]} value={scope} onChange={setScope} />
      {studio && <Input label={t("Find a question or dependency")} value={search} onChange={setSearch} />}
    </WorkspaceToolbar>
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {busy ? <p role="status">{t("Checking dependencies…")}</p> : displayed?.length
      ? <ChartTable translateColumns name={t("Saved question dependencies")} result={{ columns: ["Question", "Collection", "Type", "Dependency", "Status"],
          rows: displayed.map(row => ({
            Question: row.question, Collection: row.collection, Type: row.type, Dependency: row.name, Status: row.status,
          })) }} />
      : !error && <p role="status">{scope === "issues" ? "No tracked dependencies need attention." : "No tracked dependencies found."}</p>}
  </section>;
}
