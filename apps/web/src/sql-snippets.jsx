import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Textarea } from "@/components/base/textarea/textarea";
import { Choice } from "./choice";

export function SqlSnippets({ request, dialect, selectedSql, onInsert, onClose }) {
  const { errorText } = useWorkspaceLanguage();
  const [snippets, setSnippets] = useState([]);
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(Boolean(selectedSql.trim()));
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [description, setDescription] = useState("");
  const [sql, setSql] = useState(selectedSql);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const visible = snippets.filter(item => `${item.name} ${item.description ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const snippet = visible.find(item => item.name === selected) ?? visible[0];

  useEffect(() => {
    let active = true;
    request("snippets").then(rows => {
      if (!active) return;
      setSnippets(rows);
      setSelected(rows[0]?.name ?? "");
    }).catch(error => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [request]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const row = await request("snippets", { name: name.trim(), sql, dialect, description });
      setSnippets(current => [...current, row].sort((a, b) => a.name.localeCompare(b.name)));
      setSelected(row.name);
      setName("");
      setDescription("");
      setSearch("");
      setSql("");
      setCreating(false);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return <Modal isOpen size="lg" onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <ModalHeader title={creating ? "New SQL snippet" : "SQL snippets"}
      description={creating ? "Save a SQL fragment for other workspace authors to reuse." :
        "Insert a reference to a saved fragment at the cursor."} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        {!creating && !loading && snippets.length > 0 && <Input label="Search snippets" value={search} onChange={setSearch} />}
        {creating ? <>
          <Input label="Snippet name" value={name} onChange={setName} maxLength={63} isDisabled={saving}
            hint="Start with a lowercase letter. Use lowercase letters, digits, and underscores." />
          <Input label="Description" value={description} onChange={setDescription} maxLength={500} isDisabled={saving} />
          <Textarea label="Snippet SQL" value={sql} onChange={setSql} rows={6} maxLength={10000}
            className="sql-field" isDisabled={saving} />
        </> : loading ? <p role="status">Loading snippets…</p> : snippet ? <>
          <Choice label="Saved snippet" value={snippet.name} onChange={setSelected}
            options={visible.map(item => [item.name, item.name])} />
          {snippet.description && <p dir="auto">{snippet.description}</p>}
          <Textarea label="Saved SQL" value={snippet.sql} rows={6} className="sql-field" isReadOnly />
        </> : !error && <p className="text-body-regular text-text-secondary">{snippets.length ? "No matching snippets." : "No SQL snippets saved yet."}</p>}
        {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
      </div>
    </ModalBody>
    <ModalFooter>
      {creating ? <>
        <Button variant="secondary" disabled={saving} onClick={() => { setError(""); setCreating(false); }}>Back to snippets</Button>
        <Button disabled={loading || saving || !/^[a-z][a-z0-9_]{0,62}$/.test(name.trim()) || !sql.trim()}
          onClick={save}>{saving ? "Saving…" : "Save snippet"}</Button>
      </> : <>
        <Button variant="secondary" disabled={loading} onClick={() => { setError(""); setCreating(true); }}>New snippet</Button>
        <Button disabled={!snippet} onClick={() => onInsert(`{{snippet: ${snippet.name}}}`)}>Insert snippet</Button>
      </>}
    </ModalFooter>
  </Modal>;
}
