import { useWorkspaceTime } from "./workspace-time";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Table, TableHeader, TableColumn, TableBody, TableRow, TableCell } from "@/components/base/table/table";
import { Choice } from "./choice";


export function SessionManagement({ request }) {
  const { t, errorText } = useWorkspaceLanguage();
  const formatTime = useWorkspaceTime();
  const [sessions, setSessions] = useState(null);
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    let active = true;
    request("admin/sessions").then(rows => { if (active) setSessions(rows); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request]);

  async function apply(revoke) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (revoke) {
        await (target.all ? request("admin/sessions/revoke-user", { userId: target.userId })
          : request("admin/sessions/revoke", { sessionId: target.id }));
        setTarget(null);
        setStatus("Sessions revoked.");
      }
      setSessions(await request("admin/sessions"));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  const search = filter.trim().toLowerCase();
  return <section className="panel">
    <div className="row-between">
      <Input label={t("Find active sessions")} value={filter} onChange={setFilter} />
      <Button variant="secondary" size="small" disabled={busy} onClick={() => apply(false)}>{t("Refresh sessions")}</Button>
    </div>
    {error && !target && <p role="alert" className="notice">{errorText(error)}</p>}
    {status && <p role="status" className="notice">{t(status)}</p>}
    {!sessions ? !error && <p role="status">{t("Loading sessions…")}</p> :
      <Table aria-label={t("Active sessions")} containerClassName="max-h-[580px] overflow-auto">
        <TableHeader>
          <TableColumn isRowHeader>{t("Account")}</TableColumn><TableColumn>{t("Method")}</TableColumn><TableColumn>{t("Signed in")}</TableColumn>
          <TableColumn>{t("Expires")}</TableColumn><TableColumn>{t("Actions")}</TableColumn>
        </TableHeader>
        <TableBody renderEmptyState={() => t("No active sessions match your search.")}>
          {sessions.filter(row => `${row.name} ${row.email}`.toLowerCase().includes(search)).map(row => <TableRow key={row.id} id={row.id}>
            <TableCell>{row.name} · {row.email}{row.current ? " (current)" : ""}</TableCell>
            <TableCell>{row.method === "oidc" ? "SSO" : "Local"}</TableCell><TableCell>{formatTime(row.createdAt)}</TableCell>
            <TableCell>{formatTime(row.expiresAt)}</TableCell>
            <TableCell><div className="flex flex-wrap gap-2">
              {!row.current && <Button variant="secondary" size="small" onClick={() => setTarget(row)}>{t("Revoke")}</Button>}
              {sessions.some(session => session.userId === row.userId && !session.current) &&
                <Button variant="secondary" size="small" onClick={() => setTarget({ ...row, all: true })}>{t("Revoke account sessions")}</Button>}
            </div></TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
    {target && <Modal isOpen onOpenChange={open => { if (!open && !busy) setTarget(null); }}>
      <ModalHeader title={t(target.all ? "Revoke account sessions?" : "Revoke this session?")}
        description={t("{email} will need to sign in again on the affected devices.", { email: target.email })} />
      <ModalBody>{error && <p role="alert" className="notice">{errorText(error)}</p>}</ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={() => setTarget(null)}>{t("Cancel")}</Button>
        <Button variant="danger" disabled={busy} onClick={() => apply(true)}>{t("Confirm revoke")}</Button>
      </ModalFooter>
    </Modal>}
  </section>;
}

export function AuthenticationSettings({ request, enabled }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState("");
  const [subject, setSubject] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    request("admin/oidc").then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request, enabled]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await request("admin/oidc", { userId: Number(selected), subject });
      setData(current => ({ ...current, users: current.users.map(user => String(user.id) === selected ? { ...user, subject: result.subject } : user) }));
      setStatus("SSO mapping saved.");
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <h2 className="text-headline-medium">OpenID Connect</h2>
    {!enabled ? <p className="notice">{t("Set the OIDC issuer, client ID and client secret in the DataMoon server environment to enable SSO.")}</p> :
      data ? <>
        <Input label={t("Provider issuer")} value={data.issuer} isReadOnly />
        <Input label={t("Callback URL")} value={data.callback} isReadOnly />
        <form className="flex flex-col gap-3" onSubmit={save}>
          <Choice label={t("Account")} value={selected} options={data.users.map(user => [String(user.id), user.email])} onChange={value => {
            setSelected(value);
            setSubject(data.users.find(user => String(user.id) === value)?.subject ?? "");
            setStatus("");
          }} disabled={busy} />
          <Input label={t("Provider subject")} value={subject} onChange={setSubject} maxLength={255} isDisabled={!selected || busy} />
          <p className="text-caption-1-regular text-text-secondary">{t("Use the provider’s stable subject for this user. Clearing it removes the link and revokes their SSO sessions.")}</p>
          <Button type="submit" size="small" className="self-start" disabled={!selected || busy}>{t("Save SSO mapping")}</Button>
        </form>
      </> : !error && <p role="status">{t("Loading SSO settings…")}</p>}
    {error && <p role="alert" className="notice">{errorText(error)}</p>}
    {status && <p role="status">{t(status)}</p>}
  </section>;
}
