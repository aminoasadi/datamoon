import { useWorkspaceTime } from "./workspace-time";
import React, { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Choice } from "./choice";
import { Button } from "@/components/base/buttons/button";
import { loadGoogleWorkbook } from "./google-workbook.mjs";

export function SheetRefresh({ collectionId, request, googleReturn, busy, onRefresh, perform, setStatus }) {
  const formatTime = useWorkspaceTime();
  const [binding, setBinding] = useState(null);
  const [interval, setIntervalChoice] = useState("");
  const statusRef = useRef(null);
  const refreshView = useRef(onRefresh);
  useEffect(() => { refreshView.current = onRefresh; }, [onRefresh]);
  const [reconnect, setReconnect] = useState(false);
  const endpoint = `guided/sheets-refresh/${collectionId}`;
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await request(endpoint);
        if (!active) return;
        const previous = statusRef.current;
        statusRef.current = result?.refreshedAt ?? null;
        setBinding(result);
        if (initialized && result?.refreshedAt && previous !== result.refreshedAt) {
          await refreshView.current();
        }
        if (!initialized) {
          setIntervalChoice(String(result?.intervalMinutes ?? 60));
          initialized = true;
        }
      } catch { /* The manual refresh action surfaces errors from the source. */ }
    }
    let initialized = false;
    void load();
    const timer = setInterval(load, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [endpoint, request]);

  if (!binding) return null;
  async function refresh() {
    setReconnect(false);
    const { origin } = binding;
    let file;
    try { file = await loadGoogleWorkbook(origin); }
    catch (error) {
      if (origin.kind === "private" && error.status === 409) setReconnect(true);
      throw error;
    }
    const { openWorkbook, worksheetCsv } = await import("./simple-excel");
    const workbook = await openWorkbook(file);
    const worksheet = workbook.getWorksheet(origin.worksheet);
    if (!worksheet) throw Error(`Worksheet "${origin.worksheet}" is missing or was renamed.`);
    const csv = worksheetCsv(worksheet, origin.headerRow);
    const response = await fetch(`/api/${endpoint}`, { method: "POST", headers: { "Content-Type": "text/csv" }, body: csv });
    if (response.status === 401) window.dispatchEvent(new Event("datamoon:session-ended"));
    const result = await response.json();
    if (!response.ok) throw Error(result.message);
    statusRef.current = result.refreshedAt;
    setBinding(current => ({ ...current, refreshedAt: result.refreshedAt }));
    await onRefresh();
    setStatus(`Google Sheets refreshed · ${result.rowCount.toLocaleString()} rows.`);
  }

  function saveSchedule(minutes) {
    perform(async () => {
      setBinding(await request(endpoint + "/schedule", { minutes }));
      setStatus(minutes ? "Automatic refresh scheduled." : "Automatic refresh paused.");
    });
  }

  return <div className="flex flex-wrap items-center gap-2">
    <Button variant="secondary" size="small" leadingIcon={RefreshCw} disabled={busy} onClick={() => perform(refresh)}>Refresh Google Sheets</Button>
    {binding.refreshedAt && <span className="text-caption-1-regular text-text-secondary">Last refreshed {formatTime(binding.refreshedAt)}</span>}
    {reconnect && <Button size="small" variant="secondary" disabled={busy} onClick={() => perform(async () => {
      const { url } = await request("guided/google-account/start", { collectionId });
      window.location.assign(url);
    })}>Reconnect Google account</Button>}
    <details className="builder-advanced">
      <summary>Automatic refresh</summary>
      <div className="flex flex-col gap-2 pb-3">
        {binding.origin.kind === "private" && (!binding.scheduledAuthorized || binding.lastError) ? <Button size="small" variant="secondary"
          disabled={busy} onClick={() => perform(async () => {
            const { url } = await request("guided/google-account/start", { collectionId, scheduled: true });
            window.location.assign(url);
          })}>Authorize automatic refresh</Button> : <>
          <Choice label="Refresh every" value={interval} options={[["5", "5 minutes"], ["15", "15 minutes"], ["60", "Hour"],
            ["360", "6 hours"], ["1440", "Day"], ["10080", "Week"]]} onChange={setIntervalChoice} disabled={busy} />
          <Button size="small" disabled={busy || !interval} onClick={() => saveSchedule(Number(interval))}>Save refresh schedule</Button>
        </>}
        {binding.intervalMinutes && <Button size="small" variant="secondary" disabled={busy} onClick={() => saveSchedule(null)}>Pause automatic refresh</Button>}
        {binding.nextRun && <p className="text-caption-1-regular text-text-secondary">Next run {formatTime(binding.nextRun)}</p>}
        {binding.lastError && <p className="notice" role="status">{binding.lastError}</p>}
      </div>
    </details>
    {googleReturn === "refresh" && !binding.refreshedAt && <p role="status">Google connected. Refresh to update the dashboard.</p>}
    {googleReturn === "refresh-failed" && <p role="status">Google connection was cancelled or failed.</p>}
  </div>;
}
