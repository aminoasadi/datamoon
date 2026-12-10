import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { ArrowRight, Database, Search, Table2 } from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { ChartTable } from "./chart-table";
import { Choice } from "./choice";
import { engineLabel } from "./source-engines.mjs";
import { MetadataStatus } from "./source-catalog";

const tableKey = table => JSON.stringify([table.schema, table.name]);

function RelationshipGraph({ table, relationships, onSelect }) {
  const incoming = new Map();
  const outgoing = new Map();
  let self = 0;
  const center = tableKey(table);
  for (const row of relationships) {
    const from = { schema: row.fromSchema, name: row.fromTable };
    const to = { schema: row.toSchema, name: row.toTable };
    const fromKey = tableKey(from);
    const toKey = tableKey(to);
    if (fromKey === center && toKey === center) {
      self++;
      continue;
    }
    const [side, key, target] = fromKey === center ? [outgoing, toKey, to] : [incoming, fromKey, from];
    const previous = side.get(key);
    side.set(key, { table: target, count: (previous?.count ?? 0) + 1 });
  }

  return <div className="schema-graph" role="group" aria-label="Relationship graph">
    <div className="schema-graph-grid">
      {[
        ["Incoming", incoming],
        ["Selected table", new Map([[center, { table, count: self }]])],
        ["Outgoing", outgoing],
      ].map(([label, nodes], index) => <section className={`schema-graph-lane schema-graph-lane-${index}`} key={label} aria-label={label}>
        <h3 className="text-caption-1-medium text-text-secondary">{label}</h3>
        {nodes.size === 0 && <p className="text-caption-1-regular text-text-secondary">No {label.toLowerCase()} links</p>}
        {[...nodes].map(([key, node]) => <div className="schema-graph-node" key={key}>
          {index === 1 ? <div className="schema-graph-center">
            <Table2 size={16} aria-hidden="true" />
            <span className="text-body-medium break-all">{node.table.schema}.{node.table.name}</span>
            {node.count > 0 && <p className="text-caption-1-regular">{node.count} {node.count === 1 ? "self-reference" : "self-references"}</p>}
          </div> : <>
            <Button variant="secondary" size="small" leadingIcon={Table2} className="schema-graph-link"
              onClick={() => onSelect(node.table)}>Open {node.table.schema}.{node.table.name}</Button>
            <span className="schema-graph-link-count text-caption-1-regular text-text-secondary">
              {node.count} {node.count === 1 ? "foreign key" : "foreign keys"}
            </span>
          </>}
        </div>)}
      </section>)}
    </div>
  </div>;
}

function TableRelationships({ source, table, request, onSelect, view, setView }) {
  const { errorText } = useWorkspaceLanguage();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ schema: table.schema, table: table.name });
    request(`sources/${source}/relationships?${params}`).then(result => {
      if (active) setData(result);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [source, table, request]);

  return <section className="panel" aria-label="Foreign key relationships">
    <div className="row-between">
      <h2 className="text-headline-medium">Foreign key relationships</h2>
      {data?.relationships.length > 0 && <div className="flex gap-2" role="group" aria-label="Relationship view">
        {[["details", "Details"], ["graph", "Graph"]].map(([key, label]) => <Button key={key} variant={view === key ? "secondary" : "ghost"}
          size="small" aria-pressed={view === key} onClick={() => setView(key)}>{label}</Button>)}
      </div>}
    </div>
    {error ? <p role="alert" className="notice">{errorText(error)}</p>
      : !data ? <p role="status">Loading relationships…</p>
        : !data.synced ? <p>Sync source metadata to view relationships.</p>
          : !data.relationships.length ? <p className="text-text-secondary">No visible foreign key relationships.</p>
            : view === "graph" ? <RelationshipGraph table={table} relationships={data.relationships} onSelect={onSelect} />
              : data.relationships.map(row => {
              const outgoing = row.fromSchema === table.schema && row.fromTable === table.name;
              const self = outgoing && row.toSchema === table.schema && row.toTable === table.name;
              const target = outgoing ? { schema: row.toSchema, name: row.toTable } : { schema: row.fromSchema, name: row.fromTable };
              return <article key={JSON.stringify([row.fromSchema, row.fromTable, row.name])} className="question-row">
                <div className="min-w-0 flex-1">
                  <h3 className="text-body-medium break-all">{row.name}</h3>
                  <p className="text-caption-1-medium text-text-secondary">{self ? "Self-reference" : outgoing ? "Outgoing" : "Incoming"}</p>
                  <ul className="mt-2 flex flex-col gap-1 text-caption-1-regular">
                    {row.fromColumns.map((column, index) => <li key={index} className="flex flex-wrap items-center gap-2">
                      <code className="break-all">{row.fromSchema}.{row.fromTable}.{column}</code><ArrowRight size={13} aria-label="references" />
                      <code className="break-all">{row.toSchema}.{row.toTable}.{row.toColumns[index]}</code>
                    </li>)}
                  </ul>
                </div>
                {!self && <Button size="small" variant="secondary" onClick={() => onSelect(target)}>Open {target.schema}.{target.name}</Button>}
              </article>;
            })}
  </section>;
}

function TableColumns({ source, table, request, revision }) {
  const { errorText } = useWorkspaceLanguage();
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ schema: table.schema, table: table.name });
    request(`sources/${source}/columns?${params}`).then(rows => {
      if (active) setResult(rows);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [source, table, request, revision]);

  return <section className="panel">
    <div className="flex items-center gap-2">
      <Table2 size={18} aria-hidden="true" />
      <h2 className="text-headline-medium break-all">{table.schema}.{table.name}</h2>
    </div>
    {error ? <p role="alert" className="notice">{errorText(error)}</p> : result === null
      ? <p role="status">Loading columns…</p>
      : <ChartTable name={`Columns in ${table.schema}.${table.name}`} result={{ columns: ["Column", "Type"],
          rows: result.map(column => ({ Column: column.name, Type: column.type })) }} />}
  </section>;
}

function SourceSchema({ source, request, refreshWorkspace }) {
  const { errorText } = useWorkspaceLanguage();
  const [tables, setTables] = useState(null);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [relationshipView, setRelationshipView] = useState("details");

  useEffect(() => {
    let active = true;
    request(`sources/${source.id}/tables`).then(result => {
      if (active) setTables(result);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request, source.id, source.catalogVersion, revision]);

  const query = search.trim().toLowerCase();
  const groups = new Map();
  for (const table of tables ?? []) {
    if (!`${table.schema}.${table.name}`.toLowerCase().includes(query)) continue;
    const entries = groups.get(table.schema) ?? [];
    entries.push(table);
    groups.set(table.schema, entries);
  }
  const picked = tables?.find(table => tableKey(table) === selected) ?? tables?.[0];

  async function refresh() {
    setError("");
    setTables(null);
    try { await refreshWorkspace(); }
    catch (error) { setError(error.message); }
    finally { setRevision(value => value + 1); }
  }

  return <div className="schema-viewer-grid">
    <section className="panel">
      <div className="row-between">
        <h2 className="text-headline-medium">Tables</h2>
        <Button variant="secondary" size="small" onClick={refresh} disabled={tables === null && !error}>Refresh catalog</Button>
      </div>
      <MetadataStatus source={source} />
      <Input label="Find a table" leadingIcon={Search} value={search} onChange={setSearch} />
      {error && <p className="notice" role="alert">{errorText(error)}</p>}
      {tables === null ? !error && <p role="status">Loading tables…</p> :
        groups.size ? <div className="schema-table-list">
          {[...groups].map(([schema, entries]) => <section key={schema} aria-label={schema} className="flex flex-col gap-1">
            <h3 className="text-caption-1-medium text-text-secondary px-2 break-all">{schema}</h3>
            {entries.map(table => <Button key={tableKey(table)} variant={picked === table ? "secondary" : "ghost"} size="small" leadingIcon={Table2}
              className="schema-table-button" aria-pressed={picked === table} onClick={() => setSelected(tableKey(table))}>{table.name}</Button>)}
          </section>)}
        </div> : <p role="status">{query ? "No tables match your search." : "No readable tables."}</p>}
    </section>
    {picked && <div className="flex min-w-0 flex-col gap-4" key={`${tableKey(picked)}:${source.catalogVersion}:${revision}`}>
      <TableColumns source={source.id} table={picked} request={request} revision={revision} />
      <TableRelationships source={source.id} table={picked} request={request} view={relationshipView} setView={setRelationshipView} onSelect={target => {
        setSearch("");
        setSelected(tableKey(target));
      }} />
    </div>}
  </div>;
}

export function SchemaViewer({ sources, request, refreshWorkspace }) {
  const [sourceId, setSourceId] = useState("");
  const source = sources.find(item => String(item.id) === sourceId) ?? sources[0];
  return <div className="flex flex-col gap-4">
    {source ? <>
      <div className="row-between">
        <Choice label="Data source" value={String(source.id)} options={sources.map(item => [String(item.id), item.name])}
          onChange={setSourceId} />
        <p className="flex items-center gap-2 text-caption-1-medium text-text-secondary">
          <Database size={15} aria-hidden="true" />{engineLabel(source.engine)}
        </p>
      </div>
      <SourceSchema key={source.id} source={source} request={request} refreshWorkspace={refreshWorkspace} />
    </> : <p className="notice" role="status">No data sources are available to your account.</p>}
  </div>;
}
