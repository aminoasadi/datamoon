import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";

export function ModelsDialog({ request, sourceId, question, onClose, onInsert, onCreated }) {
  const { errorText } = useWorkspaceLanguage();
  const [models, setModels] = useState(null);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState(question?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (question) return;
    let active = true;
    request(`models/${sourceId}`).then(rows => {
      if (!active) return;
      setModels(rows);
      setSelected(rows.length ? String(rows[0].id) : "");
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [question, sourceId, request]);

  async function submit(event) {
    event.preventDefault();
    if (!question) {
      if (selected) onInsert(`{{model: ${selected}}} AS model_${selected}`);
      return;
    }
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const model = await request("models", { questionId: question.id, name: name.trim() });
      onCreated(model);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal isOpen size="sm" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form onSubmit={submit}>
      <ModalHeader title={question ? "Create model" : "Insert a model"}
        description={question ? "Save this query as a reusable dataset in the same collection. Use SQL without parameters."
          : "Insert a dataset as a table expression after FROM or JOIN."} />
      <ModalBody>
        <div className="flex flex-col gap-3">
          {question ? <Input label="Model name" value={name} onChange={setName} maxLength={120} isDisabled={busy} />
            : models?.length ? <Choice label="Model" value={selected} onChange={setSelected}
              options={models.map(model => [String(model.id), `${model.name} · ${model.collection}`])} />
            : !error && <p role="status">{models ? "No models on this source." : "Loading models…"}</p>}
          {error && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy || (question ? !name.trim() : !selected)}>
          {question ? "Save model" : "Insert model"}
        </Button>
      </ModalFooter>
    </form>
  </Modal>;
}
