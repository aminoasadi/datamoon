import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Table, TableHeader, TableColumn, TableBody, TableRow, TableCell } from "@/components/base/table/table";

export function ErroringQuestions({ request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [rows, setRows] = useState(null);
  const [showResolved, setShowResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    request("admin/erroring-questions").then(result => { if (active) setRows(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request]);

  async function refresh(questionId) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (questionId) {
        const { reason } = await request("admin/erroring-questions/retry", { questionId });
        setStatus(reason ? t("Retry failed: {reason}.", { reason: errorText(reason) }) : "Retry succeeded.");
      }
      setRows(await request("admin/erroring-questions"));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <p className="text-body-regular text-text-secondary">{t("Tracks failed executions from dashboards. Retries run with the saved question’s default filters.")}</p>
    <div className="row-between">
      <Checkbox isSelected={showResolved} onChange={setShowResolved}>{t("Include resolved questions")}</Checkbox>
      <Button size="small" variant="secondary" disabled={busy} onClick={() => refresh()}>{t("Refresh errors")}</Button>
    </div>
    {status && <p role="status" className="notice">{t(status)}</p>}
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {!rows ? !error && <p role="status">{t("Loading question status…")}</p> :
      <Table aria-label={t("Question execution errors")} containerClassName="max-h-[580px] overflow-auto">
        <TableHeader>
          <TableColumn isRowHeader>{t("Question")}</TableColumn><TableColumn>{t("Collection")}</TableColumn><TableColumn>{t("Source")}</TableColumn>
          <TableColumn>{t("Latest result")}</TableColumn><TableColumn>{t("Failures")}</TableColumn><TableColumn>{t("Last checked")}</TableColumn><TableColumn>{t("Action")}</TableColumn>
        </TableHeader>
        <TableBody renderEmptyState={() => t("No question errors to show.")}>
          {rows.filter(row => showResolved || row.reason).map(row => <TableRow key={row.id} id={row.id}>
            <TableCell>{row.name}</TableCell><TableCell>{row.collection}</TableCell><TableCell>{row.source}</TableCell>
            <TableCell>{row.reason ? errorText(row.reason) : t("Resolved")}</TableCell><TableCell>{row.failureCount}</TableCell>
            <TableCell>{formatTime(row.checkedAt)}</TableCell>
            <TableCell><Button size="small" variant="secondary" disabled={busy} onClick={() => refresh(row.id)}>{t("Retry")}</Button></TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
  </section>;
}
