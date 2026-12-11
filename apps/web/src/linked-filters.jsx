import { mysqlVisualType } from "../../../packages/visual-column-types.mjs";
import { sqlDialect } from "./source-engines.mjs";
import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { RiFilter3Line } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";

function LinkEditor({ collectionId, dashboardId, sources, filters, links, request, onLinks, onClose }) {
  const { errorText } = useWorkspaceLanguage();
  const [form, setForm] = useState({ parentKey: "category" });
  const [tables, setTables] = useState([]);
  const [columns, setColumns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const childKeys = new Set(links.map(link => link.childKey));
  const childChoices = filters.filter(([key]) => key !== "category" && key !== form.parentKey &&
    !childKeys.has(key) && !links.some(link => link.parentKey === key));
  const parentChoices = filters.filter(([key]) => key !== form.childKey && !childKeys.has(key));
  const engine = sources.find(source => String(source.id) === form.sourceId)?.engine;
  const table = tables.find((_, index) => String(index) === form.tableKey);
  const ready = form.parentKey && form.childKey && form.sourceId && table && form.parentColumn &&
    form.childColumn && form.parentColumn !== form.childColumn;
  const change = patch => setForm(current => ({ ...current, ...patch }));

  useEffect(() => {
    if (!form.sourceId) return;
    let active = true;
    request(`sources/${form.sourceId}/tables`)
      .then(rows => { if (active) setTables(rows); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [form.sourceId, request]);

  useEffect(() => {
    if (!table || !form.sourceId) return;
    let active = true;
    const search = new URLSearchParams({ schema: table.schema, table: table.name });
    request(`sources/${form.sourceId}/columns?${search}`)
      .then(rows => { if (active) setColumns(rows.filter(column => ["text", "varchar", "bpchar"].includes(sqlDialect(engine) === "mysql" ? mysqlVisualType(column.type) : column.type))); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [form.sourceId, table, request, engine]);

  async function save(event) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const { parentKey, childKey, sourceId, parentColumn, childColumn } = form;
      const link = await request("dashboard/linked-filters", { collectionId, dashboardId, parentKey, childKey,
        sourceId: Number(sourceId), schema: table.schema, table: table.name, parentColumn, childColumn });
      onLinks([...links, link], childKey);
      onClose();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(link) {
    setBusy(true);
    setError("");
    try {
      await request("dashboard/linked-filters/remove", { collectionId, dashboardId, linkId: link.id });
      onLinks(links.filter(item => item.id !== link.id), link.childKey);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const columnChoices = columns.map(column => [column.name, column.name]);
  const label = key => filters.find(item => item[0] === key)?.[1] ?? key;
  return <Modal isOpen size="lg" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form onSubmit={save}>
      <ModalHeader title="Linked filters" description="Use a PostgreSQL lookup table to control which values appear in a dependent filter." />
      <ModalBody>
        <div className="flex flex-col gap-4">
          {links.map(link => <div key={link.id} className="row-between">
            <div>
              <p className="text-body-medium">{label(link.parentKey)} → {label(link.childKey)}</p>
              <p className="text-caption-1-regular text-text-secondary">{link.schema}.{link.table}</p>
            </div>
            <Button type="button" size="small" variant="secondary" disabled={busy}
              aria-label={`Unlink ${label(link.childKey)}`} onClick={() => remove(link)}>Unlink</Button>
          </div>)}
          {childChoices.length || form.childKey ? <div className="form-grid">
            <Choice label="Parent filter" options={parentChoices} value={form.parentKey} disabled={busy}
              onChange={parentKey => change({ parentKey })} />
            <Choice label="Dependent filter" options={childChoices} value={form.childKey} disabled={busy}
              onChange={childKey => change({ childKey })} />
            <Choice label="Lookup source" options={sources.map(source => [String(source.id), source.name])}
              value={form.sourceId} disabled={busy} onChange={sourceId => {
                setTables([]);
                setColumns([]);
                change({ sourceId, tableKey: "", parentColumn: "", childColumn: "" });
              }} />
            <Choice label="Lookup table" options={tables.map((table, index) => [String(index), `${table.schema}.${table.name}`])}
              value={form.tableKey} disabled={busy || !tables.length} onChange={tableKey => {
                setColumns([]);
                change({ tableKey, parentColumn: "", childColumn: "" });
              }} />
            <Choice label="Parent column" value={form.parentColumn} options={columnChoices}
              disabled={busy || !columns.length} onChange={parentColumn => change({ parentColumn })} />
            <Choice label="Dependent column" value={form.childColumn} options={columnChoices}
              disabled={busy || !columns.length} onChange={childColumn => change({ childColumn })} />
          </div> : <p className="text-body-regular text-text-secondary">Add a named text filter to a saved SQL card to link it here.</p>}
          {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" disabled={busy || !ready}>Save link</Button>
      </ModalFooter>
    </form>
  </Modal>;
}

function FilterLookup({ label, result, value, disabled, onChange, emptyLabel }) {
  const { errorText } = useWorkspaceLanguage();
  if (result?.error) return <p role="alert" className="text-caption-1-regular text-text-error-primary">{label}: {errorText(result.error)}</p>;
  const values = result?.values ?? [];
  const options = [["none", emptyLabel], ...values.map(option => [`value:${option}`, option])];
  return <div>
    <Choice label={label} options={options} disabled={disabled || !result || !values.length}
      value={values.includes(value) ? `value:${value}` : "none"}
      onChange={key => onChange(key === "none" ? "" : key.slice(6))} />
    {result?.truncated && <p className="text-caption-1-regular text-text-secondary">Showing the first 500 options.</p>}
  </div>;
}

export function DashboardFilters({ author, collectionId, dashboardId, sources, customFilters, request, busy, editing,
  start, setStart, end, setEnd, relativeRange, setRelativeRange, category, setCategory, parameterFilters, setParameterFilters, applyFilters, onClearFilters, onRefreshData, viewControls }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [links, setLinks] = useState(null);
  const [error, setError] = useState("");
  const [manage, setManage] = useState(false);
  const [parents, setParents] = useState({});
  const [children, setChildren] = useState({ signature: "", data: {} });
  const names = [["category", "Category"], ...[...customFilters.values()].filter(filter => filter.type === "text")
    .map(filter => [filter.key, filter.name])];
  const valueOf = key => key === "category" ? category : parameterFilters[key] ?? "";
  const visibleLinks = (links ?? []).filter(link => customFilters.has(link.childKey) &&
    (link.parentKey === "category" || customFilters.has(link.parentKey)));
  const parentOptions = new Map();
  const childLinks = new Map(visibleLinks.map(link => [link.childKey, link.id]));
  for (const link of visibleLinks) {
    const group = parentOptions.get(link.parentKey) ?? [];
    group.push(parents[link.id]);
    parentOptions.set(link.parentKey, group);
  }
  const signature = JSON.stringify(visibleLinks.map(link => [link.id, valueOf(link.parentKey)]));

  useEffect(() => {
    let active = true;
    request(`dashboard/linked-filters/${collectionId}${dashboardId ? `?dashboardId=${dashboardId}` : ""}`)
      .then(result => { if (active) setLinks(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [collectionId, dashboardId, request]);

  useEffect(() => {
    let active = true;
    if (links?.length) Promise.all(links.map(async link => {
      try {
        return [link.id, await request("dashboard/linked-filters/options", { collectionId, dashboardId, linkId: link.id, field: "parent", parentValue: null })];
      } catch (error) {
        return [link.id, { error: error.message }];
      }
    })).then(results => { if (active) setParents(Object.fromEntries(results)); });
    return () => { active = false; };
  }, [links, collectionId, dashboardId, request]);

  useEffect(() => {
    let active = true;
    Promise.all(JSON.parse(signature).map(async ([linkId, parentValue]) => {
      if (!parentValue) return [linkId, { values: [] }];
      try {
        return [linkId, await request("dashboard/linked-filters/options", { collectionId, dashboardId, linkId, field: "child", parentValue })];
      } catch (error) {
        return [linkId, { error: error.message }];
      }
    })).then(results => { if (active) setChildren({ signature, data: Object.fromEntries(results) }); });
    return () => { active = false; };
  }, [signature, collectionId, dashboardId, request]);

  function changeFilter(key, value) {
    if (key === "category") setCategory(value);
    setParameterFilters(current => {
      const next = { ...current };
      if (key !== "category") next[key] = value;
      for (const link of visibleLinks) if (link.parentKey === key) delete next[link.childKey];
      return next;
    });
  }

  function lookup(key, label) {
    if (parentOptions.has(key)) {
      const groups = parentOptions.get(key);
      const ready = groups.every(Boolean);
      const error = ready && groups.find(group => group.error)?.error;
      const result = ready && (error ? { error } : {
        values: [...new Set(groups.flatMap(group => group.values))].sort(),
        truncated: groups.some(group => group.truncated),
      });
      return <FilterLookup key={key} label={label} result={result} value={valueOf(key)}
        disabled={busy || editing} emptyLabel="All values" onChange={value => changeFilter(key, value)} />;
    }
    if (childLinks.has(key)) {
      const result = children.signature === signature ? children.data[childLinks.get(key)] : null;
      const parent = visibleLinks.find(link => link.childKey === key).parentKey;
      return <FilterLookup key={key} label={label} result={result} value={valueOf(key)}
        disabled={busy || editing} emptyLabel={t(valueOf(parent) ? "All related values" : "Choose the parent first")}
        onChange={value => changeFilter(key, value)} />;
    }
    return null;
  }

  return <>
    <form className="panel dashboard-filter-panel" aria-label={t("Dashboard filters")} onSubmit={applyFilters}>
      <div className="dashboard-filter-header">
        <h2 className="text-headline-medium">{t("Dashboard filters")}</h2>
        {viewControls && <div className="dashboard-view-actions">{viewControls}</div>}
      </div>
      <div className="dashboard-filter-fields">
        <Choice label={t("Date range")} value={relativeRange} onChange={setRelativeRange} disabled={busy || editing}
          options={[["custom", t("Custom dates")], ["last7", t("Last 7 days")],
            ["last30", t("Last 30 days")], ["last90", t("Last 90 days")]]} />
        {relativeRange === "custom" && <>
          <Input label={t("Start date")} type="date" value={start} onChange={setStart} isDisabled={busy || editing} />
          <Input label={t("End date")} type="date" value={end} onChange={setEnd} isDisabled={busy || editing} />
        </>}
        {lookup("category", t("Category")) ?? <Input label={t("Category")} type="text" leadingIcon={RiFilter3Line}
          placeholder={t("All categories")} value={category} onChange={value => changeFilter("category", value)}
          maxLength={500} isDisabled={busy || editing} />}
        {[...customFilters.values()].map(({ key, name, type }) => {
          const label = `${name} (${type})`;
          const value = valueOf(key);
          const disabled = busy || editing;
          return lookup(key, label) ?? (type === "boolean" ? <Choice key={key} label={label}
            value={value || "none"} disabled={disabled} options={[["none", t("Use default")], ["true", "True"], ["false", "False"]]}
            onChange={next => changeFilter(key, next === "none" ? "" : next)} /> :
            <Input key={key} label={label} value={value} type={type === "date" ? "date" : "text"} maxLength={2000}
              isDisabled={disabled} onChange={next => changeFilter(key, next)} />);
        })}
      </div>
      <div className="dashboard-filter-footer">
        <div className="flex flex-wrap items-center gap-2">
          {onRefreshData && <Button type="button" variant="ghost" size="small" disabled={busy || editing} onClick={onRefreshData}>{t("Refresh data")}</Button>}
          {author && <Button type="button" variant="ghost" size="small" disabled={busy || editing || !links}
            onClick={() => setManage(true)}>{t("Linked filters")}</Button>}
        </div>
        <div className="dashboard-filter-submit">
          <Button type="button" variant="secondary" size="small" disabled={busy || editing} onClick={onClearFilters}>{t("Clear filters")}</Button>
          <Button type="submit" size="small" disabled={busy || editing}>{t(busy && !editing ? "Applying…" : "Apply filters")}</Button>
        </div>
      </div>
    </form>
    {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
    {manage && <LinkEditor collectionId={collectionId} dashboardId={dashboardId} sources={sources} filters={names} links={links}
      request={request} onClose={() => setManage(false)} onLinks={(next, childKey) => {
        setLinks(next);
        setParameterFilters(current => {
          const values = { ...current };
          delete values[childKey];
          return values;
        });
      }} />}
  </>;
}
