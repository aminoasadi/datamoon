import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";

const operators = [["gt", "Greater than"], ["gte", "At least"], ["lt", "Less than"], ["lte", "At most"]];
const initial = { kind: "dashboard", recipientId: "", questionId: "", metric: "", comparison: "gt", threshold: "", minutes: "1440", firstRun: "" };

export function EmailSchedules({ collectionId, questions, request, onClose }) {
  const { errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [form, setForm] = useState(initial);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const change = patch => setForm(current => ({ ...current, ...patch }));
  const load = () => request(`email-schedules/${collectionId}`);
  useEffect(() => {
    let active = true;
    function check() {
      request(`email-schedules/${collectionId}`).then(value => { if (active) setData(value); })
        .catch(error => { if (active) setError(error.message); });
    }
    check();
    const timer = setInterval(check, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [collectionId, request]);

  async function perform(work) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setData(await load());
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const isAlert = form.kind === "alert";
  const minutes = Number(form.minutes);
  const ready = form.recipientId && Number.isInteger(minutes) && minutes >= 1 && minutes <= 43200 &&
    (!isAlert || (form.questionId && form.metric.trim() && form.threshold.trim() && Number.isFinite(Number(form.threshold))));
  function save(event) {
    event.preventDefault();
    if (!ready || busy) return;
    perform(async () => {
      await request("email-schedules", {
        kind: form.kind, collectionId, recipientId: Number(form.recipientId), minutes,
        firstRun: form.firstRun ? new Date(form.firstRun).toISOString() : null,
        ...(isAlert ? { questionId: Number(form.questionId), metric: form.metric.trim(),
          comparison: form.comparison, threshold: Number(form.threshold) } : {}),
      });
      setNotice("Schedule saved.");
    });
  }

  function action(scheduleId, action) {
    perform(async () => {
      await request("email-schedules/state", { scheduleId, action });
      setNotice(action === "run" ? "Run queued." : action === "pause" ? "Schedule paused." : "Schedule resumed.");
    });
  }

  const recipientNames = new Map((data?.recipients ?? []).map(user => [user.id, user.email]));
  const questionNames = new Map(questions.map(question => [question.id, question.name]));
  return <Modal isOpen size="lg" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form onSubmit={save}>
      <ModalHeader title="Email and alerts" description="Send a dashboard summary or check a saved question on a schedule." />
      <ModalBody>
        <div className="flex flex-col gap-4">
          {data?.schedules.map(schedule => <div className="question-row" key={schedule.id}>
            <div>
              <p className="text-body-medium">{schedule.kind === "alert" ? questionNames.get(schedule.questionId) ?? "Query alert" : "Dashboard email"}</p>
              <p className="text-caption-1-regular text-text-secondary">
                {recipientNames.get(schedule.recipientId) ?? "Recipient unavailable"} · Every {schedule.minutes} min
              </p>
              <p className="text-caption-1-regular text-text-secondary">
                {schedule.enabled ? `Next run ${formatTime(schedule.nextRun)}` : "Paused"}
                {schedule.lastStatus ? ` · ${schedule.lastStatus}` : ""}
                {schedule.lastSent ? ` · Last sent ${formatTime(schedule.lastSent)}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="small" variant="secondary" disabled={busy || !schedule.enabled}
                onClick={() => action(schedule.id, "run")}>Run now</Button>
              <Button type="button" size="small" variant="secondary" disabled={busy}
                onClick={() => action(schedule.id, schedule.enabled ? "pause" : "resume")}>{schedule.enabled ? "Pause" : "Resume"}</Button>
            </div>
          </div>)}
          <div className="form-grid">
            <Choice label="Schedule type" value={form.kind} options={[["dashboard", "Dashboard email"], ["alert", "Query alert"]]}
              disabled={busy} onChange={kind => change({ kind })} />
            <Choice label="Recipient" value={form.recipientId} disabled={busy || !data}
              options={(data?.recipients ?? []).map(user => [String(user.id), user.email])}
              onChange={recipientId => change({ recipientId })} />
            <Input label="Repeat every (minutes)" type="number" min={1} max={43200}
              value={form.minutes} onChange={minutes => change({ minutes })} isDisabled={busy} />
            <Input label="First run (local time)" type="datetime-local" value={form.firstRun}
              onChange={firstRun => change({ firstRun })} isDisabled={busy} hint="Leave blank to start after one interval." />
            {isAlert && <>
              <Choice label="Saved question" value={form.questionId}
                options={questions.map(question => [String(question.id), question.name])}
                disabled={busy} onChange={questionId => change({ questionId })} />
              <Input label="Numeric result column" value={form.metric} onChange={metric => change({ metric })}
                isDisabled={busy} hint="Enter the exact column name or SQL alias." />
              <Choice label="Condition" value={form.comparison} options={operators}
                disabled={busy} onChange={comparison => change({ comparison })} />
              <Input label="Threshold" type="number" step="any" value={form.threshold}
                onChange={threshold => change({ threshold })} isDisabled={busy} />
            </>}
          </div>
          {isAlert && <p className="text-caption-1-regular text-text-secondary">An alert sends once when any returned row meets the condition. It re-arms after a check no longer matches.</p>}
          {notice && <p role="status" className="text-body-regular">{notice}</p>}
          {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
        <Button type="submit" disabled={!ready || busy}>Save schedule</Button>
      </ModalFooter>
    </form>
  </Modal>;
}
