import React, { useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { useWorkspaceLanguage } from "./workspace-language";

export function ExportActions({ label, endpoint, payload, disabled }) {
  const { t } = useWorkspaceLanguage();
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState(null);

  async function download(format) {
    setPending(format);
    setNotice(null);
    try {
      const response = await fetch(`/api/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, format }),
      });
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event("datamoon:session-ended"));
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message ?? "The download failed.");
      }
      const filename = response.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename ? decodeURIComponent(filename) : `datamoon-results.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (response.headers.get("x-datamoon-truncated") === "true") {
        setNotice({ message: "Download reached the export limit. It contains only the first matching rows." });
      }
    } catch (error) {
      setNotice({ error: true, message: error.message });
    } finally {
      setPending(null);
    }
  }

  return <div className="flex flex-col gap-2" role="group" aria-label={label}>
    <div className="flex flex-wrap gap-2">
      {[["csv", "CSV"], ["xlsx", "Excel"]].map(([format, title]) =>
        <Button key={format} type="button" size="small" variant="secondary" disabled={disabled || Boolean(pending)}
          onClick={() => download(format)}>{t(pending === format ? `Preparing ${title}…` : `Download ${title}`)}</Button>)}
    </div>
    {notice && <p role={notice.error ? "alert" : "status"} className={notice.error
      ? "text-caption-1-regular text-text-error-primary"
      : "text-caption-1-regular text-text-secondary"}>{notice.message}</p>}
  </div>;
}
