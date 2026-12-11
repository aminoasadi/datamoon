import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { simpleChartCategoryTypes, simpleChartNumericTypes } from "../../../packages/simple-chart-fields.mjs";
import { Choice } from "./choice";
import { useWorkspaceLanguage } from "./workspace-language";

const chartTypes = [["bar", "Bar"], ["row", "Row"], ["table", "Table"]];
const aggregations = [["count", "Count rows"], ["sum", "Sum"], ["avg", "Average"]];
const tableKey = table => JSON.stringify([table.schema, table.name]);

export function SimpleDatabaseChart({ sources, initialSourceId, collection, dashboardId, request, Chart, onClose, onSaved }) {
  const { t, errorText, locale } = useWorkspaceLanguage();
  const [sourceId, setSourceId] = useState(() => sources.some(source => String(source.id) === initialSourceId)
    ? initialSourceId : String(sources[0].id));
  const [tables, setTables] = useState(null);
  const [selectedTable, setSelectedTable] = useState(null);
  const [columns, setColumns] = useState(null);
  const [groupBy, setGroupBy] = useState("");
  const [aggregation, setAggregation] = useState("count");
  const [measure, setMeasure] = useState("");
  const [type, setType] = useState("bar");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request(`sources/${sourceId}/tables`).then(value => { if (active) setTables(value); })
      .catch(err => { if (active) { setTables([]); setError(err.message); } });
    return () => { active = false; };
  }, [request, sourceId]);

  useEffect(() => {
    if (!selectedTable) return;
    let active = true;
    const params = new URLSearchParams({ schema: selectedTable.schema, table: selectedTable.name });
    request(`sources/${sourceId}/columns?${params}`).then(value => { if (active) setColumns(value); })
      .catch(err => { if (active) { setColumns([]); setError(err.message); } });
    return () => { active = false; };
  }, [request, sourceId, selectedTable]);

  const categoryColumns = (columns ?? []).filter(column => simpleChartCategoryTypes.has(column.type));
  const numericColumns = (columns ?? []).filter(column => simpleChartNumericTypes.has(column.type));
  const options = items => items.map(item => [item.name, item.name]);
  const ready = selectedTable && groupBy && (aggregation === "count" || measure);
  const definition = ready ? {
    sourceId: Number(sourceId), schema: selectedTable.schema, table: selectedTable.name,
    groupBy, aggregation, measure: aggregation === "count" ? "" : measure,
  } : null;

  function resetTable(table) {
    setSelectedTable(table);
    setColumns(null);
    setGroupBy("");
    setMeasure("");
    setAggregation("count");
    setPreview(null);
    setError("");
  }

  async function submit(action) {
    if (pending || !definition || (action === "save" && (!preview?.rows.length || !name.trim()))) return;
    setPending(action);
    setError("");
    if (action === "preview") setPreview(null);
    try {
      if (action === "preview") setPreview(await request("simple/charts/preview", definition));
      else {
        await request("simple/charts", { ...definition, collectionId: collection.id, dashboardId, name: name.trim(), chartType: type });
        onSaved();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(null);
    }
  }

  return <Modal isOpen size="lg" isDismissable={!pending} isKeyboardDismissDisabled={Boolean(pending)}
    onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <ModalHeader title={t("Add a chart from a database")}
      description={t("Choose a table, a measure, and a category. Preview the chart before adding it to {collection}.", { collection: collection.name })} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        <div className="form-grid">
          <Choice label={t("Data source")} value={sourceId} disabled={Boolean(pending)}
            options={sources.map(source => [String(source.id), source.name])}
            onChange={id => { if (id && id !== sourceId) { setSourceId(id); setTables(null); resetTable(null); } }} />
          <Choice label={t("Table")} value={selectedTable ? tableKey(selectedTable) : ""} disabled={Boolean(pending) || !tables?.length}
            options={(tables ?? []).map(table => [tableKey(table), `${table.schema}.${table.name}`])}
            onChange={key => resetTable(tables.find(table => tableKey(table) === key) ?? null)} />
          {columns?.length > 0 && <>
            <Choice label={t("Category")} value={groupBy} disabled={Boolean(pending) || !categoryColumns.length}
              options={options(categoryColumns)} onChange={value => { setGroupBy(value); setPreview(null); }} />
            <Choice label={t("Calculate")} value={aggregation} disabled={Boolean(pending)}
              options={aggregations.filter(([id]) => id === "count" || numericColumns.length).map(([id, label]) => [id, t(label)])}
              onChange={value => { setAggregation(value); setPreview(null); }} />
            {aggregation !== "count" && <Choice label={t("Measure column")} value={measure} disabled={Boolean(pending)}
              options={options(numericColumns)} onChange={value => { setMeasure(value); setPreview(null); }} />}
            <Choice label={t("Chart type")} value={type} disabled={Boolean(pending)}
              options={chartTypes.map(([id, label]) => [id, t(label)])} onChange={setType} />
          </>}
        </div>
        {(!tables || (selectedTable && !columns)) && <p role="status">{t("Loading database structure…")}</p>}
        {!error && tables?.length === 0 && <p role="status">{t("No readable tables found in this source.")}</p>}
        {!error && columns && categoryColumns.length === 0 && <p role="status">{t("No columns can be used as a category in this table.")}</p>}
        {error && <p className="notice" role="alert">{errorText(error)}</p>}
        <Button variant="secondary" className="self-start" disabled={Boolean(pending) || !ready}
          onClick={() => submit("preview")}>{t(pending === "preview" ? "Working…" : "Preview chart")}</Button>
        {preview && <section aria-label={t("Chart preview")} className="flex min-w-0 flex-col gap-3">
          {preview.rows.length ? <>
            <Chart name={t("Chart preview")} result={preview} x="group" y="value" type={type} height={220} />
            <p className="text-caption-1-regular text-text-secondary">{t("{count} categories shown", { count: preview.rows.length.toLocaleString(locale) })}</p>
            <Input label={t("Chart name")} maxLength={200} value={name} onChange={setName} isDisabled={Boolean(pending)} />
            <Button className="self-start" disabled={Boolean(pending) || !name.trim()}
              onClick={() => submit("save")}>{t(pending === "save" ? "Saving…" : "Save and add to dashboard")}</Button>
          </> : <p role="status">{t("No rows match the query.")}</p>}
        </section>}
      </div>
    </ModalBody>
  </Modal>;
}
