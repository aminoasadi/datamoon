import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Choice } from "./choice";

const operators = [["gt", "Greater than"], ["gte", "At least"], ["lt", "Less than"], ["lte", "At most"]];
const initial = { kind: "dashboard", recipientId: "", questionId: "", metric: "", comparison: "gt", threshold: "", minutes: "1440", firstRun: "", channel: "", attachment: "none", useCurrentFilters: true, relativeRange: "custom", start: "", end: "", category: "" };

export function EmailSchedules({ collectionId, dashboardId, appliedFilters, questions, request, onClose }) {
  const { t, errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [form, setForm] = useState(initial);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const change = patch => setForm(current => ({ ...current, ...patch }));
  const endpoint = `email-schedules/${collectionId}${dashboardId ? `?dashboardId=${dashboardId}` : ""}`;
  const load = () => request(endpoint);
  useEffect(() => {
    let active = true;
    function check() {
      request(endpoint).then(value => { if (active) setData(value); })
        .catch(error => { if (active) setError(error.message); });
    }
    check();
    const timer = setInterval(check, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [endpoint, request]);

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
  const channels = [["email", t("Email")], ["slack", "Slack"]].filter(([id]) => data?.channels?.[id] && (!isAlert || id === "email"));
  const channel = channels.some(([id]) => id === form.channel) ? form.channel : channels[0]?.[0];
  const withoutScope = ({ collectionId, dashboardId, ...filters }) => filters;
  const filters = isAlert ? {} : form.useCurrentFilters && appliedFilters ? withoutScope(appliedFilters) : {
    relativeRange: form.relativeRange,
    start: form.relativeRange === "custom" ? form.start || null : null,
    end: form.relativeRange === "custom" ? form.end || null : null,
    category: form.category || null,
  };
  const invalidDates = filters.relativeRange === "custom" && filters.start && filters.end && filters.start > filters.end;
  const minutes = Number(form.minutes);
  const ready = !invalidDates && channel && form.recipientId && Number.isInteger(minutes) && minutes >= 1 && minutes <= 43200 &&
    (!isAlert || (form.questionId && form.metric.trim() && form.threshold.trim() && Number.isFinite(Number(form.threshold))));
  function save(event) {
    event.preventDefault();
    if (!ready || busy) return;
    perform(async () => {
      await request("email-schedules", {
        kind: form.kind, collectionId, dashboardId, channel, filters,
        attachment: !isAlert && channel === "email" ? form.attachment : "none", recipientId: Number(form.recipientId), minutes,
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
      <ModalHeader title={t("Scheduled reports")} description={t("Schedule a filtered dashboard report or a query alert.")} />
      <ModalBody>
        <div className="flex flex-col gap-4">
          {data?.schedules.map(schedule => <div className="question-row" key={schedule.id}>
            <div>
              <p className="text-body-medium">{schedule.kind === "alert" ? questionNames.get(schedule.questionId) ?? "Query alert" : t(schedule.channel === "slack" ? "Dashboard report to Slack" : "Dashboard email")}</p>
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
            <Choice label={t("Schedule type")} value={form.kind} options={[["dashboard", t("Dashboard report")],
              ...(!dashboardId && data?.channels?.email ? [["alert", t("Query alert")]] : [])]}
              disabled={busy} onChange={kind => change({ kind })} />
            {!isAlert && <Choice label={t("Delivery channel")} value={channel} options={channels} disabled={busy || !data}
              onChange={channel => change({ channel })} />}
            <Choice label={t(channel === "slack" ? "Run as account" : "Recipient")} value={form.recipientId} disabled={busy || !data}
              options={(data?.recipients ?? []).map(user => [String(user.id), user.email])}
              onChange={recipientId => change({ recipientId })} />
            <Input label="Repeat every (minutes)" type="number" min={1} max={43200}
              value={form.minutes} onChange={minutes => change({ minutes })} isDisabled={busy} />
            <Input label="First run (local time)" type="datetime-local" value={form.firstRun}
              onChange={firstRun => change({ firstRun })} isDisabled={busy} hint="Leave blank to start after one interval." />
            {!isAlert && channel === "email" && <Choice label={t("Attachment")} value={form.attachment}
              options={[["none", t("No attachment")], ["csv", "CSV"], ["xlsx", "Excel"]]} disabled={busy}
              onChange={attachment => change({ attachment })} />}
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
          {!isAlert && <Checkbox isSelected={form.useCurrentFilters} isDisabled={busy || !appliedFilters}
            onChange={useCurrentFilters => change({ useCurrentFilters })}>{t("Use the dashboard’s currently applied filters")}</Checkbox>}
          {!isAlert && (!form.useCurrentFilters || !appliedFilters) && <div className="form-grid">
            <Choice label={t("Date range")} value={form.relativeRange} disabled={busy}
              options={[["custom", t("Custom dates")], ["last7", t("Last 7 days")], ["last30", t("Last 30 days")], ["last90", t("Last 90 days")]]}
              onChange={relativeRange => change({ relativeRange })} />
            {form.relativeRange === "custom" && <>
              <Input type="date" label={t("Start date")} value={form.start} isDisabled={busy} onChange={start => change({ start })} />
              <Input type="date" label={t("End date")} value={form.end} isDisabled={busy} onChange={end => change({ end })} />
            </>}
            <Input label={t("Category")} value={form.category} maxLength={500} isDisabled={busy} onChange={category => change({ category })} />
          </div>}
          {invalidDates && <p role="alert">{errorText("Start date must be on or before end date.")}</p>}
          {!isAlert && channel === "slack" && <p className="text-caption-1-regular text-text-secondary">
            {t("The configured Slack channel receives chart summaries using the selected account’s access.")}</p>}
          {isAlert && <p className="text-caption-1-regular text-text-secondary">An alert sends once when any returned row meets the condition. It re-arms after a check no longer matches.</p>}
          {notice && <p role="status" className="text-body-regular">{notice}</p>}
          {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
        <Button type="submit" disabled={!ready || busy}>{t("Save schedule")}</Button>
      </ModalFooter>
    </form>
  </Modal>;
}
