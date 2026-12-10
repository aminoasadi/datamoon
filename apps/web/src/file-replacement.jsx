import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";
import { jsonToCsv } from "./simple-json.mjs";

const limit = 5 * 1024 * 1024;

export function FileReplacement({ collectionId, request, busy, onRefresh, setStatus }) {
  const { errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [binding, setBinding] = useState(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [workbook, setWorkbook] = useState(null);
  const [worksheet, setWorksheet] = useState("");
  const [header, setHeader] = useState("1");
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `guided/file-replacement/${collectionId}`;

  useEffect(() => {
    let active = true;
    request(endpoint).then(value => { if (active) setBinding(value); }).catch(() => {});
    return () => { active = false; };
  }, [endpoint, request]);

  async function work(task) {
    setPending(true);
    setError("");
    try { await task(); }
    catch (err) { setError(err.message); }
    finally { setPending(false); }
  }

  async function send(path, csv) {
    const response = await fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "text/csv" }, body: csv });
    if (response.status === 401) window.dispatchEvent(new Event("datamoon:session-ended"));
    const result = await response.json();
    if (!response.ok) throw Error(result.message);
    return result;
  }

  async function preview(csv) {
    setReview({ csv, profile: await send("guided/file-preview", csv) });
  }

  function pick(selected) {
    void work(async () => {
      setFile(selected);
      setWorkbook(null);
      setReview(null);
      if (/\.xlsx$/i.test(selected.name)) {
        const { openWorkbook } = await import("./simple-excel");
        const book = await openWorkbook(selected);
        setWorkbook(book);
        setWorksheet(String(book.worksheets[0].id));
        setHeader("1");
      } else {
        await preview(/\.json$/i.test(selected.name) ? jsonToCsv(await selected.text()) : selected);
      }
    });
  }

  function reviewSheet() {
    void work(async () => {
      setReview(null);
      const { worksheetCsv } = await import("./simple-excel");
      await preview(worksheetCsv(workbook.getWorksheet(Number(worksheet)), Number(header)));
    });
  }

  function replace() {
    void work(async () => {
      const result = await send(endpoint, review.csv);
      setBinding({ refreshedAt: result.refreshedAt });
      setOpen(false);
      await onRefresh();
      setStatus(`Dashboard data replaced · ${result.rowCount.toLocaleString()} rows.`);
    });
  }

  if (!binding) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <Button size="small" variant="secondary" disabled={busy} onClick={() => {
      setFile(null); setWorkbook(null); setReview(null); setError(""); setOpen(true);
    }}>Replace file</Button>
    {binding.refreshedAt && <p className="text-caption-1-regular text-text-secondary">Last replaced {formatTime(binding.refreshedAt)}</p>}
    <Modal isOpen={open} size="lg" isDismissable={!pending} isKeyboardDismissDisabled={pending}
      onOpenChange={value => { if (!value && !pending) setOpen(false); }}>
      <ModalHeader title="Replace dashboard file" description="Choose a new CSV, Excel, or JSON file with the same columns." />
      <ModalBody>
        <div className="flex flex-col gap-4">
          <FileUpload allowedExtensions={["csv", "xlsx", "json"]} maxBytes={limit} disabled={pending} onFileSelect={pick} />
          {file && <p className="text-caption-1-medium break-all">{file.name} · {formatFileSize(file.size)}</p>}
          {workbook && <div className="form-grid">
            <Choice label="Worksheet" value={worksheet} options={workbook.worksheets.map(sheet => [String(sheet.id), sheet.name])}
              onChange={value => { setWorksheet(value); setReview(null); }} disabled={pending} />
            <Input label="Header row" type="number" min={1} value={header}
              onChange={value => { setHeader(value); setReview(null); }} isDisabled={pending} />
            <Button size="small" variant="secondary" disabled={pending || !worksheet || !/^\d+$/.test(header)}
              onClick={reviewSheet}>Review worksheet</Button>
          </div>}
          {review && <ChartTable name="Replacement preview" result={{
            columns: review.profile.columns.map(column => column.name),
            rows: review.profile.rows.map(row => Object.fromEntries(row.map((value, i) => [review.profile.columns[i].name, value]))),
          }} />}
          {error && <p role="alert" className="notice">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
        <Button disabled={pending || !review} onClick={replace}>Replace dashboard data</Button>
      </ModalFooter>
    </Modal>
  </div>;
}
