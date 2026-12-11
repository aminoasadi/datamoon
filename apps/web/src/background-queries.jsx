import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { useWorkspaceLanguage } from "./workspace-language";

export function BackgroundQueries({ request, input, disabled, onResult }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = () => request("background-queries");

  useEffect(() => {
    let active = true;
    const poll = () => load()
      .then(rows => { if (active) setJobs(rows); })
      .catch(error => { if (active) setError(error.message); });
    void poll();
    const timer = setInterval(poll, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [request]);

  async function act(callback) {
    setBusy(true);
    setError("");
    try { await callback(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  const labels = { queued: "Queued", running: "Running", succeeded: "Complete", failed: "Failed" };
  return <div className="flex flex-col items-start gap-2">
    <Button variant="secondary" onClick={() => act(async () => {
      await request("background-queries", input);
      setJobs(await load());
    })} disabled={disabled || busy || !input.sourceId || !input.sql.trim()}>{t("Run in background")}</Button>
    {!!jobs.length && <details className="builder-advanced w-full">
      <summary className="text-body-medium">{t("Background queries")} · {jobs.length}</summary>
      <ul className="builder-section">
        {jobs.map(job => <li key={job.id} className="question-row">
          <span><bdi>{job.sourceName}</bdi> · #{job.id} · {t(labels[job.status])}
            {job.error && <> · {errorText(job.error)}</>}</span>
          {job.status === "succeeded" && <Button size="small" variant="secondary" disabled={busy || disabled} onClick={() => act(async () => {
            const complete = await request(`background-queries/${job.id}`);
            onResult(complete.input, complete.result, complete.id);
          })}>{t("Open result")}</Button>}
        </li>)}
      </ul>
    </details>}
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
  </div>;
}
