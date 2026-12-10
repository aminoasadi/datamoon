import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Table, TableHeader, TableColumn, TableBody, TableRow, TableCell } from "@/components/base/table/table";
import { Choice } from "./choice";

export function ContentDiagnostics({ request, onOpen }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [report, setReport] = useState(null);
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const loading = report === null && !error;

  useEffect(() => {
    let active = true;
    request("admin/content-diagnostics").then(result => { if (active) setReport(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [refresh, request]);

  const kinds = [...new Set(report?.findings.map(row => row.kind) ?? [])].sort();
  const text = query.trim().toLowerCase();
  const rows = report?.findings.filter(row => (kind === "all" || row.kind === kind)
    && [row.name, row.collection, row.kind].some(value => value?.toLowerCase().includes(text)));
  return <section className="panel">
    <div className="row-between">
      <Button size="small" variant="secondary" disabled={loading} onClick={() => {
        setError(""); setReport(null); setKind("all"); setRefresh(value => value + 1);
      }}>{t("Refresh diagnostics")}</Button>
      <p className="text-caption-1-regular text-text-secondary">{t("Based on saved definitions, dashboards and alerts.")}</p>
    </div>
    <div className="form-grid">
      <Input label={t("Find content")} value={query} onChange={setQuery} />
      <Choice label={t("Finding")} value={kind} options={[["all", "All findings"], ...kinds.map(value => [value, value])]}
        onChange={setKind} disabled={!report} />
    </div>
    {loading && <p role="status">{t("Checking content…")}</p>}
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {report?.skippedSql > 0 && <p className="notice" role="status">
      Some saved SQL could not be scanned. Unreferenced model and snippet results are unavailable.
    </p>}
    {rows && <Table aria-label={t("Content findings")} containerClassName="max-h-[580px] overflow-auto">
      <TableHeader>
        <TableColumn isRowHeader>{t("Content")}</TableColumn><TableColumn>{t("Collection")}</TableColumn>
        <TableColumn>{t("Finding")}</TableColumn><TableColumn>{t("Details")}</TableColumn><TableColumn>{t("Action")}</TableColumn>
      </TableHeader>
      <TableBody renderEmptyState={() => t("No findings match your filters.")}>
        {rows.map(row => <TableRow key={`${row.kind}:${row.id ?? row.name}`}>
          <TableCell>{row.name}</TableCell><TableCell>{row.collection ?? "—"}</TableCell>
          <TableCell>{row.kind}</TableCell><TableCell>{row.detail}</TableCell>
          <TableCell>{row.collectionId && row.kind !== "Unreferenced model"
            ? <Button size="small" variant="secondary" onClick={() => onOpen(row)}>{t("Open collection")}</Button> : "—"}</TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}
  </section>;
}
