import { WorkspaceToolbar } from "./workspace-toolbar";
import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { ChartTable } from "./chart-table";
import { Modal, ModalHeader, ModalFooter } from "@/components/base/modal/modal";
import { Choice } from "./choice";

const types = [["transform", "Data transform"], ["metadata", "Metadata sync"], ["alert", "Query alert"], ["dashboard", "Dashboard email"]];
const labels = new Map(types);

export function Jobs({ request, alertsOnly = false, modelsOnly = false }) {
  const { t, errorText } = useWorkspaceLanguage();
  const time = useWorkspaceTime();
  const [data, setData] = useState(null);
  const [kind, setKind] = useState(alertsOnly ? "alert" : "all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [action, setAction] = useState(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      setLoading(true);
      try {
        const response = await request(`admin/jobs?view=${modelsOnly ? "model" : alertsOnly ? "alert" : "all"}`);
        if (active) { setData(response); setError(""); }
      } catch (error) {
        if (active) setError(error.message);
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(load, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [request, reload, modelsOnly, alertsOnly]);

  function confirm(job, command, label) {
    setAction({ job, command, label });
    setStatus("");
    setActionError("");
  }

  async function runAction() {
    const { job, command } = action;
    setActing(true);
    setActionError("");
    try {
      if (job.kind === "metadata") await request(`admin/sources/${job.id}/sync`, {});
      else if (job.kind === "transform") await request("admin/transforms/run", { id: job.id });
      else await request("email-schedules/state", { scheduleId: job.id, action: command });
      setAction(null);
      setStatus(command === "pause" ? "Schedule paused." : command === "resume" ? "Schedule resumed."
        : job.kind === "metadata" ? "Sync attempt complete." : "Run queued.");
      setReload(value => value + 1);
    } catch (error) { setActionError(error.message); }
    finally { setActing(false); }
  }

  const selected = records => records.filter(record => modelsOnly ? Boolean(record.model) : kind === "all" || record.kind === kind);
  return <>
    <WorkspaceToolbar label={t("Job controls")} actions={
      <Button variant="secondary" disabled={loading} onClick={() => setReload(value => value + 1)}>{t("Refresh jobs")}</Button>}>
      {!alertsOnly && !modelsOnly && <Choice label={t("Job type")} options={[["all", t("All jobs")], ...types]} value={kind} onChange={setKind} />}
    </WorkspaceToolbar>
    {status && <p role="status">{t(status)}</p>}
    {error && <p role="alert" className="notice text-body-regular">{errorText(error)}</p>}
    {!data ? !error && <p role="status">{t("Loading jobs…")}</p> : <>
      <section className="panel">
        <h2 className="text-headline-medium">{t(modelsOnly ? "Model materializations" : alertsOnly ? "Alert schedules" : "Scheduled jobs")}</h2>
        <ChartTable translateColumns name={t("Scheduled jobs")} result={{ columns: ["Job", ...(modelsOnly ? ["Model", "Last materialized"] : ["Type", "Collection", "Recipient"]), "State", "Next run", "Last run", "Outcome", "Actions"],
          rows: selected(data.jobs).map(job => ({
            job, Job: job.label, Model: job.model, "Last materialized": time(job.lastSuccess), Type: labels.get(job.kind), Collection: job.collection, Recipient: job.recipient,
            State: job.queued ? "Queued" : job.enabled ? "Enabled" : job.kind === "transform" ? "Manual only" : "Paused",
            "Next run": job.enabled ? time(job.nextRun) : "—", "Last run": time(job.lastRun), Outcome: job.status ?? "—",
          })) }} renderCell={(row, column) => {
            if (column !== "Actions") return;
            const job = row.job;
            const email = ["alert", "dashboard"].includes(job.kind);
            return <div className="flex gap-2">
              <Button size="small" variant="secondary" disabled={job.queued || (email && !job.enabled)}
                onClick={() => confirm(job, "run", email ? "Queue email run" : "Run now")}>{t(email ? "Queue email run" : "Run now")}</Button>
              {email && <Button size="small" variant="secondary"
                onClick={() => confirm(job, job.enabled ? "pause" : "resume", job.enabled ? "Pause" : "Resume")}>{t(job.enabled ? "Pause" : "Resume")}</Button>}
            </div>;
          }} />
      </section>
      <section className="panel">
        <h2 className="text-headline-medium">{t("Recent runs")}</h2>
        <ChartTable translateColumns name={t("Recent runs")} result={{ columns: ["Job", modelsOnly ? "Model" : "Type", "Trigger", "Outcome", "Finished", "Duration"],
          rows: selected(data.history).map(run => ({
            Job: run.label, Model: run.model, Type: labels.get(run.kind), Trigger: run.trigger === "manual" ? "Manual" : "Scheduled",
            Outcome: run.status, Finished: time(run.finishedAt),
            Duration: `${Math.max(0, new Date(run.finishedAt) - new Date(run.startedAt))} ms`,
          })) }} />
      </section>
    </>}
    {action && <Modal isOpen onOpenChange={open => { if (!open && !acting) setAction(null); }}>
      <ModalHeader title={t(action.label)} description={action.command === "run" && action.job.recipient
        ? `This run can email ${action.job.recipient}.` : action.job.label} />
      {actionError && <p role="alert" className="notice">{errorText(actionError)}</p>}
      <ModalFooter>
        <Button variant="secondary" disabled={acting} onClick={() => setAction(null)}>{t("Cancel")}</Button>
        <Button disabled={acting} onClick={runAction}>{t("Confirm")}</Button>
      </ModalFooter>
    </Modal>}
  </>;
}
