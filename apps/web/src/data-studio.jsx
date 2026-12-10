import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { Modal, ModalHeader, ModalFooter } from "@/components/base/modal/modal";
import { MetadataStatus, SourceCatalog } from "./source-catalog";
import { engineLabel } from "./source-engines.mjs";
import { Choice } from "./choice";

export function DataStudio({ workspace, admin, navigate, request }) {
  const [catalogId, setCatalogId] = useState(null);
  const catalog = workspace.sources.find(source => source.id === catalogId);
  const hasSource = workspace.sources.length > 0;
  const hasQuestion = workspace.questions.length > 0;
  const hasCard = workspace.questions.some(question => question.onDashboard);
  const steps = [
    ["Connect a data source", hasSource, admin ? "Data sources" : null],
    ["Explore a table and save a question", hasQuestion, hasSource ? "Visual builder" : null],
    ["Add a saved question to a dashboard", hasCard, hasQuestion ? "Dashboard" : null],
  ];
  const links = ["Schema viewer", "SQL questions", "Metrics", "Glossary", "Dependency explorer", "Dependency graph", ...(admin ? ["Data sources", "Data transforms"] : [])];
  return <div className="flex flex-col gap-4">
    <section className="panel">
      <h2 className="text-headline-medium">Workspace guide</h2>
      <p>{steps.filter(step => step[1]).length} of {steps.length} steps complete</p>
      <ol className="flex flex-col gap-2">
        {steps.map(([label, done, destination]) => <li key={label} className="row-between">
          <span>{label} · {done ? "Complete" : "Pending"}</span>
          {destination && <Button size="small" variant="secondary" onClick={() => navigate(destination)}>Open {destination}</Button>}
        </li>)}
      </ol>
    </section>
    <section className="panel">
      <h2 className="text-headline-medium">Connected data</h2>
      {hasSource ? <ul className="flex flex-col gap-3">{workspace.sources.map(source => <li key={source.id} className="row-between">
        <div><strong>{source.name}</strong> · {engineLabel(source.engine)}<MetadataStatus source={source} /></div>
        <Button size="small" variant="secondary" onClick={() => setCatalogId(source.id)}>Browse {source.name}</Button>
      </li>)}</ul> : <p>No data sources are available to your account.</p>}
    </section>
    {catalog && <SourceCatalog key={catalog.id} source={catalog} request={request} onClose={() => setCatalogId(null)} />}
    <section className="panel">
      <h2 className="text-headline-medium">Studio tools</h2>
      <div className="flex flex-wrap gap-2">{links.map(link =>
        <Button key={link} variant="secondary" onClick={() => navigate(link)}>{link}</Button>)}</div>
    </section>
  </div>;
}

const blank = { id: null, name: "", definition: "", aliases: "" };
export function Glossary({ collections, request, author }) {
  const { errorText } = useWorkspaceLanguage();
  const [selected, setSelected] = useState("");
  const collectionId = collections.some(item => String(item.id) === selected) ? selected : String(collections[0]?.id ?? "");
  const [terms, setTerms] = useState([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(blank);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setTerms([]);
    if (collectionId) request(`glossary/${collectionId}`).then(rows => { if (active) setTerms(rows); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [collectionId, request, revision]);

  async function mutate(remove) {
    setBusy(true);
    setError("");
    try {
      const scope = { collectionId: Number(collectionId), termId: remove ? removing.id : draft.id };
      await (remove ? request("glossary/remove", scope) : request("glossary/save", {
        ...scope, name: draft.name, definition: draft.definition, synonyms: draft.aliases.split(",").map(word => word.trim()).filter(Boolean),
      }));
      setRemoving(null);
      setDraft(blank);
      setRevision(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const search = query.trim().toLowerCase();
  const visible = terms.filter(term => [term.name, term.definition, ...term.synonyms].some(value => value.toLowerCase().includes(search)));
  return <section className="panel">
    <Choice label="Collection" value={collectionId} options={collections.map(item => [String(item.id), item.name])}
      disabled={busy} onChange={value => { setSelected(value); setDraft(blank); setError(""); }} />
    <Input label="Search glossary" value={query} onChange={setQuery} />
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    <ul className="flex flex-col gap-3">
      {visible.map(term => <li key={term.id} className="panel">
        <h2 dir="auto" className="text-headline-medium">{term.name}</h2>
        <p dir="auto" className="whitespace-pre-wrap">{term.definition}</p>
        {term.synonyms.length > 0 && <p dir="auto">Synonyms · {term.synonyms.join(", ")}</p>}
        {term.owner && <p>Owner · {term.owner}</p>}
        {author && term.editable && <div className="flex gap-2">
          <Button size="small" variant="secondary" disabled={busy} onClick={() => setDraft({ ...term, aliases: term.synonyms.join(", ") })}>Edit</Button>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => setRemoving(term)}>Remove</Button>
        </div>}
      </li>)}
    </ul>
    {!visible.length && <p>No matching terms.</p>}
    {author && collectionId && <form className="panel" onSubmit={event => { event.preventDefault(); void mutate(false); }}>
      <h2 className="text-headline-medium">{draft.id ? "Edit term" : "New term"}</h2>
      <Input label="Term" value={draft.name} maxLength={100} onChange={name => setDraft(current => ({ ...current, name }))} />
      <Textarea label="Definition" value={draft.definition} maxLength={3000} onChange={definition => setDraft(current => ({ ...current, definition }))} />
      <Input label="Synonyms (comma-separated)" value={draft.aliases} onChange={aliases => setDraft(current => ({ ...current, aliases }))} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !draft.name.trim() || !draft.definition.trim()}>Save term</Button>
        {draft.id && <Button type="button" variant="secondary" onClick={() => setDraft(blank)}>Cancel edit</Button>}
      </div>
    </form>}
    {removing && <Modal isOpen onOpenChange={open => { if (!open && !busy) setRemoving(null); }}>
      <ModalHeader title="Remove glossary term?" description={removing.name} />
      {error && <p className="notice" role="alert">{errorText(error)}</p>}
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={() => setRemoving(null)}>Cancel</Button>
        <Button variant="danger" disabled={busy} onClick={() => mutate(true)}>Remove term</Button>
      </ModalFooter>
    </Modal>}
  </section>;
}
