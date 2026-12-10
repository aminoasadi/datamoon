import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

const subjects = [["user", "User"], ["group", "Group"]];
const filters = [["all", "All resources"], ["allowed", "Granted only"], ["denied", "No access only"]];

function grantLabel(row) {
  const reasons = [];
  if (row.admin) reasons.push("Administrator role");
  if (row.direct) reasons.push("Direct grant");
  if (row.assigned) reasons.push("Group grant");
  if (row.groups.length) reasons.push(`Groups: ${row.groups.join(", ")}`);
  return reasons.join(" · ") || "—";
}

export function Permissions({ request }) {
  const { t } = useWorkspaceLanguage();
  const [data, setData] = useState(null);
  const [kind, setKind] = useState("user");
  const [selection, setSelection] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [report, setReport] = useState(null);
  const [subjectError, setSubjectError] = useState("");
  const [reportError, setReportError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const items = data?.[kind === "user" ? "users" : "groups"] ?? [];
  const id = items.some(item => String(item.id) === selection) ? selection : String(items[0]?.id ?? "");

  useEffect(() => {
    let active = true;
    request("admin/permissions/subjects").then(result => {
      if (active) { setData(result); setSubjectError(""); }
    }).catch(error => { if (active) setSubjectError(error.message); });
    return () => { active = false; };
  }, [request, refresh]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    const params = new URLSearchParams({ kind, id });
    request(`admin/permissions?${params}`).then(result => {
      if (active) setReport({ kind, id, refresh, ...result });
    }).catch(error => { if (active) setReportError(error.message); });
    return () => { active = false; };
  }, [id, kind, refresh, request]);

  const current = report?.kind === kind && report.id === id && report.refresh === refresh ? report : null;
  const search = query.trim().toLowerCase();
  const rows = current?.resources.filter(row => row.name.toLowerCase().includes(search)
    && (filter === "all" || row.allowed === (filter === "allowed")));

  return <section className="panel">
    <div className="form-grid">
      <Choice label={t("Scope")} options={subjects.map(([id, label]) => [id, t(label)])} value={kind} onChange={value => {
        setKind(value); setSelection(""); setReportError("");
      }} />
      <Choice label={t(kind === "user" ? "Account" : "Group")} options={items.map(item => [String(item.id),
        kind === "user" ? `${item.name} · ${item.email}` : item.name])} value={id} onChange={value => {
        setSelection(value); setReportError("");
      }} disabled={!items.length} />
      <Choice label={t("Show")} options={filters.map(([id, label]) => [id, t(label)])} value={filter} onChange={setFilter} />
      <Input label={t("Find resources")} value={query} onChange={setQuery} />
    </div>
    <Button size="small" variant="secondary" className="self-start" onClick={() => {
      setReportError(""); setSubjectError(""); setRefresh(value => value + 1);
    }}>{t("Refresh permissions")}</Button>
    {(subjectError || reportError) && <p className="notice" role="alert">{errorText(subjectError || reportError)}</p>}
    {current?.role && <p className="text-body-regular text-text-secondary">
      Role: {current.role}. {current.role === "viewer" ? "Viewers can use saved dashboards with both collection and source access."
        : "Dashboard cards require access to both the collection and the source."}
    </p>}
    {rows ? <ChartTable translateColumns name={t("Effective permissions")} result={{ columns: ["Resource", "Type", "Access", "Granted through"],
      rows: rows.map(row => ({ Resource: row.name, Type: t(row.type), Access: t(row.allowed ? "Granted" : "No access"),
        "Granted through": grantLabel(row) })) }} />
      : !subjectError && !reportError && <p role="status">{t(data && !id ? "No accounts or groups in this scope." : "Loading permissions\u2026")}</p>}
  </section>;
}
