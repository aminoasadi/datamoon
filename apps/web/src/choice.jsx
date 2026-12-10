import React from "react";
import { Select, SelectItem } from "@/components/base/select/select";

export function Choice({ label, value, options, onChange, disabled, placeholder = "Select…" }) {
  return <Select label={label} selectedKey={value || null} onSelectionChange={key => onChange(key ?? "")}
    placeholder={placeholder} isDisabled={disabled} className="min-w-0" triggerClassName="w-full" popoverClassName="min-w-(--trigger-width)">
    {options.map(([id, title]) => <SelectItem key={id} id={id} textValue={title}>{title}</SelectItem>)}
  </Select>;
}
