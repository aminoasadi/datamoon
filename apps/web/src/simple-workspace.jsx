import React, { useEffect, useState } from "react";
import { LanguageButton, useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";
import { dashboardTemplates, dashboardTemplateSample, templateDefaults } from "./dashboard-templates.mjs";
import { loadGoogleWorkbook } from "./google-workbook.mjs";
import { jsonToCsv } from "./simple-json.mjs";
import { ChartTable } from "./chart-table";

const limit = 5 * 1024 * 1024;

export function WorkspaceIntro({ onChoose, busy, error }) {
  const { t, errorText } = useWorkspaceLanguage();
  return <main className="sign-in brand-entry brand-grid">
    <section className="panel w-full max-w-[720px]" aria-labelledby="mode-title">
      <div className="row-between">
        <img src="/datamoon-logo.svg" width={56} height={56} alt="DataMoon" />
        <LanguageButton />
      </div>
      <h1 id="mode-title" className="text-title-1-medium">{t("How would you like to start?")}</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="panel"><h2 className="text-headline-medium">{t("Start with a file")}</h2>
          <p>{t("Bring a spreadsheet, pick what you want to learn, and build a dashboard without SQL.")}</p>
          <Button className="mt-auto w-full" disabled={busy} onClick={() => onChoose("simple")}>{t("Use Simple mode")}</Button>
        </div>
        <div className="panel"><h2 className="text-headline-medium">{t("Use advanced tools")}</h2>
          <p>{t("Work with databases, SQL, the Visual Builder, and Data Studio.")}</p>
          <Button className="mt-auto w-full" disabled={busy} onClick={() => onChoose("advanced")}>{t("Use Advanced mode")}</Button>
        </div>
      </div>
      {error && <p role="alert" className="notice">{errorText(error)}</p>}
    </section>
  </main>;
}

const questions = [
  ["total", "What is the overall number?"],
  ["trend", "How does it change over time?"],
  ["comparison", "How do categories compare?"],
  ["table", "Show the data as a table"],
];

async function sendCsv(path, data) {
  const response = await fetch(`/api/${path}`, {
    method: "POST", headers: { "Content-Type": "text/csv" }, body: data,
  });
  const payload = await response.json();
  if (!response.ok) throw Error(payload.message);
  return payload;
}

export function SimpleWorkspace({ open, googleReturn, privateFiles, onClose, request, onDashboard, onAsk, Chart }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [templateId, setTemplateId] = useState("blank");
  const template = dashboardTemplates.find(item => item.id === templateId) ?? dashboardTemplates[0];
  const sampleName = `sample-${template.id}.csv`;
  const sampleCsv = dashboardTemplateSample(template.id);
  const [inputMode, setInputMode] = useState(googleReturn ? "sheets" : "file");
  const [google, setGoogle] = useState(null);
  const [files, setFiles] = useState([]);
  const [nextPage, setNextPage] = useState(null);
  const [activeFile, setActiveFile] = useState("");
  const [sheetLink, setSheetLink] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [csv, setCsv] = useState(null);
  const [profile, setProfile] = useState(null);
  const [textColumns, setTextColumns] = useState([]);
  const [dataset, setDataset] = useState(null);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [calculation, setCalculation] = useState("count");
  const [grain, setGrain] = useState("month");
  const [cards, setCards] = useState([]);
  const [preview, setPreview] = useState(null);
  const [workbookOrigin, setWorkbookOrigin] = useState(null);
  const [workbook, setWorkbook] = useState(null);
  const [sheet, setSheet] = useState("");
  const [headerRow, setHeaderRow] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(googleReturn === "failed" ? "Google account connection failed or was cancelled." : "");

  useEffect(() => {
    if (!open || inputMode !== "sheets") return;
    let active = true;
    request("guided/google-account").then(async state => {
      if (!active) return;
      setGoogle(state);
      if (state.connected) {
        const result = await request("guided/google-account/files");
        if (active) { setFiles(result.files); setNextPage(result.nextPageToken); }
      }
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [open, inputMode, request]);

  async function work(task) {
    setBusy(true);
    setError("");
    try { await task(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function inspect(data) {
    const result = await sendCsv("guided/file-preview", data);
    setCsv(data);
    setTextColumns([]);
    setProfile(result);
    setDataset(null);
    setPreview(null);
  }

  function clearInput() {
    setWorkbook(null);
    setWorkbookOrigin(null);
    setProfile(null);
    setDataset(null);
    setCsv(null);
    setPreview(null);
    setSelectedFile(null);
  }

  async function loadWorkbook(file) {
    const { openWorkbook } = await import("./simple-excel");
    const book = await openWorkbook(file);
    setWorkbook(book);
    setSheet(String(book.worksheets[0].id));
    setHeaderRow("1");
  }

  function connectGoogleAccount() {
    void work(async () => {
      const { url } = await request("guided/google-account/start", {});
      window.location.assign(url);
    });
  }

  function disconnectGoogleAccount() {
    void work(async () => {
      setGoogle(await request("guided/google-account/disconnect", {}));
      setFiles([]);
      setActiveFile("");
      setNextPage(null);
      clearInput();
    });
  }

  function loadMoreFiles() {
    void work(async () => {
      const result = await request(`guided/google-account/files?${new URLSearchParams({ pageToken: nextPage })}`);
      setFiles(current => [...new Map([...current, ...result.files].map(file => [file.id, file])).values()]);
      setNextPage(result.nextPageToken);
    });
  }

  function openPrivateWorkbook() {
    void work(async () => {
      clearInput();
      const origin = { kind: "private", locator: activeFile };
      await loadWorkbook(await loadGoogleWorkbook(origin));
      setWorkbookOrigin(origin);
      setName((files.find(file => file.id === activeFile)?.name || "Google Sheets dashboard").slice(0, 120));
    });
  }

  function connectSheet() {
    void work(async () => {
      clearInput();
      const origin = { kind: "shared", locator: sheetLink };
      await loadWorkbook(await loadGoogleWorkbook(origin));
      setWorkbookOrigin(origin);
      setName("Google Sheets dashboard");
    });
  }

  function startFile(file) {
    if (!file) return;
    void work(async () => {
      if (file.size > limit) throw Error("Choose a file up to 5 MiB.");
      clearInput();
      setSelectedFile(file);
      setName(file.name.replace(/\.[^.]+$/, "").slice(0, 120));
      if (/\.xlsx$/i.test(file.name)) await loadWorkbook(file);
      else if (/\.csv$/i.test(file.name)) await inspect(file);
      else if (/\.json$/i.test(file.name)) await inspect(jsonToCsv(await file.text()));
      else throw Error("Choose a CSV, Excel (.xlsx), or JSON file.");
    });
  }

  function readSheet() {
    void work(async () => {
      const { worksheetCsv } = await import("./simple-excel");
      await inspect(worksheetCsv(workbook.getWorksheet(Number(sheet)), Number(headerRow)));
    });
  }

  function importData() {
    void work(async () => {
      const params = new URLSearchParams({ table: `guided_${crypto.randomUUID().replaceAll("-", "")}` });
      for (const column of textColumns) params.append("textColumn", column);
      if (privateFiles) params.delete("table");
      const result = await sendCsv(`${privateFiles ? "guided/files" : "csv/import"}?${params}`, csv);
      const columns = profile.columns.map(column => textColumns.includes(column.name) ? { ...column, type: "text" } : column);
      applyTemplate(template, columns);
      const sheetOrigin = workbookOrigin ? { ...workbookOrigin, worksheet: workbook.getWorksheet(Number(sheet)).name,
        headerRow: Number(headerRow) } : null;
      setDataset({ ...result, columns, sheetOrigin });
      setProfile(null);
    });
  }

  function applyTemplate(item, columns) {
    const defaults = templateDefaults(item, columns);
    setDate(defaults.date);
    setCategory(defaults.category);
    setAmount(defaults.amount);
    setCalculation(defaults.calculation);
    setGrain("month");
    setCards(defaults.cards);
    setPreview(null);
  }

  function selectTemplate(id) {
    setTemplateId(id);
    if (dataset) applyTemplate(dashboardTemplates.find(item => item.id === id) ?? dashboardTemplates[0], dataset.columns);
  }

  const currentCards = cards.filter(card => card === "trend" ? date : card === "comparison" ? category : true);
  const options = type => [["none", "None"], ...(profileColumns(type).map(column => [`field:${column.name}`, column.name]))];
  function profileColumns(type) {
    return (dataset?.columns ?? []).filter(column => column.type === type);
  }
  function change(update) {
    return value => { update(value); setPreview(null); };
  }
  function fieldValue(value) { return value ? `field:${value}` : "none"; }
  function fieldChoice(update) { return change(value => update(value === "none" ? "" : value.slice(6))); }
  async function analyze(draft) {
    await work(async () => {
      const result = await request("guided/analysis", { sourceId: dataset.sourceId, table: dataset.table, name: name.trim(),
        date, category, amount, calculation, grain, cards: currentCards, preview: draft, sheetOrigin: dataset.sheetOrigin });
      if (draft) setPreview(result.cards);
      else await onDashboard(result.collectionId);
    });
  }

  return <Modal isOpen={open} size="lg" isDismissable={!busy} isKeyboardDismissDisabled={busy}
    onOpenChange={isOpen => { if (!isOpen && !busy) onClose(); }}>
    <ModalHeader title={t("Add dashboard")} description={t(privateFiles ? "Try sample data or upload a file to create a private dashboard." : "Try sample data, upload a file, or connect Google Sheets.")} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        {error && <p role="alert" className="notice">{errorText(error)}</p>}
      <section className="panel">
        <Choice label={t("Dashboard template")} value={templateId}
          options={dashboardTemplates.map(item => [item.id, item.name])} onChange={selectTemplate} disabled={busy} />
        <p className="text-caption-1-regular text-text-secondary">{template.description}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("Template sample")}>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => {
            setInputMode("file");
            startFile(new File([sampleCsv], sampleName, { type: "text/csv" }));
          }}>{t("Try sample data")}</Button>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => {
            const link = document.createElement("a");
            link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(sampleCsv)}`;
            link.download = sampleName;
            link.click();
          }}>{t("Download sample CSV")}</Button>
        </div>
        <p className="text-caption-1-regular text-text-secondary">{t("To use your own data, keep the column headers and replace the sample rows.")}</p>
      </section>
      <section className="panel">
        <div className="row-between">
          <h2 className="text-headline-medium">{t("Bring your data")}</h2>
          {onAsk && <Button variant="secondary" disabled={busy} onClick={() => onAsk()}>{t("Open AI chat")}</Button>}
        </div>
        {!privateFiles && <div className="flex flex-wrap gap-2" role="group" aria-label={t("Data import method")}>
          {[["file", "Upload file"], ["sheets", "Google Sheets"]].map(([value, title]) =>
            <Button key={value} size="small" variant={inputMode === value ? "primary" : "secondary"}
              aria-pressed={inputMode === value} disabled={busy} onClick={() => {
                if (inputMode === value) return;
                clearInput(); setError(""); setInputMode(value);
              }}>{t(title)}</Button>)}
        </div>}
        {inputMode === "file" ? <>
          <FileUpload allowedExtensions={["csv", "xlsx", "json"]} maxBytes={limit} onFileSelect={startFile} disabled={busy} />
          {selectedFile && <p className="text-body-medium break-all" role="status">{selectedFile.name} · {formatFileSize(selectedFile.size)}</p>}
        </> : <>
          {google?.configured ? <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {google.connected
                ? <Button size="small" variant="secondary" onClick={disconnectGoogleAccount} disabled={busy}>{t("Disconnect Google")}</Button>
                : <Button size="small" variant="secondary" onClick={connectGoogleAccount} disabled={busy}>{t("Connect Google account")}</Button>}
              {google.connected && <Button size="small" variant="secondary" onClick={connectGoogleAccount} disabled={busy}>{t("Switch Google account")}</Button>}
            </div>
            {google.connected && <>
              <Choice label={t("Google Sheets spreadsheet")} value={activeFile} onChange={value => {
                clearInput(); setActiveFile(value);
              }} options={files.map(file => [file.id, file.name])} disabled={busy} />
              {!files.length && <p role="status">{t("No Google spreadsheets found.")}</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="small" variant="secondary" disabled={busy || !activeFile} onClick={openPrivateWorkbook}>{t("Open spreadsheet")}</Button>
                {nextPage && <Button size="small" variant="secondary" disabled={busy} onClick={loadMoreFiles}>{t("Load more spreadsheets")}</Button>}
              </div>
            </>}
          </div> : google && <p className="text-caption-1-regular text-text-secondary">{t("Private spreadsheets require Google OAuth to be configured on this server.")}</p>}
          <Input label={t("Google Sheets link")} type="url" placeholder="https://docs.google.com/spreadsheets/…" value={sheetLink}
            onChange={value => { if (workbook) clearInput(); setSheetLink(value); }} isDisabled={busy} maxLength={2000}
            hint={t("Use a shared link that allows viewing and downloading. DataMoon imports a copy of the selected worksheet.")} />
          <Button variant="secondary" className="self-start" disabled={busy || !sheetLink.trim()}
            onClick={connectSheet}>{t("Load worksheets")}</Button>
        </>}
        {workbook && <div className="form-grid">
          <Choice label={t("Worksheet")} value={sheet} options={workbook.worksheets.map(item => [String(item.id), item.name])} disabled={busy}
            onChange={value => { setSheet(value); setProfile(null); }} />
          <Input label={t("Header row")} type="number" min={1} value={headerRow} isDisabled={busy}
            onChange={value => { setHeaderRow(value); setProfile(null); }} />
          <Button variant="secondary" disabled={busy || !sheet || !/^\d+$/.test(headerRow)} onClick={readSheet}>{t("Review worksheet")}</Button>
        </div>}
      </section>
      {profile && <section className="panel">
        <h2 className="text-headline-medium">{t("Review your data")}</h2>
        <p>{profile.total} rows · {profile.columns.length} columns</p>
        <p>{profile.columns.map(column => `${column.name} (${column.type === "numeric" ? "number" : column.type})`).join(" · ")}</p>
        {profile.columns.some(column => column.type !== "text") && <details className="builder-advanced">
          <summary>{t("Keep selected columns as text")}</summary>
          {profile.columns.filter(column => column.type !== "text").map(column => <Checkbox key={column.name}
            isSelected={textColumns.includes(column.name)} isDisabled={busy} onChange={checked =>
              setTextColumns(current => checked ? [...current, column.name] : current.filter(item => item !== column.name))}>{column.name}</Checkbox>)}
        </details>}
        <ChartTable name={t("Imported file preview")} result={{ columns: profile.columns.map(column => column.name),
          rows: profile.rows.map(row => Object.fromEntries(row.map((value, index) => [profile.columns[index].name, value]))) }} />
        <Button className="self-start" disabled={busy} onClick={importData}>{t("Use this data")}</Button>
      </section>}
      {dataset && <section className="panel">
        <div className="row-between">
          <h2 className="text-headline-medium">{t("What do you want to learn?")}</h2>
          {onAsk && <Button variant="secondary" disabled={busy} onClick={() => onAsk(dataset)}>{t("Ask AI about this file")}</Button>}
        </div>
        <Input label={t("Dashboard name")} value={name} onChange={change(setName)} maxLength={120} isDisabled={busy} />
        <div className="form-grid">
          <Choice label={t("Calculate")} value={calculation} options={[["count", t("Count rows")], ["sum", t("Add values")], ["avg", t("Average values")]]} onChange={change(setCalculation)} disabled={busy} />
          {calculation !== "count" && <Choice label={t("Number column")} value={fieldValue(amount)} options={options("numeric")} onChange={fieldChoice(setAmount)} disabled={busy} />}
          <Choice label={t("Date column")} value={fieldValue(date)} options={options("date")} onChange={fieldChoice(setDate)} disabled={busy} />
          {date && <Choice label={t("Show time by")} value={grain} options={[["week", t("Week")], ["month", t("Month")], ["year", t("Year")]]} onChange={change(setGrain)} disabled={busy} />}
          <Choice label={t("Category column")} value={fieldValue(category)} options={options("text")} onChange={fieldChoice(setCategory)} disabled={busy} />
        </div>
        {questions.filter(([key]) => key === "trend" ? date : key === "comparison" ? category : true).map(([key, title]) =>
          <Checkbox key={key} isSelected={cards.includes(key)} isDisabled={busy}
            onChange={value => { setCards(current => value ? [...current, key] : current.filter(item => item !== key)); setPreview(null); }}>{t(title)}</Checkbox>)}
        <Button className="self-start" variant="secondary" disabled={busy || !name.trim() || !currentCards.length || (calculation !== "count" && !amount)}
          onClick={() => analyze(true)}>{t("Preview dashboard")}</Button>
        {preview && <>
          {preview.map(card => <section className="panel" key={card.name}>
            <h3 className="text-body-medium">{card.name}</h3>
            <Chart result={card.result} name={card.name} x={card.x} y={card.y} type={card.chartType} />
          </section>)}
          <Button className="self-start" disabled={busy} onClick={() => analyze(false)}>{t("Create dashboard")}</Button>
        </>}
      </section>}
      </div>
    </ModalBody>
  </Modal>;
}
