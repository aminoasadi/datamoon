import React, { useRef } from "react";
import { Eye, Plus, X } from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";
import { ChartTable } from "./chart-table";
import { aggregations, filterable, grains, numeric, operators, sortOptions, temporal } from "./query-controls.mjs";

const operations = [["filter", "Filter output"], ["summarize", "Group and summarize"], ["expression", "Custom expression"]];

export function stagePlan(stages, initialGroupType) {
  let types = new Map([["group", initialGroupType], ["value", "numeric"]]);
  return stages.map(stage => {
    const input = types;
    const typeOf = name => input.get(name);
    let valid;
    if (stage.kind === "expression") {
      const { name, left, right } = stage;
      valid = /^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(name) && !types.has(name) &&
        !["group", "value", "drill_key", "constructor", "prototype"].includes(name.toLowerCase()) &&
        numeric.has(typeOf(left)) && (right.kind === "field" ? numeric.has(typeOf(right.field)) :
          right.value.trim() && Number.isFinite(Number(right.value)));
      if (valid) types = new Map([...input, [name, "numeric"]]);
    } else if (stage.kind === "filter") {
      valid = stage.filters.length > 0 && stage.filters.every(filter => filterable.has(typeOf(filter.column)) &&
        (filter.value.trim() || !numeric.has(typeOf(filter.column)) && !temporal.has(typeOf(filter.column))));
    } else {
      valid = Boolean(typeOf(stage.groupBy)) && (!stage.grain || temporal.has(typeOf(stage.groupBy))) &&
        (stage.aggregation === "count" || numeric.has(typeOf(stage.measure)));
      types = new Map([["group", stage.grain ? "date" : typeOf(stage.groupBy)], ["value", "numeric"]]);
    }
    return { types: input, valid: Boolean(valid) };
  });
}

export function StagePreview({ preview, close }) {
  const title = `Stage ${preview.number} output`;
  return <Modal isOpen size="lg" onOpenChange={open => { if (!open) close(); }}>
    <ModalHeader title={title} description={`${preview.result.rows.length} groups`} />
    <ModalBody><ChartTable name={title} result={preview.result} /></ModalBody>
    <ModalFooter><Button variant="secondary" onClick={close}>Close</Button></ModalFooter>
  </Modal>;
}

export function QueryStages({ stages, plan, onChange, onPreview, busy, baseReady }) {
  const nextId = useRef(0);
  const newFilter = () => ({ id: nextId.current++, column: "value", operator: "gt", value: "" });
  function newStage(id, kind) {
    if (kind === "expression") return { id, kind, name: "", left: "value", operator: "divide", right: { kind: "number", value: "" } };
    return kind === "filter" ? { id, kind, filters: [newFilter()] } :
      { id, kind, groupBy: "group", aggregation: "sum", measure: "value", grain: "", sort: "group_asc" };
  }

  return <section className="builder-section" aria-label="Query stages">
    <div className="row-between">
      <h3 className="text-body-medium">Query stages</h3>
      <Button size="small" variant="secondary" leadingIcon={Eye} disabled={busy || !baseReady}
        onClick={() => onPreview(0)}>Preview stage 1</Button>
    </div>
    {stages.map((stage, index) => {
      const { types } = plan[index];
      const fields = [...types.keys()].map(name => [name, name === "group" ? "Group" : name === "value" ? "Value" : name]);
      const numericFields = fields.filter(([field]) => numeric.has(types.get(field)));
      const number = index + 2;
      const update = replacement => onChange(stages.map(item => item.id === stage.id ? replacement : item));
      const change = patch => update({ ...stage, ...patch });
      const updateFilter = (id, patch) => change({
        filters: stage.filters.map(filter => filter.id === id ? { ...filter, ...patch } : filter),
      });
      return <section className="builder-stage" key={stage.id} aria-label={`Stage ${number}`}>
        <div className="row-between">
          <div>
            <h4 className="text-body-medium">Stage {number}</h4>
            <p className="text-caption-1-regular text-text-secondary">Input: stage {number - 1} output</p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="small" variant="secondary" leadingIcon={Eye}
              disabled={busy || !baseReady || !plan.slice(0, index + 1).every(item => item.valid)}
              onClick={() => onPreview(index + 1)}>Preview stage {number}</Button>
            <Button iconOnly size="small" variant="ghost" leadingIcon={X} aria-label={`Remove stage ${number}`}
              disabled={busy} onClick={() => onChange(stages.filter(item => item.id !== stage.id))} />
          </div>
        </div>
        <Choice label="Operation" value={stage.kind} options={operations} disabled={busy}
          onChange={kind => update(newStage(stage.id, kind))} />
        {stage.kind === "expression" ? <div className="form-grid">
          <Input label="Calculated column name" placeholder="revenue_thousands" value={stage.name} isDisabled={busy}
            onChange={name => change({ name })} />
          <Choice label="Left operand" value={stage.left} options={numericFields} disabled={busy}
            onChange={left => change({ left })} />
          <Choice label="Arithmetic operator" value={stage.operator} disabled={busy}
            options={[["add", "Add (+)"], ["subtract", "Subtract (−)"], ["multiply", "Multiply (×)"], ["divide", "Divide (÷)"]]}
            onChange={operator => change({ operator })} />
          <Choice label="Right operand type" value={stage.right.kind} options={[["number", "Number"], ["field", "Output field"]]}
            disabled={busy} onChange={kind => change({ right: kind === "number" ? { kind, value: "" } : { kind, field: "value" } })} />
          {stage.right.kind === "number" ? <Input label="Right operand value" type="number" step="any"
            value={stage.right.value} isDisabled={busy} onChange={value => change({ right: { kind: "number", value } })} /> :
            <Choice label="Right operand field" value={stage.right.field} options={numericFields} disabled={busy}
              onChange={field => change({ right: { kind: "field", field } })} />}
          <p className="text-caption-1-regular text-text-secondary">Use a unique name starting with a letter. Names can contain letters, numbers, and underscores.</p>
        </div> : stage.kind === "filter" ? <>
          {stage.filters.map(filter => <div key={filter.id} className="builder-filter">
            <Choice label="Output field" value={filter.column}
              options={fields.filter(([field]) => filterable.has(types.get(field)))} disabled={busy}
              onChange={column => updateFilter(filter.id, { column, value: "" })} />
            <Choice label="Operator" value={filter.operator} options={operators} disabled={busy}
              onChange={operator => updateFilter(filter.id, { operator })} />
            <Input label="Filter value" type={types.get(filter.column) === "date" ? "date" : "text"}
              value={filter.value} isDisabled={busy} onChange={value => updateFilter(filter.id, { value })} />
            {stage.filters.length > 1 && <Button iconOnly variant="ghost" leadingIcon={X} aria-label="Remove output filter"
              disabled={busy} onClick={() => change({ filters: stage.filters.filter(item => item.id !== filter.id) })} />}
          </div>)}
          <Button size="small" variant="secondary" leadingIcon={Plus} className="self-start"
            disabled={busy || stage.filters.length >= 8}
            onClick={() => change({ filters: [...stage.filters, newFilter()] })}>Add output filter</Button>
        </> : <div className="form-grid">
          <Choice label="Group by output field" value={stage.groupBy} options={fields} disabled={busy}
            onChange={groupBy => change({ groupBy, grain: "" })} />
          <Choice label="Stage aggregation" value={stage.aggregation} options={aggregations} disabled={busy}
            onChange={aggregation => change({ aggregation })} />
          {stage.aggregation !== "count" && <Choice label="Numeric output field" value={stage.measure}
            options={numericFields} disabled={busy}
            onChange={measure => change({ measure })} />}
          {(temporal.has(types.get(stage.groupBy)) || stage.grain) && <Choice label="Stage date grouping" value={stage.grain || "none"}
            options={temporal.has(types.get(stage.groupBy)) ? grains : grains.slice(0, 1)} disabled={busy} onChange={grain => change({ grain: grain === "none" ? "" : grain })} />}
          <Choice label="Stage sort" value={stage.sort} options={sortOptions} disabled={busy}
            onChange={sort => change({ sort })} />
        </div>}
      </section>;
    })}
    <Button size="small" variant="secondary" className="self-start" leadingIcon={Plus}
      disabled={busy || stages.length >= 8} onClick={() => onChange([...stages, newStage(nextId.current++, "filter")])}>Add stage</Button>
  </section>;
}
