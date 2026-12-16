import React, { useEffect, useState } from "react";
import { LanguageButton, useWorkspaceLanguage } from "./workspace-language";
import { AuthCard } from "@/components/application/auth/auth-card";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { PermissionReview } from "./permission-review";
import { Choice } from "./choice";

const roleOptions = [["viewer", "Viewer"], ["author", "Author"], ["admin", "Admin"]];

export function SignIn({ request, needsSetup, setupTokenRequired, onSignedIn, oidcEnabled }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => new URLSearchParams(location.search).get("sso") === "failed"
    ? "Organization sign-in failed. Check your account mapping or sign in with your local password." : "");

  async function submit(data) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const credentials = { email: String(data.get("email")).trim(), password: data.get("password") };
      if (needsSetup) credentials.name = data.get("name");
      if (setupTokenRequired) credentials.setupToken = String(data.get("setupToken")).trim();
      const { user } = await request(needsSetup ? "setup" : "login", credentials);
      onSignedIn(user);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="sign-in brand-entry brand-grid text-text-primary">
    <div className="auth-entry flex flex-col items-center gap-4 w-full">
    <div className="self-end"><LanguageButton /></div>
    <AuthCard mode={needsSetup ? "signup" : "signin"} providers={[]} centered
      logo={<img src="/datamoon-logo.svg" width={40} height={40} className="brand-mark" alt="DataMoon" />}
      title={t(needsSetup ? "Set up DataMoon" : "Sign in to DataMoon")}
      description={t(needsSetup ? "Create the first workspace administrator." : "Use the account provided by your workspace administrator.")}
      passwordProps={needsSetup ? { minLength: 12, placeholder: "At least 12 characters" } : undefined}
      beforeSubmit={setupTokenRequired && <Input label={t("Workspace setup code")} name="setupToken"
        type="password" autoComplete="off" maxLength={64} isRequired />}
      submitting={busy} showAccountLinks={false}
      status={error && <p role="alert" className="mt-3 text-body-regular text-text-error-primary">{errorText(error)}</p>}
      onSubmit={submit} />
    {oidcEnabled && !needsSetup && <ButtonLink variant="secondary" href="/api/auth/oidc/start">{t("Sign in with your organization")}</ButtonLink>}
    </div>
  </main>;
}

function GrantEditor({ user, collections, sources, busy, onSave }) {
  const { t } = useWorkspaceLanguage();
  const [collectionIds, setCollections] = useState(user.collectionIds);
  const [sourceIds, setSources] = useState(user.sourceIds);
  const pick = (set, id) => checked => set(current => checked ? [...current, id] : current.filter(value => value !== id));
  return <div className="flex flex-col gap-4">
    <div><h3 className="text-headline-medium">{user.name}</h3>
      <p className="text-body-regular text-text-secondary">{user.email} · {user.role}</p></div>
    {user.role === "admin" ? <p className="text-body-regular">{t("Administrators have access to every collection and source.")}</p> :
      <form className="flex flex-col gap-4" onSubmit={event => {
        event.preventDefault();
        onSave({ userId: user.id, collectionIds, sourceIds });
      }}>
        <div className="form-grid">
          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="text-body-medium mb-2">{t("Collections")}</legend>
            {collections.map(collection => <Checkbox key={collection.id} isSelected={collectionIds.includes(collection.id)}
              onChange={pick(setCollections, collection.id)} isDisabled={busy}>{collection.name}</Checkbox>)}
          </fieldset>
          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="text-body-medium mb-2">{t("Data sources")}</legend>
            {sources.map(source => <Checkbox key={source.id} isSelected={sourceIds.includes(source.id)}
              onChange={pick(setSources, source.id)} isDisabled={busy}>{source.name}</Checkbox>)}
            {!sources.length && <p className="text-body-regular text-text-secondary">{t("Connect a source to grant access.")}</p>}
          </fieldset>
        </div>
        <Button type="submit" className="self-start" disabled={busy}>{t("Review permissions")}</Button>
      </form>}
  </div>;
}

export function AccessPanel({ request, perform, busy, refreshWorkspace, setStatus, setError }) {
  const { t } = useWorkspaceLanguage();
  const [data, setData] = useState(null);
  const [review, setReview] = useState(null);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("viewer");
  const [accountVersion, setAccountVersion] = useState(0);
  const account = data?.users.find(user => String(user.id) === userId);

  useEffect(() => {
    let active = true;
    request("admin/access").then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request, setError]);

  async function reload() {
    setData(await request("admin/access"));
  }

  function createAccount(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    perform(async () => {
      const account = await request("admin/users", { ...values, email: values.email.trim(), role });
      form.reset();
      await reload();
      setUserId(String(account.id));
      setStatus("Account created. Grant access to a collection and its data sources.");
    });
  }

  function createCollection(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    perform(async () => {
      await request("admin/collections", { name });
      form.reset();
      await Promise.all([reload(), refreshWorkspace()]);
      setStatus("Collection created.");
    });
  }

  return <div className="access-grid">
    {review && <PermissionReview request={request} endpoint="admin/grants" draft={review} onClose={() => setReview(null)}
      onSaved={() => perform(async () => {
        await reload();
        setAccountVersion(version => version + 1);
        setStatus("Permissions saved.");
      })} />}
    <section className="panel">
      <h2 className="text-headline-medium">{t("Create an account")}</h2>
      <form onSubmit={createAccount} className="flex flex-col gap-4">
        <Input label={t("Full name")} name="name" maxLength={120} isRequired />
        <Input label={t("Email")} name="email" type="email" maxLength={254} isRequired />
        <Input label={t("Password")} name="password" type="password" autoComplete="new-password" minLength={12}
          maxLength={256} hint="At least 12 characters." isRequired />
        <Choice label={t("Role")} value={role} options={roleOptions.map(([id, label]) => [id, t(label)])} onChange={setRole} disabled={busy} />
        <Button type="submit" disabled={busy} className="self-start">{t("Create account")}</Button>
      </form>
    </section>
    <section className="panel">
      <h2 className="text-headline-medium">{t("Account permissions")}</h2>
      <Choice label={t("Account")} value={userId} options={data?.users.map(user => [String(user.id), user.email]) ?? []}
        onChange={setUserId} disabled={busy || !data} />
      {account && <GrantEditor key={`${account.id}:${accountVersion}`} user={account} collections={data.collections}
        sources={data.sources} busy={busy} onSave={setReview} />}
    </section>
    <section className="panel">
      <h2 className="text-headline-medium">{t("New collection")}</h2>
      <form onSubmit={createCollection} className="flex flex-col gap-4">
        <Input label={t("Collection name")} name="name" maxLength={120} isRequired />
        <Button type="submit" disabled={busy} className="self-start">{t("Create collection")}</Button>
      </form>
    </section>
  </div>;
}
