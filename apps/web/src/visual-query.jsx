import { mysqlVisualType } from "../../../packages/visual-column-types.mjs";
import { isPostgres, sqlDialect } from "./source-engines.mjs";
import React, { useEffect, useRef, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Play, Plus, X, GitMerge } from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Choice } from "./choice";
import { ChartPicker, ChartSettings } from "./chart-picker";
import { chartConfigIssue, savedChartOptions } from "./chart-data.mjs";

import { numeric, temporal, categoryColumns, filterable, aggregations, operators, grains, sortOptions } from "./query-controls.mjs";
import { ExportActions } from "./export-actions";
import { QueryStages, StagePreview, stagePlan } from "./query-stages";

const initial = { groupBy: "", grain: "", aggregation: "count", measure: "", filters: [], dashboardDate: "", dashboardCategory: "", sort: "group_asc", limit: "50" };

function remapFields(query, mapField, keepFilter) {
  const groupBy = mapField(query.groupBy);
  return {
    ...query, groupBy, grain: groupBy ? query.grain : "",
    measure: mapField(query.measure),
    dashboardDate: mapField(query.dashboardDate),
    dashboardCategory: mapField(query.dashboardCategory),
    filters: query.filters.filter(filter => keepFilter(filter.column))
      .map(filter => ({ ...filter, column: mapField(filter.column) })),
  };
}

export function VisualQuery({ sources, sourceId, setSourceId, tables, catalogVersion, collectionId, dashboardId, request, perform, busy, onSaved, Chart, initialChartType = "bar" }) {
  const { t, errorText } = useWorkspaceLanguage();
  const engine = sources.find(source => String(source.id) === sourceId)?.engine;
  const normalize = column => sqlDialect(engine) === "mysql" ? { ...column, type: mysqlVisualType(column.type) } : column;
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState(initial);
  const [baseColumns, setColumns] = useState([]);
  const [join, setJoin] = useState(null);
  const [joinedColumns, setJoinedColumns] = useState([]);
  const [joinError, setJoinError] = useState("");
  const [loadingColumns, setLoadingColumns] = useState(false);
  const [metadataError, setMetadataError] = useState("");
  const [preview, setPreview] = useState(null);
  const [stages, setStages] = useState([]);
  const [stagePreview, setStagePreview] = useState(null);
  const [name, setName] = useState("");
  const [chartType, setChartType] = useState(initialChartType);
  const [settings, setSettings] = useState({ secondary: "", target: "100" });
  const chartOptions = savedChartOptions(chartType, settings);
  const nextFilter = useRef(0);

  useEffect(() => {
    if (!picked) return;
    let active = true;
    const search = new URLSearchParams({schema: picked.schema, table: picked.name});
    request(`sources/${sourceId}/columns?${search}`).then(result => {
      if (active) { setColumns(result); setMetadataError(""); }
    }).catch(error => {
      if (active) { setColumns([]); setMetadataError(error.message); }
    }).finally(() => {
      if (active) setLoadingColumns(false);
    });
    return () => { active = false; };
  }, [sourceId, picked, request, catalogVersion]);

  const joinedTable = join?.table;
  useEffect(() => {
    if (!joinedTable) return;
    let active = true;
    const search = new URLSearchParams({schema: joinedTable.schema, table: joinedTable.name});
    request(`sources/${sourceId}/columns?${search}`).then(result => {
      if (active) { setJoinedColumns(result); setJoinError(""); }
    }).catch(error => {
      if (active) { setJoinedColumns([]); setJoinError(error.message); }
    });
    return () => { active = false; };
  }, [sourceId, joinedTable, request, catalogVersion]);

  const withSide = (fields, side, table) => fields.map(field => ({
    ...field, name: `${side}:${field.name}`, label: `${table} · ${field.name}`,
  }));
  const columns = (join ? [
    ...withSide(baseColumns, "base", "Base table"),
    ...withSide(joinedColumns, "joined", "Joined table"),
  ] : baseColumns).map(normalize);
  const numericColumns = columns.filter(column => numeric.has(column.type));
  const textColumns = columns.filter(column => categoryColumns.has(column.type));
  const dateColumns = columns.filter(column => temporal.has(column.type));
  const filterColumns = columns.filter(column => filterable.has(column.type));
  const isDateGroup = dateColumns.some(column => column.name === query.groupBy);
  const options = fields => fields.map(field => [field.name, field.label ?? field.name]);
  const tableKey = table => JSON.stringify([table.schema, table.name]);
  const validLimit = /^\d+$/.test(query.limit) && Number(query.limit) >= 1 && Number(query.limit) <= 500;
  const runnable = picked && !loadingColumns && !metadataError && !joinError && validLimit
    && columns.some(column => column.name === query.groupBy)
    && (query.aggregation === "count" || numericColumns.some(column => column.name === query.measure))
    && query.filters.every(filter => filter.operator && filterColumns.some(column => column.name === filter.column))
    && (!join || (baseColumns.some(column => column.name === join.baseColumn)
      && joinedColumns.some(column => column.name === join.joinedColumn)));

  const stageTypes = stagePlan(stages, query.grain ? "date" : columns.find(column => column.name === query.groupBy)?.type);
  const canRun = runnable && stageTypes.every(stage => stage.valid);

  function pick(table) {
    setStages([]);
    setPicked(table);
    setJoin(null);
    setJoinedColumns([]);
    setJoinError("");
    setColumns([]);
    setLoadingColumns(Boolean(table));
    setMetadataError("");
    setPreview(null);
    setQuery(initial);
  }

  function change(patch) {
    setQuery(current => ({ ...current, ...patch }));
    setPreview(null);
  }

  function updateFilter(id, patch) {
    change({ filters: query.filters.map(filter => filter.id === id ? { ...filter, ...patch } : filter) });
  }

  function changeJoin(patch) {
    setJoin(current => ({ ...current, ...patch }));
    setPreview(null);
  }

  function toggleJoin() {
    setJoin(join ? null : { table: null, type: "left", baseColumn: "", joinedColumn: "" });
    setJoinedColumns([]);
    setJoinError("");
    setPreview(null);
    setQuery(current => join
      ? remapFields(current, field => field.startsWith("base:") ? field.slice(5) : "",
        field => !field.startsWith("joined:"))
      : remapFields(current, field => field ? `base:${field}` : "", () => true));
  }

  function selectJoinedTable(table) {
    if (table === join.table) return;
    setJoinedColumns([]);
    setJoinError("");
    const keepBase = field => !field.startsWith("joined:");
    setQuery(current => remapFields(current, field => keepBase(field) ? field : "", keepBase));
    changeJoin({ table, joinedColumn: "" });
  }

  function definition(stageCount = stages.length) {
    return { ...query, schema: picked.schema, table: picked.name, limit: Number(query.limit),
      ...(join ? { join: { schema: join.table.schema, table: join.table.name, type: join.type,
        baseColumn: join.baseColumn, joinedColumn: join.joinedColumn } } : {}),
      filters: query.filters.map(({ column, operator, value }) => ({ column, operator, value })),
      stages: stages.slice(0, stageCount).map(({ id, ...stage }) => stage.kind === "filter"
        ? { kind: "filter", filters: stage.filters.map(({ id, ...filter }) => filter) }
        : stage.kind === "expression" && stage.right.kind === "number"
          ? { ...stage, right: { kind: "number", value: Number(stage.right.value) } } : stage) };
  }

  function run() {
    setPreview(null);
    perform(async () => {
      const exportQuery = { sourceId: Number(sourceId), visual: definition() };
      const result = await request("visual/preview", exportQuery);
      setPreview({ ...result, exportQuery });
    });
  }

  function previewStage(index) {
    perform(async () => {
      const result = await request("visual/preview", { sourceId: Number(sourceId), visual: definition(index) });
      setStagePreview({ number: index + 1, result });
    });
  }

  function save(addToDashboard) {
    perform(async () => {
      await request("visual/questions", { sourceId: Number(sourceId), name: name.trim(), collectionId, dashboardId, visual: definition(), chartType, chartOptions, addToDashboard });
      await onSaved(addToDashboard);
    });
  }

  const canSave = preview && !busy && collectionId && name.trim() && !chartConfigIssue(chartType, preview.columns, "group", "value", chartOptions);

  return <section className="panel">
    <h2 className="text-headline-medium">{t("Build a question")}</h2>
    <div className="form-grid">
      <Choice label={t("Source")} value={sourceId} options={sources.map(source => [String(source.id), source.name])}
        onChange={value => { pick(null); setSourceId(value); }} disabled={busy} />
      <Choice label={t("Table")} value={picked && tableKey(picked)}
        options={tables.map(table => [tableKey(table), `${table.schema}.${table.name}`])}
        onChange={value => pick(tables.find(table => tableKey(table) === value))}
        disabled={busy || !tables.length} />
    </div>
    {!sources.length && <p className="text-body-regular text-text-secondary">{t("Connect a PostgreSQL source to build your first question.")}</p>}
    {loadingColumns && <p role="status" className="text-body-regular text-text-secondary">{t("Loading columns…")}</p>}
    {metadataError && <p role="alert" className="text-body-regular">{errorText(metadataError)}</p>}
    {columns.length > 0 && <>
      <div className="builder-section">
        <h3 className="text-body-medium">{t("Group and summarize")}</h3>
        <div className="form-grid">
          <Choice label={t("Group by")} value={query.groupBy} options={options(columns)} disabled={busy}
            onChange={groupBy => change({ groupBy, grain: "", dashboardDate: query.dashboardDate || (dateColumns.some(column => column.name === groupBy) ? groupBy : "") })} />
          <Choice label={t("Aggregation")} value={query.aggregation} options={aggregations.map(([id, label]) => [id, t(label)])} disabled={busy}
            onChange={aggregation => change({ aggregation, measure: "" })} />
          {isDateGroup && <Choice label={t("Date grouping")} value={query.grain || "none"} options={grains.map(([id, label]) => [id, t(label)])} disabled={busy}
            onChange={grain => change({ grain: grain === "none" ? "" : grain })} />}
          {query.aggregation !== "count" && <Choice label={t("Numeric column")} value={query.measure} options={options(numericColumns)}
            onChange={measure => change({ measure })} disabled={busy || !numericColumns.length} />}
        </div>
      </div>
      <div className="builder-section">
        <div className="row-between">
          <h3 className="text-body-medium">{t("Filters")}</h3>
          <Button size="small" variant="secondary" leadingIcon={Plus} disabled={busy || !filterColumns.length || query.filters.length >= 8}
            onClick={() => change({ filters: [...query.filters, { id: nextFilter.current++, column: "", operator: "eq", value: "" }] })}>{t("Add filter")}</Button>
        </div>
        {query.filters.map((filter, index) => {
          const type = columns.find(column => column.name === filter.column)?.type;
          return <div key={filter.id} className="builder-filter">
            <Choice label={`Filter ${index + 1} column`} value={filter.column} options={options(filterColumns)}
              onChange={column => updateFilter(filter.id, { column, value: "" })} disabled={busy} />
            <Choice label={t("Operator")} value={filter.operator} options={operators.map(([id, label]) => [id, t(label)])} onChange={operator => updateFilter(filter.id, { operator })} disabled={busy} />
            <Input label={t("Value")} type={type === "date" ? "date" : "text"} value={filter.value} isDisabled={busy}
              onChange={value => updateFilter(filter.id, { value })} />
            <Button iconOnly variant="ghost" aria-label={`Remove filter ${index + 1}`} leadingIcon={X} disabled={busy}
              onClick={() => change({ filters: query.filters.filter(item => item.id !== filter.id) })} />
          </div>;
        })}
      </div>
      <details className="builder-advanced">
        <summary className="text-body-medium">{t("Advanced options")}{join ? " · Join enabled" : ""}{stages.length ? ` · ${stages.length} additional stages` : ""}</summary>
      <div className="builder-section">
        <div className="row-between">
          <h3 className="text-body-medium">{t("Join data")}</h3>
          <Button size="small" variant="secondary" leadingIcon={join ? X : GitMerge} disabled={busy}
            onClick={toggleJoin}>{t(join ? "Remove join" : "Join a table")}</Button>
        </div>
        {join && <>
          <div className="form-grid">
            <Choice label={t("Joined table")} value={join.table && tableKey(join.table)}
              options={tables.map(table => [tableKey(table), `${table.schema}.${table.name}`])}
              onChange={value => selectJoinedTable(tables.find(table => tableKey(table) === value))} disabled={busy} />
            <Choice label={t("Join type")} value={join.type} options={[["left", t("Left join")], ["inner", t("Inner join")]]}
              onChange={type => changeJoin({ type })} disabled={busy} />
            <Choice label={t("Base join column")} value={join.baseColumn} options={options(baseColumns)}
              onChange={baseColumn => changeJoin({ baseColumn })} disabled={busy} />
            <Choice label={t("Joined column")} value={join.joinedColumn} options={options(joinedColumns)}
              onChange={joinedColumn => changeJoin({ joinedColumn })} disabled={busy || !joinedColumns.length} />
          </div>
          <p className="text-caption-1-regular text-text-secondary">
            {join.type === "left" ? "Keep every base row, even without a match." : "Keep only rows with a match."}
          </p>
          {joinError && <p role="alert" className="text-body-regular">{errorText(joinError)}</p>}
        </>}
      </div>
      <div className="builder-section">
        <div className="form-grid">
          <Choice label={t("Sort by")} value={query.sort} options={sortOptions.map(([id, label]) => [id, t(label)])} onChange={sort => change({ sort })} disabled={busy} />
          <Input label={t("Group limit")} type="number" min={1} max={500} value={query.limit} isDisabled={busy}
            onChange={limit => change({ limit })} />
          {!!dateColumns.length && <Choice label="Dashboard date column" value={query.dashboardDate}
            options={options(dateColumns)} placeholder="No date binding" disabled={busy}
            onChange={dashboardDate => change({ dashboardDate })} />}
          {!!query.dashboardDate && <Button variant="ghost" className="self-end" disabled={busy}
            onClick={() => change({ dashboardDate: "" })}>Clear date binding</Button>}
          {!!textColumns.length && <Choice label={t("Dashboard category column")}
            value={query.dashboardCategory ? `column:${query.dashboardCategory}` : "none"}
            options={[["none", "Unbound"], ...textColumns.map(column => [`column:${column.name}`, column.label ?? column.name])]}
            onChange={value => change({ dashboardCategory: value === "none" ? "" : value.slice(7) })} disabled={busy} />}
        </div>
      </div>
      {isPostgres(engine) && <QueryStages stages={stages} plan={stageTypes} busy={busy} baseReady={Boolean(runnable)}
        onPreview={previewStage} onChange={next => { setStages(next); setPreview(null); }} />}
      </details>
      <Button className="self-start" leadingIcon={Play} onClick={run} disabled={busy || !canRun}>{t("Run visual query")}</Button>
      {stagePreview && <StagePreview preview={stagePreview} close={() => setStagePreview(null)} />}
      {preview && <section className="flex flex-col gap-4" aria-label={t("Visual chart preview")}>
        <ChartPicker value={chartType} onChange={setChartType} disabled={busy} />
        <ChartSettings type={chartType} columns={preview.columns} x="group" y="value" settings={settings} setSettings={setSettings} disabled={busy} />
        <Chart result={preview} x="group" y="value" name="Visual chart preview" type={chartType} options={chartOptions} />
        <p className="text-caption-1-regular text-text-secondary">{preview.rows.length} groups</p>
        <ExportActions label="Export visual query result" endpoint="visual/preview/export"
          payload={{ ...preview.exportQuery, name }} disabled={busy} />
        <Input label={t("Question name")} value={name} onChange={setName} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canSave} onClick={() => save(true)}>{t("Save and add to dashboard")}</Button>
          <Button variant="secondary" disabled={!canSave} onClick={() => save(false)}>{t("Save as chart")}</Button>
        </div>
      </section>}
    </>}
  </section>;
}
