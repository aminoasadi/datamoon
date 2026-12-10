import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { ChartTable } from "./chart-table";

export function PermissionReview({ request, endpoint, draft, onClose, onSaved }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    request(endpoint, { ...draft, preview: true }).then(result => {
      if (active) setReport(result);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request, endpoint, draft, refresh]);

  async function save() {
    if (!report || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request(endpoint, { ...draft, reviewToken: report.reviewToken });
      onClose();
      onSaved(result);
    } catch (error) {
      setReport(null);
      setError(error.message);
      setBusy(false);
    }
  }

  const changes = report?.changes;
  const gains = changes?.filter(change => change.granted).length;
  return <Modal isOpen size="xl" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <ModalHeader title={t("Review access changes")} description={t("Check which people gain or lose access before saving.")} />
    <ModalBody>
      {error && <p className="notice" role="alert">{errorText(error)}</p>}
      {!report && !error && <p role="status">{t("Checking effective permissions…")}</p>}
      {changes && (changes.length ? <>
        <p className="text-body-medium">{gains} granted · {changes.length - gains} revoked</p>
        <ChartTable translateColumns name={t("Changes to effective access")} result={{ columns: ["User", "Type", "Resource", "Change"],
          rows: changes.map(row => ({
            User: `${row.name} · ${row.email}`, Type: row.type, Resource: row.resource, Change: t(row.granted ? "Gains access" : "Loses access"),
          })) }} />
      </> : <p role="status">{t("No effective access changes. Existing direct grants, other groups, and administrator access are included in this check.")}</p>)}
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" disabled={busy} onClick={onClose}>{t("Back to editing")}</Button>
      {error && <Button variant="secondary" onClick={() => { setError(""); setRefresh(value => value + 1); }}>{t("Refresh preview")}</Button>}
      <Button disabled={!report || busy} onClick={save}>{t(busy ? "Saving\u2026" : "Confirm and save")}</Button>
    </ModalFooter>
  </Modal>;
}
