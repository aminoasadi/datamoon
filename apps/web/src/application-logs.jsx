import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

const levels = [["all", "All levels"], ["warning", "Warning (4xx)"], ["error", "Error (5xx)"]];
const windows = [["1", "Last hour"], ["24", "Last 24 hours"], ["168", "Last 7 days"]];

export function ApplicationLogs({ request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [level, setLevel] = useState("all");
  const [hours, setHours] = useState("24");
  const [requestId, setRequestId] = useState("");
  const [query, setQuery] = useState({ params: "level=all&hours=24" });
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request(`admin/application-logs?${query.params}`).then(result => { if (active) setRows(result); })
      .catch(error => { if (active) { setRows([]); setError(error.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, query]);

  function search(event) {
    event.preventDefault();
    const params = new URLSearchParams({ level, hours });
    if (requestId.trim()) params.set("requestId", requestId.trim());
    setQuery({ params: params.toString() });
  }

  return <section className="panel">
    <form onSubmit={search} className="flex flex-wrap items-end gap-3" aria-label={t("Log filters")}>
      <Choice label={t("Level")} value={level} options={levels.map(([id, label]) => [id, t(label)])} onChange={setLevel} />
      <Choice label={t("Time range")} value={hours} options={windows.map(([id, label]) => [id, t(label)])} onChange={setHours} />
      <Input label={t("Request ID")} value={requestId} onChange={setRequestId} maxLength={36} />
      <Button type="submit" variant="secondary" disabled={loading}>{t("Search logs")}</Button>
    </form>
    <p className="text-caption-1-regular text-text-secondary">{t("Failed API requests are retained for seven days. Search returns up to 200 events.")}</p>
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {loading ? <p role="status">{t("Loading logs…")}</p> : <ChartTable translateColumns name={t("Application logs")}
      result={{ columns: ["Time", "Level", "Status", "Method", "Route", "Request ID"], rows: rows.map(row => ({
        Time: formatTime(row.time), Level: t(row.level), Status: row.status,
        Method: row.method, Route: row.route, "Request ID": row.requestId,
      })) }} />}
  </section>;
}
