import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { ChartTable } from "./chart-table";
import { PermissionReview } from "./permission-review";
import { Choice } from "./choice";

const roles = [["viewer", "Viewer"], ["author", "Author"]];
const emptyGroup = { id: null, name: "", revision: null, userIds: [], collectionIds: [], sourceIds: [] };

function Options({ title, options, selected, onChange, disabled }) {
  const { t } = useWorkspaceLanguage();
  return <fieldset className="flex min-w-0 flex-col gap-2">
    <legend className="mb-2 text-body-medium">{title}</legend>
    {options.length ? options.map(({ id, name }) => <Checkbox key={id} isSelected={selected.includes(id)} isDisabled={disabled}
      onChange={checked => onChange(checked ? [...selected, id] : selected.filter(value => value !== id))}>{name}</Checkbox>)
      : <p className="text-caption-1-regular text-text-secondary">{t("None available.")}</p>}
  </fieldset>;
}

function GroupEditor({ data, group, busy, onSave }) {
  const { t } = useWorkspaceLanguage();
  const [draft, setDraft] = useState(group);
  const change = field => value => setDraft(current => ({ ...current, [field]: value }));
  return <section className="panel">
    <h2 className="text-headline-medium">{t(group.id ? "Edit group" : "Create a group")}</h2>
    <form className="flex flex-col gap-4" onSubmit={event => {
      event.preventDefault();
      const { id, ...fields } = draft;
      onSave({ ...fields, groupId: id });
    }}>
      <Input label={t("Group name")} value={draft.name} onChange={change("name")} isRequired maxLength={120} isDisabled={busy} />
      <div className="form-grid">
        <Options title={t("Members")} options={data.users.map(user => ({ ...user, name: `${user.name} · ${user.email}` }))}
          selected={draft.userIds} onChange={change("userIds")} disabled={busy} />
        <Options title={t("Collections")} options={data.collections} selected={draft.collectionIds} onChange={change("collectionIds")} disabled={busy} />
        <Options title={t("Data sources")} options={data.sources} selected={draft.sourceIds} onChange={change("sourceIds")} disabled={busy} />
      </div>
      <Button type="submit" className="self-start" disabled={busy || !draft.name.trim()}>{t("Review group changes")}</Button>
    </form>
  </section>;
}

export function PeopleAdmin({ page, request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [data, setData] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState("");
  const [email, setEmail] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [role, setRole] = useState("viewer");
  const [groupIds, setGroupIds] = useState([]);
  const [link, setLink] = useState("");
  const [linkId, setLinkId] = useState(null);

  useEffect(() => {
    let active = true;
    request("admin/people").then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request]);

  async function perform(work) {
    setBusy(true);
    setStatus("");
    setError("");
    try { await work(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  async function issueInvitation(values) {
    setLink("");
    const invite = await request("admin/invitations", values);
    const url = new URL("/", location.origin);
    url.hash = `invite=${invite.token}`;
    setLink(url.href);
    setLinkId(invite.id);
    setData(await request("admin/people"));
    if (invite.emailStatus === "Failed") {
      setError("The SMTP server did not confirm the email. Copy the invitation link or retry from Invitations.");
    } else {
      setStatus(invite.emailStatus === "SMTP accepted" ? "Invitation email accepted by the SMTP server."
        : "Invitation created. Share the link securely with the recipient.");
    }
  }

  const group = data?.groups.find(item => String(item.id) === groupId) ?? emptyGroup;
  const names = new Map(data?.groups.map(item => [item.id, item.name]));
  const users = data?.users.filter(user => `${user.name} ${user.email}`.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const feedback = <>
    {error && <p className="notice" role="alert">{errorText(error)}</p>}
    {status && <p className="notice" role="status">{t(status)}</p>}
  </>;

  if (!data) return error ? feedback : <p role="status">{t("Loading {page}…", { page: t(page).toLowerCase() })}</p>;
  if (page === "Groups") return <div className="flex flex-col gap-5">
    {feedback}
    <Choice label={t("Group")} value={groupId} onChange={setGroupId} disabled={busy}
      options={data.groups.map(group => [String(group.id), group.name])} placeholder={t("New group")} />
    <Button variant="secondary" size="small" className="self-start" disabled={busy || !groupId} onClick={() => setGroupId("")}>{t("New group")}</Button>
    <GroupEditor key={`${group.id}:${group.revision}`} data={data} group={group} busy={busy} onSave={setReview} />
    {review && <PermissionReview request={request} endpoint="admin/groups" draft={review} onClose={() => setReview(null)}
      onSaved={({ id }) => perform(async () => {
        setData(await request("admin/people"));
        setGroupId(String(id));
        setStatus("Group saved.");
      })} />}
  </div>;

  return <div className="flex flex-col gap-5">
    {feedback}
    <section className="panel">
      <Input label={t("Find someone")} value={query} onChange={setQuery} />
      {users.length ? <ChartTable translateColumns name={t("People")} result={{ columns: ["Name", "Email", "Role", "Groups", "Last login"], rows: users.map(user => ({
        Name: user.name, Email: user.email, Role: t(user.role), Groups: user.groupIds.map(id => names.get(id)).join(", ") || "—",
        "Last login": formatTime(user.lastLogin),
      })) }} /> : <p role="status">{t("No matching people.")}</p>}
    </section>
    {users.some(user => user.role !== "admin") && <section className="panel">
      <h2 className="text-headline-medium">{t("Simple mode file uploads")}</h2>
      <p className="text-body-regular text-text-secondary">{t("Let a person upload files and build private dashboards. They keep access to their existing dashboards if you turn uploads off.")}</p>
      {users.filter(user => user.role !== "admin").map(user => <Checkbox key={user.id}
        isSelected={user.canUploadFiles} isDisabled={busy} onChange={allowed => perform(async () => {
          await request("admin/people/upload-permission", { userId: user.id, allowed });
          setData(current => ({ ...current, users: current.users.map(person =>
            person.id === user.id ? { ...person, canUploadFiles: allowed } : person) }));
          setStatus(allowed ? "File uploads enabled." : "File uploads disabled.");
        })}>{user.name} ({user.email})</Checkbox>)}
    </section>}
    <section className="panel">
      <h2 className="text-headline-medium">{t("Invite someone")}</h2>
      <form className="flex flex-col gap-4" onSubmit={event => {
        event.preventDefault();
        perform(() => issueInvitation({ email: email.trim(), role, groupIds, sendEmail: data.invitationEmailEnabled && sendEmail }));
      }}>
        <div className="form-grid">
          <Input label={t("Email")} type="email" value={email} onChange={setEmail} maxLength={254} isRequired isDisabled={busy} />
          <Choice label={t("Invite as")} options={roles.map(([id, label]) => [id, t(label)])} value={role} onChange={setRole} disabled={busy} />
        </div>
        <Options title={t("Groups")} options={data.groups} selected={groupIds} onChange={setGroupIds} disabled={busy} />
        {data.invitationEmailEnabled
          ? <Checkbox isSelected={sendEmail} onChange={setSendEmail} isDisabled={busy}>{t("Send invitation by email")}</Checkbox>
          : <p className="text-caption-1-regular text-text-secondary">{t("Configure SMTP to send invitations by email. You can still copy a link.")}</p>}
        <Button type="submit" className="self-start" disabled={busy || !email.trim()}>
          {t(data.invitationEmailEnabled && sendEmail ? "Send invitation" : "Create invitation link")}
        </Button>
      </form>
      {link && <div className="flex flex-col gap-2">
        <Input label={t("Invitation link")} value={link} isReadOnly />
        <Button variant="secondary" className="self-start" onClick={() => perform(async () => {
          await navigator.clipboard.writeText(link);
          setStatus("Invitation link copied.");
        })}>{t("Copy link")}</Button>
      </div>}
    </section>
    {data.invites.length > 0 && <section className="panel">
      <div className="row-between">
        <h2 className="text-headline-medium">{t("Invitations")}</h2>
        <Button variant="secondary" size="small" disabled={busy}
          onClick={() => perform(async () => setData(await request("admin/people")))}>{t("Refresh invitations")}</Button>
      </div>
      {data.invitationEmailEnabled && <p className="text-caption-1-regular text-text-secondary">
        Resending creates a new link and invalidates the previous one. Acceptance is recorded when the recipient joins.
      </p>}
      {data.invites.map(invite => <div key={invite.id} className="question-row">
        <div>
          <p className="text-body-medium"><bdi>{invite.email}</bdi></p>
          <p className="text-caption-1-regular text-text-secondary">{t(invite.status)} · {t(invite.role)} · {invite.acceptedAt
            ? `Joined ${formatTime(invite.acceptedAt)}` : `Expires ${formatTime(invite.expiresAt)}`}</p>
          <p className="text-caption-1-regular text-text-secondary">{t("Email:")} {t(invite.emailStatus)}{invite.emailSentAt
            ? ` · ${formatTime(invite.emailSentAt)}` : invite.emailAttemptedAt ? ` · ${formatTime(invite.emailAttemptedAt)}` : ""}</p>
        </div>
        {invite.status !== "Accepted" && <div className="flex flex-wrap gap-2">
          {data.invitationEmailEnabled && <Button variant="secondary" size="small" disabled={busy || invite.emailStatus === "Sending"}
            onClick={() => perform(() => issueInvitation({
              email: invite.email, role: invite.role, groupIds: invite.groupIds, sendEmail: true,
            }))}>{t(invite.emailStatus === "Not sent" ? "Send email" : "Resend email")}</Button>}
          <Button variant="secondary" size="small" disabled={busy || invite.emailStatus === "Sending"} onClick={() => perform(() => issueInvitation({
            email: invite.email, role: invite.role, groupIds: invite.groupIds,
          }))}>{t("Replace link")}</Button>
          {invite.status === "Pending" && <Button variant="secondary" size="small" disabled={busy} onClick={() => perform(async () => {
            await request("admin/invitations/revoke", { invitationId: invite.id });
            if (linkId === invite.id) setLink("");
            setData(await request("admin/people"));
            setStatus("Invitation revoked.");
          })}>{t("Revoke")}</Button>}
        </div>}
      </div>)}
    </section>}
  </div>;
}

export function AcceptInvitation({ token, request, signedIn, onAccepted, onExit }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [info, setInfo] = useState(null);
  const [infoError, setInfoError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (!signedIn) request("invitations/info", { token }).then(data => { if (active) setInfo(data); })
      .catch(error => { if (active) setInfoError(error.message); });
    return () => { active = false; };
  }, [request, signedIn, token]);

  return <main className="sign-in bg-background-full text-text-primary">
    <section className="panel w-full max-w-md">
      <img src="/datamoon-logo.svg" width={40} height={40} className="brand-mark" alt="DataMoon" />
      <h1 className="text-title-2-medium">{t("Join DataMoon")}</h1>
      {signedIn ? <p>{t("Sign out of your current account before accepting this invitation.")}</p> :
        infoError ? <p role="alert">{infoError}</p> : !info ? <p role="status">{t("Checking invitation…")}</p> :
        <form className="flex flex-col gap-4" onSubmit={async event => {
          event.preventDefault();
          if (busy) return;
          const fields = new FormData(event.currentTarget);
          setBusy(true);
          setError("");
          try {
            const { user } = await request("invitations/accept", { token, name: fields.get("name"), password: fields.get("password") });
            onAccepted(user);
          } catch (error) { setError(error.message); }
          finally { setBusy(false); }
        }}>
          <Input label={t("Email")} value={info.email} isReadOnly />
          <Input label={t("Full name")} name="name" maxLength={120} isRequired />
          <Input label={t("Password")} name="password" type="password" minLength={12} maxLength={256} autoComplete="new-password" isRequired />
          <Button type="submit" disabled={busy}>{t("Accept invitation")}</Button>
        </form>}
      {error && <p role="alert" className="notice">{errorText(error)}</p>}
      <Button variant="secondary" disabled={busy} onClick={onExit}>{t(signedIn ? "Back to workspace" : "Back to sign in")}</Button>
    </section>
  </main>;
}
