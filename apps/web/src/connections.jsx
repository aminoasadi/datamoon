import React, { useState } from "react";
import { LanguageButton, useWorkspaceLanguage } from "./workspace-language";
import { Database, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { CsvImport } from "./csv-import";
import { MetadataStatus, SourceCatalog } from "./source-catalog";
import { Choice } from "./choice";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";

import { engines, engineLabel } from "./source-engines.mjs";
const emptyConnection = { engine: "postgres", name: "", host: "127.0.0.1", port: "5432", database: "", user: "", password: "", ssl: true, restricted: false };
const fields = [["name", "Connection name"], ["host", "Host"], ["port", "Port"], ["database", "Database"], ["user", "Username"]];

function ConnectionFields({ connection, setConnection, disabled, editing, replacePassword, setReplacePassword, onboarding }) {
  const { t } = useWorkspaceLanguage();
  const change = field => value => setConnection(current => ({ ...current, [field]: value }));
  const securityOptions = <>
    {connection.engine === "postgres" && <Checkbox isSelected={Boolean(connection.restricted)} onChange={change("restricted")} isDisabled={disabled}>
      {t("Use a scoped PostgreSQL role for row and column access")}
    </Checkbox>}
    {connection.restricted && <p className="text-caption-1-regular text-text-secondary">
      {t("Define row policies and column grants in PostgreSQL. Assign this connection only to the intended groups.")}
    </p>}
    <Checkbox isSelected={connection.ssl} onChange={ssl => setConnection(current => ({
      ...current, ssl, port: current.engine === "clickhouse" && ["8123", "8443"].includes(String(current.port))
        ? (ssl ? "8443" : "8123") : current.port,
    }))} isDisabled={disabled}>{t("Verify TLS certificate")}</Checkbox>
  </>;
  return <>
    <div className="form-grid">
      {editing ? <p className="text-body-medium">{engineLabel(connection.engine)}</p> :
        <Choice label={t("Database engine")} value={connection.engine} options={engines} disabled={disabled}
          onChange={engine => setConnection(current => ({ ...current, engine, restricted: false,
            port: engine === "postgres" ? "5432" : engine === "clickhouse" ? (current.ssl ? "8443" : "8123") : "3306" }))} />}
      {fields.map(([field, label]) => <Input key={field} label={t(label)}
        type={field === "port" ? "number" : "text"}
        inputDir={field === "name" ? "auto" : "ltr"}
        hint={onboarding && field === "host" ? t("Use the hostname or IP address reachable from the DataMoon server.") : undefined}
        min={field === "port" ? 1 : undefined} max={field === "port" ? 65535 : undefined}
        value={String(connection[field])} onChange={change(field)} isRequired isDisabled={disabled} />)}
      {(!editing || replacePassword) && <Input label={t("Password")} type="password" inputDir="ltr" autoComplete="new-password"
        value={connection.password} onChange={change("password")} isDisabled={disabled} />}
    </div>
    {editing && <Checkbox isSelected={replacePassword} onChange={setReplacePassword} isDisabled={disabled}>
      {t("Replace saved password")}
    </Checkbox>}
    {onboarding ? <details className="builder-advanced">
      <summary className="text-body-medium">{t("Connection security")}</summary>
      <div className="builder-section">{securityOptions}</div>
    </details> : securityOptions}
  </>;
}

export function DatabaseOnboarding({ mode, request, onContinue, onBack, busy, error }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [connection, setConnection] = useState(() => ({ ...emptyConnection, host: "" }));
  const [saving, setSaving] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [source, setSource] = useState(null);
  const pending = busy || saving;

  async function connect(event) {
    event.preventDefault();
    if (pending || source) return;
    setSaving(true);
    setConnectionError("");
    try {
      const created = await request("sources", { ...connection, port: Number(connection.port) });
      setSource(created);
      setConnection(emptyConnection);
      await onContinue(created);
    } catch (err) {
      setConnectionError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return <main className="sign-in brand-entry brand-grid">
    <section className="panel w-full max-w-[720px]" aria-labelledby="database-onboarding-title">
      <div className="row-between">
        <img src="/datamoon-logo.svg" width={56} height={56} alt="DataMoon" />
        <LanguageButton />
      </div>
      <h1 id="database-onboarding-title" className="text-title-1-medium">{t("Do you have a database to connect?")}</h1>
      <p className="text-body-regular text-text-secondary">{t(mode === "simple"
        ? "Connect your database now, or continue to the dashboard to start with a file."
        : "Connect your database to use the SQL editor and visual query builder.")}</p>
      {source ? <>
        <p role="status" className="notice">{t("Connected to {name}.", { name: source.name })}</p>
        <Button className="self-start" onClick={() => onContinue(source)} disabled={pending}>{t("Continue to dashboard")}</Button>
      </> : <form className="flex flex-col gap-4" onSubmit={connect}>
        <ConnectionFields connection={connection} setConnection={setConnection} disabled={pending} onboarding />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>{t(saving ? "Testing connection…" : "Test and connect")}</Button>
          <Button variant="secondary" disabled={pending} onClick={() => { setConnectionError(""); onContinue(); }}>
            {t("Continue without a database")}
          </Button>
          <Button variant="ghost" disabled={pending} onClick={onBack}>{t("Back to mode selection")}</Button>
        </div>
      </form>}
      {(connectionError || error) && <p role="alert" className="notice">{errorText(connectionError || error)}</p>}
    </section>
  </main>;
}

function DependencyList({ charts }) {
  const { t } = useWorkspaceLanguage();
  if (charts.length === 0) return <p className="text-body-regular text-text-secondary">{t("No saved charts or models use this connection.")}</p>;
  return <ul className="flex flex-col gap-3" aria-label={t("Dependent saved charts")}>
    {charts.map(chart => <li key={`${chart.isModel ? "model" : "chart"}:${chart.id}`} className="question-row">
      <div>
        <p className="text-body-medium">{chart.name}</p>
        <p className="text-caption-1-regular text-text-secondary">{chart.collection} · {t(chart.isModel ? "Model" : chart.isVisual ? "Visual" : "SQL")}
          {chart.isModel ? "" : chart.onDashboard ? " · On dashboard" : " · Saved question"}</p>
      </div>
    </li>)}
  </ul>;
}

export function Connections({ workspace, request, onConnected, onChanged, onMetadata, onImported, perform, busy, setStatus }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [showImport, setShowImport] = useState(false);
  const [catalogId, setCatalogId] = useState(null);
  const [connection, setConnection] = useState(emptyConnection);
  const [dialog, setDialog] = useState(null);
  const [draft, setDraft] = useState(null);
  const [replacePassword, setReplacePassword] = useState(false);
  const [dialogError, setDialogError] = useState("");

  function demoForm() {
    setConnection({ engine: "postgres", name: "Sample orders", host: workspace.demoHost ?? "127.0.0.1",
      port: String(workspace.demoPort ?? 5432), database: "demo", user: "datamoon_reader",
      password: "datamoon_demo", ssl: false });
  }

  function connect(event) {
    event.preventDefault();
    perform(async () => {
      const result = await request("sources", { ...connection, port: Number(connection.port) });
      setConnection(emptyConnection);
      await onConnected(result);
    });
  }

  function endpoint(id, action) {
    return `admin/sources/${id}${action ? "/" + action : ""}`;
  }

  function open(id, mode) {
    perform(async () => {
      const source = await request(endpoint(id));
      const { name, host, port, database, user, ssl, engine, restricted } = source;
      setDraft({ name, host, port, database, user, ssl, engine, restricted, password: "" });
      setReplacePassword(false);
      setDialogError("");
      setDialog({ mode, source });
    });
  }

  function close() {
    setDialog(null);
    setDraft(null);
    setDialogError("");
  }

  function retest(id) {
    perform(async () => {
      const tested = await request(endpoint(id, "test"), {});
      setStatus(t("Connection test passed for {name}. Catalog check returned {count} tables.", { name: tested.name, count: tested.tableCount }));
    });
  }

  function sync(source) {
    perform(async () => {
      const result = await request(endpoint(source.id, "sync"), {});
      onMetadata([{ ...result, id: source.id }]);
      if (result.syncFailed) throw new Error(`Metadata sync failed for ${source.name}.`);
      setStatus(result.changed ? t("Catalog updated for {name}.", { name: source.name }) : t("Metadata synced for {name}. No schema changes.", { name: source.name }));
    });
  }

  function update(event) {
    event.preventDefault();
    const { source } = dialog;
    setDialogError("");
    perform(async () => {
      try {
        await request(endpoint(source.id, "update"), { ...draft, port: Number(draft.port),
          revision: source.revision, password: replacePassword ? draft.password : null });
      } catch (error) {
        setDialogError(error.message);
        return;
      }
      close();
      await onChanged();
      setStatus(t("Connection tested and saved: {name}.", { name: draft.name.trim() }));
    });
  }

  function remove() {
    const { source } = dialog;
    setDialogError("");
    perform(async () => {
      try {
        await request(endpoint(source.id, "remove"), { revision: source.revision });
      } catch (error) {
        setDialogError(error.message);
        if (error.status === 409) {
          const latest = await request(endpoint(source.id));
          setDialog({ mode: "remove", source: latest });
        }
        return;
      }
      close();
      await onChanged();
      setStatus(t("Removed {name}.", { name: source.name }));
    });
  }

  const catalogSource = workspace.sources.find(item => item.id === catalogId);
  const source = dialog?.source;
  const editing = dialog?.mode === "edit";
  return <div className="panels">
    <section className="panel">
      <div className="row-between">
        <h2 className="text-headline-medium">{t("Connect a database")}</h2>
        <div className="flex flex-wrap gap-2">
          {workspace.csvEnabled && <Button variant="secondary" size="small" onClick={() => setShowImport(true)} disabled={busy}>{t("Upload CSV")}</Button>}
          <Button variant="secondary" size="small" onClick={demoForm} disabled={busy}>{t("Use demo PostgreSQL")}</Button>
        </div>
      </div>
      <form onSubmit={connect} className="flex flex-col gap-4">
        <ConnectionFields connection={connection} setConnection={setConnection} disabled={busy} />
        <Button type="submit" className="self-start" disabled={busy}>{t("Test and connect")}</Button>
      </form>
    </section>
    <section className="panel">
      <h2 className="text-headline-medium">{t("Connected sources")}</h2>
      {workspace.metadataSyncSeconds && <p className="text-body-regular text-text-secondary">
        Metadata sync runs every {workspace.metadataSyncSeconds % 60 === 0 ?
          `${workspace.metadataSyncSeconds / 60} minutes` : `${workspace.metadataSyncSeconds} seconds`}.
      </p>}
      {workspace.sources.length ? workspace.sources.map(source => <article key={source.id} className="question-row flex-col items-start">
        <div className="flex items-center gap-2"><Database size={16} aria-hidden /> <h3 className="text-body-medium">{source.name}</h3><span className="text-caption-1-regular text-text-secondary">{engineLabel(source.engine)}{source.restricted ? " · Scoped role" : ""}</span></div>
        <MetadataStatus source={source} />
        <div className="flex flex-wrap gap-2">
          {source.managed !== "csv" && <Button size="small" variant="secondary" leadingIcon={Pencil} disabled={busy}
            onClick={() => open(source.id, "edit")}>{t("Edit")}</Button>}
          <Button size="small" variant="secondary" leadingIcon={RefreshCw} disabled={busy}
            onClick={() => retest(source.id)}>{t("Retest")}</Button>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => sync(source)}>{t("Sync now")}</Button>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => setCatalogId(source.id)}>{t("Catalog")}</Button>
          {source.managed !== "csv" && <Button size="small" variant="ghost" leadingIcon={Trash2} disabled={busy}
            onClick={() => open(source.id, "remove")}>{t("Remove")}</Button>}
        </div>
      </article>) : <p className="text-body-regular text-text-secondary">{t("No sources connected.")}</p>}
    </section>
    {showImport && <CsvImport onClose={() => setShowImport(false)} onImported={onImported} />}
    {catalogSource && <SourceCatalog source={catalogSource} request={request} onClose={() => setCatalogId(null)} />}
    {source && <Modal isOpen onOpenChange={open => { if (!open && !busy) close(); }}
      isDismissable={!busy} isKeyboardDismissDisabled={busy} size="lg">
      <ModalHeader title={t(editing ? "Edit {name}" : "Remove {name}?", { name: source.name })} description={editing
        ? "DataMoon tests these settings before saving. Existing charts and grants stay attached to this connection."
        : source.dependencies.length ? "This connection is used by saved charts or models and cannot be removed."
          : "This removes the connection and its access grants from DataMoon. Your database stays intact."} />
      <ModalBody>
        {editing ? <form id="edit-connection" onSubmit={update} className="flex flex-col gap-4">
          <ConnectionFields connection={draft} setConnection={setDraft} disabled={busy} editing
            replacePassword={replacePassword} setReplacePassword={setReplacePassword} />
        </form> : <DependencyList charts={source.dependencies} />}
        {dialogError && <p role="alert" className="mt-4 text-body-regular text-text-error-primary">{errorText(dialogError)}</p>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={close} disabled={busy}>{t(!editing && source.dependencies.length ? "Close" : "Cancel")}</Button>
        {editing ? <Button type="submit" form="edit-connection" disabled={busy}>{t("Test and save")}</Button> :
          source.dependencies.length === 0 && <Button variant="danger" onClick={remove} disabled={busy}>{t("Remove connection")}</Button>}
      </ModalFooter>
    </Modal>}
  </div>;
}
