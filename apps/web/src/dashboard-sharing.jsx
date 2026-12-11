import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";
import { useWorkspaceLanguage } from "./workspace-language";

export function DashboardSharing({ request, collectionId, dashboardId, sources, onClose }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [mode, setMode] = useState("share");
  const [viewers, setViewers] = useState([]);
  const [viewer, setViewer] = useState("");
  const [source, setSource] = useState("");
  const [tables, setTables] = useState([]);
  const [table, setTable] = useState("");
  const [fields, setFields] = useState([]);
  const [columns, setColumns] = useState([]);
  const [filterColumn, setFilterColumn] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [kind, setKind] = useState("guest");
  const [origin, setOrigin] = useState("");
  const [hours, setHours] = useState("24");
  const [shares, setShares] = useState([]);
  const [output, setOutput] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const destination = { collectionId, dashboardId };
  const selectedTable = table === "" ? null : tables[Number(table)];
  const loadShares = () => request("admin/dashboard-shares/list", destination).then(setShares);

  useEffect(() => {
    request("admin/access").then(data => setViewers(data.users.filter(user => user.role === "viewer")))
      .catch(error => setError(error.message));
    loadShares().catch(error => setError(error.message));
  }, [collectionId, dashboardId, request]);

  useEffect(() => {
    let active = true;
    setTables([]);
    setTable("");
    if (source) request(`sources/${source}/tables`)
      .then(result => { if (active) setTables(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [source, request]);

  useEffect(() => {
    let active = true;
    setFields([]);
    setColumns([]);
    setFilterColumn("");
    setFilterValue("");
    if (viewer && source && selectedTable) {
      const search = new URLSearchParams({ schema: selectedTable.schema, table: selectedTable.name });
      Promise.all([
        request(`sources/${source}/columns?${search}`),
        request("admin/data-policies/list", { viewerId: Number(viewer), sourceId: Number(source) }),
      ]).then(([result, policies]) => {
        if (!active) return;
        const policy = policies.find(policy => policy.schema === selectedTable.schema && policy.table === selectedTable.name);
        setFields(result);
        setColumns((policy?.columns ?? []).filter(name => result.some(field => field.name === name)));
        setFilterColumn(policy?.rowFilter?.column ?? "");
        setFilterValue(policy?.rowFilter?.value ?? "");
      }).catch(error => { if (active) setError(error.message); });
    }
    return () => { active = false; };
  }, [selectedTable, viewer, source, request]);

  async function act(action) {
    setBusy(true);
    setError("");
    setStatus("");
    try { await action(); } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  function createShare(event) {
    event.preventDefault();
    act(async () => {
      const share = await request("admin/dashboard-shares/create", {
        ...destination, viewerId: Number(viewer), kind, hours: Number(hours), frameOrigin: kind === "embed" ? origin.trim() : null,
      });
      const url = new URL(share.path, location.origin).href;
      setOutput(kind === "embed" ? `<iframe src="${url}" title="DataMoon" width="100%" height="700" referrerpolicy="no-referrer"></iframe>` : url);
      await loadShares();
    });
  }

  function savePolicy(event) {
    event.preventDefault();
    act(async () => {
      await request("admin/data-policies/save", {
        viewerId: Number(viewer), sourceId: Number(source), schema: selectedTable.schema, table: selectedTable.name, columns,
        rowFilter: filterColumn ? { column: filterColumn, value: filterValue } : null,
      });
      setStatus("Data policy saved.");
    });
  }

  return <Modal isOpen size="lg" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <ModalHeader title={t("Dashboard access and sharing")} />
    <ModalBody className="flex flex-col gap-4">
      <Choice label={t("Settings")} value={mode} onChange={value => { setMode(value); setError(""); setStatus(""); }}
        disabled={busy} options={[["share", t("Guest links and embed")], ["policy", t("Viewer data policies")]]} />
      <Choice label={t("Viewer account")} value={viewer} onChange={setViewer} disabled={busy}
        options={viewers.map(user => [String(user.id), `${user.name} · ${user.email}`])} />
      {mode === "policy" ? <form className="flex flex-col gap-3" onSubmit={savePolicy}>
        <p className="text-body-regular text-text-secondary">{t("A policy limits this viewer to approved columns in visual questions from this PostgreSQL source. SQL questions and joins on the source are unavailable to this viewer.")}</p>
        <Choice label={t("Source")} value={source} onChange={setSource} disabled={busy}
          options={sources.filter(source => source.engine === "postgres" && !source.restricted).map(source => [String(source.id), source.name])} />
        <Choice label={t("Table")} value={table} onChange={setTable} disabled={busy || !source}
          options={tables.map((item, index) => [String(index), `${item.schema}.${item.name}`])} />
        {fields.length > 0 && <>
          <fieldset className="flex flex-wrap gap-3">
            <legend>{t("Allowed columns")}</legend>
            {fields.map(({ name }) => <label className="flex items-center gap-1" key={name}>
              <input type="checkbox" checked={columns.includes(name)} disabled={busy}
                onChange={event => setColumns(current => event.target.checked ? [...current, name] : current.filter(column => column !== name))} />
              <bdi>{name}</bdi>
            </label>)}
          </fieldset>
          <Choice label={t("Row filter column")} value={filterColumn || "none"} disabled={busy}
            onChange={value => setFilterColumn(value === "none" ? "" : value)}
            options={[["none", t("All rows")], ...fields.map(({ name }) => [name, name])]} />
          {filterColumn && <Input label={t("Exact row value")} value={filterValue} onChange={setFilterValue} isDisabled={busy} />}
          <Button type="submit" disabled={busy}>{t("Save data policy")}</Button>
        </>}
      </form> : <>
        <form className="flex flex-col gap-3" onSubmit={createShare}>
          <p className="text-body-regular text-text-secondary">{t("Visitors use the selected viewer’s collection, source, and data policies. Only approved visual charts appear.")}</p>
          <Choice label={t("Share type")} value={kind} onChange={value => { setKind(value); setOutput(""); }} disabled={busy}
            options={[["guest", t("Guest link")], ["embed", t("Signed embed")]]} />
          {kind === "embed" && <Input type="url" label={t("Portal origin")} placeholder="https://portal.example.com"
            value={origin} onChange={setOrigin} isRequired isDisabled={busy} />}
          <Input type="number" label={t("Expires in hours")} min={1} max={720}
            value={hours} onChange={setHours} isDisabled={busy} />
          <Button type="submit" disabled={busy || !viewer || !hours || (kind === "embed" && !origin.trim())}>{t("Create share")}</Button>
        </form>
        {output && <div className="flex min-w-0 flex-col gap-2">
          <code dir="ltr" className="break-all select-all">{output}</code>
          <Button variant="secondary" onClick={() => act(async () => {
            await navigator.clipboard.writeText(output);
            setStatus("Share copied.");
          })}>{t("Copy")}</Button>
        </div>}
        {shares.map(share => <div key={share.id} className="question-row">
          <span>{t(share.kind === "embed" ? "Signed embed" : "Guest link")} · <bdi>{share.frameOrigin || viewers.find(user => user.id === share.viewerId)?.name}</bdi> · {new Date(share.expiresAt).toLocaleString()}</span>
          <Button size="small" variant="secondary" disabled={busy || Boolean(share.revokedAt)} onClick={() => act(async () => {
            await request("admin/dashboard-shares/revoke", { shareId: share.id });
            setOutput("");
            await loadShares();
          })}>{t(share.revokedAt ? "Revoked" : "Revoke")}</Button>
        </div>)}
      </>}
      {error && <p role="alert" className="notice">{errorText(error)}</p>}
      {status && <p role="status">{t(status)}</p>}
    </ModalBody>
  </Modal>;
}

export function SharedDashboard({ request, Chart, shareId }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("overview");
  const [error, setError] = useState("");
  useEffect(() => {
    const signature = location.hash.slice(1);
    request("shared-dashboard", { shareId, signature })
      .then(setData).catch(error => setError(error.message));
  }, [request, shareId]);
  return <main className="mx-auto flex max-w-7xl flex-col gap-4 p-4">
    {error ? <p role="alert">{errorText(error)}</p> : !data ? <p role="status">{t("Loading dashboard…")}</p> : <>
      <h1 className="text-title-2-semibold"><bdi>{data.name}</bdi></h1>
      {data.tabs.length > 0 && <Choice label={t("Dashboard tab")} value={tab} onChange={setTab}
        options={[["overview", t("Overview")], ...data.tabs.map(item => [String(item.id), item.name])]} />}
      <div className="grid gap-4 md:grid-cols-2">
        {data.cards.filter(card => String(card.tabId ?? "overview") === tab).map(card => <section key={card.id} className="panel min-w-0">
          <h2 className="text-headline-medium"><bdi>{card.name}</bdi></h2>
          <Chart result={card.result} name={card.name} x={card.x} y={card.y} type={card.chartType} options={card.chartOptions} />
        </section>)}
      </div>
      {!data.cards.some(card => String(card.tabId ?? "overview") === tab) && <p>{t("No dashboard charts available")}</p>}
    </>}
  </main>;
}
