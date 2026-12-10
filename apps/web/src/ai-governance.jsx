import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Choice } from "./choice";
import { Input } from "@/components/base/input/input";

function PolicyForm({ account, request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [enabled, setEnabled] = useState(account.enabled);
  const [limit, setLimit] = useState(account.dailyLimit === null ? "" : String(account.dailyLimit));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const dailyLimit = limit.trim() === "" ? null : Number(limit);
  const valid = dailyLimit === null || (Number.isInteger(dailyLimit) && dailyLimit >= 1 && dailyLimit <= 100000);

  async function save(event) {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setStatus("");
    setError("");
    try {
      await request("ai/governance", { userId: account.id, enabled, dailyLimit });
      setStatus("Policy saved.");
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return <form className="panel" onSubmit={save} aria-label={account.email}>
    <div className="row-between">
      <div>
        <h2 className="text-headline-medium">{account.name}</h2>
        <p className="text-caption-1-regular text-text-secondary">{account.email} · {account.role}</p>
      </div>
      <p className="text-body-medium">{account.usedToday} calls today</p>
    </div>
    <Checkbox isSelected={enabled} onChange={setEnabled} isDisabled={saving}>{t("Allow AI chat")}</Checkbox>
    <Input label={t("Daily OpenRouter call limit")} type="number" min={1} max={100000} step={1}
      placeholder={t("Unlimited")} value={limit} onChange={setLimit} isDisabled={saving} />
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {status && <p role="status" className="text-caption-1-regular">{t(status)}</p>}
    <Button type="submit" size="small" className="self-start" disabled={saving || !valid}>{t("Save policy")}</Button>
  </form>;
}

function WorkspacePolicy({ request, collections }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [policy, setPolicy] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    request("ai/instance-policy").then(value => { if (active) setPolicy(value); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request]);

  const change = key => value => { setSaved(false); setPolicy(current => ({ ...current, [key]: value })); };

  async function save(event) {
    event.preventDefault();
    if (busy || !policy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try { setPolicy(await request("ai/instance-policy", policy)); setSaved(true); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <form className="panel" onSubmit={save} aria-label={t("Workspace AI policy")}>
    <h2 className="text-headline-medium">{t("Workspace AI policy")}</h2>
    {policy ? <>
      <Checkbox isSelected={policy.enabled} onChange={change("enabled")} isDisabled={busy}>{t("Enable AI for this workspace")}</Checkbox>
      <Input label={t("Default OpenRouter model ID")} value={policy.defaultModel} onChange={change("defaultModel")} maxLength={150} isDisabled={busy} />
      <Checkbox isSelected={policy.allowPersonalModels} onChange={change("allowPersonalModels")} isDisabled={busy}>{t("Allow personal model selection")}</Checkbox>
      <Checkbox isSelected={policy.executeQueries} onChange={change("executeQueries")} isDisabled={busy}>{t("Let AI execute queries for answers, charts and dashboards")}</Checkbox>
      <Choice label={t("Collection for suggested prompts")} value={String(policy.suggestionsCollectionId ?? 0)}
        onChange={value => change("suggestionsCollectionId")(Number(value) || null)} disabled={busy}
        options={[["0", "No collection"], ...collections.map(collection => [String(collection.id), collection.name])]} />
      <Checkbox isSelected={policy.shareRows} onChange={change("shareRows")} isDisabled={busy}>
        Allow users to share query results with OpenRouter
      </Checkbox>
      <p className="text-caption-1-regular text-text-secondary">{t("When enabled, users still choose whether to share a sample of rows for a written answer.")}</p>
      <Button type="submit" size="small" className="self-start" disabled={busy}>{t("Save workspace policy")}</Button>
    </> : !error && <p role="status">{t("Loading workspace policy…")}</p>}
    {saved && <p role="status">{t("Workspace policy saved.")}</p>}
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
  </form>;
}

export function AiGovernance({ request, collections }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("ai/governance").then(rows => { if (active) setAccounts(rows); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request]);

  return <div className="flex flex-col gap-4">
    <WorkspacePolicy request={request} collections={collections} />
    <p className="text-body-regular text-text-secondary">
      Limits reset at midnight UTC. A written answer may use a second OpenRouter call. Leave a limit empty for unlimited calls.
    </p>
    {error ? <p role="alert" className="notice">{errorText(error)}</p>
      : !accounts ? <p role="status">{t("Loading AI policies…")}</p>
        : accounts.map(account => <PolicyForm key={account.id} account={account} request={request} />)}
  </div>;
}
