import React from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Choice } from "./choice";

const types = [["text", "Text"], ["number", "Number"], ["date", "Date"], ["boolean", "Boolean"]];
const bindings = {
  text: [["category", "Category"]],
  date: [["start", "Start date"], ["end", "End date"]],
  number: [],
  boolean: [],
};
const validName = /^[a-z][a-z0-9_]{0,62}$/;

export function SqlParameters({ value, onChange, onInsert, busy }) {
  function add() {
    const names = new Set(value.map(parameter => parameter.name));
    let index = 1;
    while (names.has(`parameter_${index}`)) index++;
    onChange([...value, { name: `parameter_${index}`, type: "text", defaultValue: null, binding: "" }]);
  }

  return <section className="builder-section" aria-label="SQL parameters">
    <div className="row-between">
      <h3 className="text-body-medium">SQL parameters</h3>
      <Button size="small" variant="secondary" disabled={busy || value.length >= 20} onClick={add}>Add parameter</Button>
    </div>
    {value.length > 0 && <p className="text-caption-1-regular text-text-secondary">
      Use <code>{"{{parameter_name}}"}</code> in SQL without quotes. A dashboard filter overrides the default when it has a value.
    </p>}
    {value.map((parameter, index) => {
      const field = index + 1;
      const update = patch => onChange(value.map((item, i) => i === index ? { ...item, ...patch } : item));
      const nameValid = validName.test(parameter.name) && value.filter(item => item.name === parameter.name).length === 1;
      return <section key={index} aria-label={`SQL parameter ${field}`} className="builder-stage">
        <div className="form-grid">
          <Input label="Parameter name" value={parameter.name} onChange={name => update({ name })} maxLength={63}
            isDisabled={busy} isInvalid={!nameValid} hint="Use a unique lowercase name with letters, digits, or underscores." />
          <Choice label="Parameter type" value={parameter.type} options={types} disabled={busy}
            onChange={type => update({ type, defaultValue: null, binding: "" })} />
          {parameter.type === "boolean" ? <Choice label="Default value" value={parameter.defaultValue ?? "none"} disabled={busy}
            options={[["none", "No default"], ["true", "True"], ["false", "False"]]}
            onChange={defaultValue => update({ defaultValue: defaultValue === "none" ? null : defaultValue })} /> :
            <Input label="Default value" value={parameter.defaultValue ?? ""} isDisabled={busy}
              type={parameter.type === "date" ? "date" : "text"}
              onChange={defaultValue => update({ defaultValue: defaultValue === "" ? null : defaultValue })} />}
          <Choice label="Dashboard filter" value={parameter.binding || "none"} disabled={busy}
            options={[["none", "Unbound"], ...bindings[parameter.type], ["custom", "Named dashboard filter"]]}
            onChange={binding => update({ binding: binding === "none" ? "" : binding })} />
        </div>
        <div className="flex flex-wrap gap-2">
          {onInsert && <Button size="small" variant="secondary" disabled={busy || !nameValid}
            onClick={() => onInsert(`{{${parameter.name}}}`)}>Insert parameter</Button>}
          <Button size="small" variant="ghost" disabled={busy}
            onClick={() => onChange(value.filter((_, i) => i !== index))}>Remove parameter</Button>
        </div>
      </section>;
    })}
  </section>;
}
