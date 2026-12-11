import React from "react";
import { useWorkspaceLanguage } from "./workspace-language";

export function MetricSources({ sources, showName = true }) {
  const { t, locale } = useWorkspaceLanguage();
  if (!sources?.length) return null;
  return <ul className="flex flex-col gap-1 text-caption-1-regular text-text-secondary" aria-label={t("Metric sources")}>
    {sources.map(metric => {
      const { provenance } = metric;
      const repo = provenance?.repository;
      const commit = provenance?.commit;
      const path = provenance?.path;
      const link = /^https:\/\/github[.]com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) &&
        /^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(commit) && path &&
        `${repo}/blob/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`;
      return <li key={metric.id}>
        {showName && <><bdi>{metric.name}</bdi> · </>}{metric.revision == null ? t("Unreviewed definition") : `${t("Approved revision")} ${Number(metric.revision).toLocaleString(locale)}`}
        {metric.modelName && <> · <bdi>{metric.modelName}</bdi></>}
        {metric.sourceName && <> · <bdi>{metric.sourceName}</bdi></>}
        {link && <> · <a className="underline" target="_blank" rel="noreferrer" href={link}>{t("Git source")}</a></>}
        {provenance?.dbtId && <> · <bdi>{provenance.dbtId}</bdi></>}
      </li>;
    })}
  </ul>;
}
