import React, { useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { version } from "../../../package.json";

const guides = [
  { title: "Start a self-hosted instance", text: "From your DataMoon checkout, run docker compose up --build -d and open the published local port. On a fresh instance, complete the administrator setup." },
  { title: "Connect a database", text: "Open Data sources, enter your connection details with a read-only database account, and test the connection. Sync metadata after adding tables or columns.", page: "Data sources" },
  { title: "Build a dashboard", text: "In Simple mode, choose Add dashboard and try a template with sample data or upload your own file. In Advanced mode, run a question, save it as a chart, and add it to the dashboard.", page: "Dashboard" },
  { title: "Troubleshoot failures", text: "For failed scans or scheduled work, check Jobs. For unexpected application errors, check Application logs and note when the failure occurred.", page: "Jobs" },
];

export function WorkspaceHelp({ onNavigate }) {
  const { t } = useWorkspaceLanguage();
  const [health, setHealth] = useState("Not checked");
  const [checking, setChecking] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");

  async function checkHealth() {
    setChecking(true);
    setCopyStatus("");
    try {
      const response = await fetch("/healthz", { cache: "no-store", signal: AbortSignal.timeout(5000) });
      const result = await response.json();
      setHealth(response.ok && result.status === "ok" ? "Healthy" : "Unavailable");
    } catch {
      setHealth("Unavailable");
    } finally {
      setChecking(false);
    }
  }

  async function copyDiagnostics() {
    try {
      await navigator.clipboard.writeText(`DataMoon web version: ${version}\nService and application database: ${health}\nReported at: ${new Date().toISOString()}`);
      setCopyStatus("Diagnostics copied.");
    } catch {
      setCopyStatus("Could not copy diagnostics. Select the version and status above to copy them manually.");
    }
  }

  return <div className="flex flex-col gap-4">
    <section className="panel">
      <h2 className="text-headline-medium">{t("Instance diagnostics")}</h2>
      <p className="text-body-regular">{t("Web version")} {version}</p>
      <p role="status" className="text-body-regular">{t("Service and application database:")} {t(checking ? "Checking…" : health)}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="small" variant="secondary" disabled={checking} onClick={checkHealth}>{t("Check status")}</Button>
        <Button size="small" variant="secondary" disabled={checking} onClick={copyDiagnostics}>{t("Copy diagnostics")}</Button>
      </div>
      {copyStatus && <p role="status" className="text-caption-1-regular text-text-secondary">{t(copyStatus)}</p>}
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      {guides.map(({ title, text, page }) => <section className="panel" key={title}>
        <h2 className="text-headline-medium">{title}</h2>
        <p className="text-body-regular">{text}</p>
        {page && <Button size="small" variant="secondary" className="self-start"
          onClick={() => onNavigate(page, true)}>{t("Open")} {page}</Button>}
      </section>)}
    </div>
  </div>;
}
