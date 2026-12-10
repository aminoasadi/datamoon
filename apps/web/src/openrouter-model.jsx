import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Choice } from "./choice";

export function OpenRouterModel({ active, request, value, onChange, disabled }) {
  const { errorText } = useWorkspaceLanguage();
  const [models, setModels] = useState(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active || disabled) return;
    let current = true;
    request("ai/models").then(result => {
      if (current) { setModels(result); setError(""); }
    }).catch(error => {
      if (current) setError(error.message);
    });
    return () => { current = false; };
  }, [active, disabled, attempt, request]);

  const query = search.trim().toLowerCase();
  const matches = (models ?? []).filter(({ id, name }) => id.toLowerCase().includes(query) || name.toLowerCase().includes(query));
  const options = matches.map(({ id, name }) => [id, id === "openrouter/auto" ? name : `${name} · ${id}`]);
  if (value && !options.some(([id]) => id === value)) {
    options.unshift([value, models?.find(model => model.id === value)?.name ?? value]);
  }

  return <div className="flex min-w-0 flex-col gap-2">
    <Input label="Search OpenRouter models" placeholder="Search by name or provider" value={search} onChange={setSearch} isDisabled={disabled} />
    <Choice label="OpenRouter model" options={options} value={value} onChange={onChange} disabled={disabled}
      placeholder="Select a model" />
    {models && query && !matches.length && <p role="status" className="text-caption-1-regular">No matching models.</p>}
    {!models && active && !disabled && !error && <p role="status" className="text-caption-1-regular">Loading OpenRouter models…</p>}
    {error && <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-caption-1-regular">{errorText(error)}</p>
      <Button type="button" size="small" variant="secondary" disabled={disabled} onClick={() => { setError(""); setAttempt(n => n + 1); }}>Retry model list</Button>
    </div>}
    <details className="text-caption-1-regular text-text-secondary">
      <summary className="cursor-pointer">Enter a model ID manually</summary>
      <Input label="Model ID" maxLength={150} value={value} onChange={onChange} isDisabled={disabled} />
    </details>
  </div>;
}
