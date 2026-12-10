import React, { useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";

const maxBytes = 5 * 1024 * 1024;
const tablePattern = /^[a-z][a-z0-9_]{0,62}$/;

export function CsvImport({ onClose, onImported }) {
  const { errorText } = useWorkspaceLanguage();
  const [file, setFile] = useState(null);
  const [table, setTable] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  function chooseFile(selected) {
    const derived = selected.name.replace(/\.csv$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const name = /^[a-z]/.test(derived) ? derived : derived ? `upload_${derived}` : "uploaded_data";
    setFile(selected);
    setTable(name.slice(0, 63));
    setError("");
  }

  async function upload(event) {
    event.preventDefault();
    if (!file || !tablePattern.test(table) || pending) return;
    setPending(true);
    setError("");
    try {
      const query = new URLSearchParams({ table });
      const response = await fetch(`/api/csv/import?${query}`, {
        method: "POST", headers: { "Content-Type": "text/csv" }, body: file,
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event("datamoon:session-ended"));
        throw new Error(result.message ?? "The CSV could not be imported.");
      }
      await onImported(result);
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return <Modal isOpen size="lg" isDismissable={!pending} isKeyboardDismissDisabled={pending}
    onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <form onSubmit={upload}>
      <ModalHeader title="Import CSV" description="Use a UTF-8 CSV with a header row. Imported tables are stored in the CSV uploads source." />
      <ModalBody>
        <div className="flex flex-col gap-4">
          <FileUpload allowedExtensions={["csv"]} maxBytes={maxBytes} onFileSelect={chooseFile} disabled={pending} />
          {file && <p className="text-body-medium break-all">{file.name} · {formatFileSize(file.size)}</p>}
          <Input label="Table name" value={table} onChange={setTable} maxLength={63} isDisabled={pending}
            isInvalid={Boolean(table) && !tablePattern.test(table)}
            hint="Start with a lowercase letter. Use lowercase letters, numbers, and underscores." />
          {error && <p className="text-body-regular text-text-error-primary" role="alert">{errorText(error)}</p>}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button>
        <Button type="submit" disabled={pending || !file || !tablePattern.test(table)}>
          {pending ? "Importing…" : "Import table"}
        </Button>
      </ModalFooter>
    </form>
  </Modal>;
}
