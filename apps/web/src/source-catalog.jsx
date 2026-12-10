import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";

const tableKey = table => JSON.stringify([table.schema, table.name]);

export function MetadataStatus({ source }) {
  const localDate = useWorkspaceTime();
  return <div className="flex flex-col gap-1 text-caption-1-regular text-text-secondary" aria-label="Metadata status">
    {source.syncFailed && <p className="text-text-error-primary">Metadata sync failed. The last successful catalog is retained.</p>}
    {source.lastSyncSuccess ? <>
      <p>{source.tableCount} {source.tableCount === 1 ? "table" : "tables"} · {source.columnCount} {source.columnCount === 1 ? "column" : "columns"}</p>
      <p>Last synced {localDate(source.lastSyncSuccess)}</p>
      {source.lastCatalogChange && <p>Last change {localDate(source.lastCatalogChange)}</p>}
    </> : <p>No completed metadata sync yet.</p>}
    {source.nextSync && <p>Next sync {localDate(source.nextSync)}</p>}
  </div>;
}

export function SourceCatalog({ source, request, onClose }) {
  const { errorText } = useWorkspaceLanguage();
  const [tables, setTables] = useState(null);
  const [key, setKey] = useState("");
  const [columns, setColumns] = useState(null);
  const [error, setError] = useState("");
  const picked = tables?.find(table => tableKey(table) === key);
  const { id, catalogVersion } = source;
  useEffect(() => {
    let active = true;
    setError("");
    request(`sources/${id}/tables`).then(data => {
      if (!active) return;
      setTables(data);
      setKey(current => data.some(table => tableKey(table) === current) ? current :
        data.length ? tableKey(data[0]) : "");
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [id, catalogVersion, request]);

  useEffect(() => {
    if (!picked) return;
    let active = true;
    setColumns(null);
    const search = new URLSearchParams({ schema: picked.schema, table: picked.name });
    request(`sources/${id}/columns?${search}`).then(result => {
      if (!active) return;
      setColumns(result);
      setError("");
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [id, picked, request]);

  return <Modal isOpen size="lg" onOpenChange={open => { if (!open) onClose(); }}>
    <ModalHeader title={`Catalog · ${source.name}`} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        <MetadataStatus source={source} />
        {error ? <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p> :
          tables === null ? <p role="status">Loading tables…</p> : tables.length ? <>
            <Choice label="Catalog table" value={key} options={tables.map(table => [tableKey(table), `${table.schema}.${table.name}`])}
              onChange={setKey} />
            {columns ? <ChartTable name="Synced columns" result={{ columns: ["name", "type"], rows: columns }} />
              : <p role="status">Loading columns…</p>}
          </> : <p className="text-body-regular">No readable tables.</p>}
      </div>
    </ModalBody>
    <ModalFooter><Button variant="secondary" onClick={onClose}>Close</Button></ModalFooter>
  </Modal>;
}
