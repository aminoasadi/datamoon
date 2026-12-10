import React, { useState } from "react";
import { RiArrowDownSLine, RiLogoutBoxRLine, RiSettings3Line, RiUserLine, RiLayoutGridLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Dropdown, DropdownDivider, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";

const timeZones = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? ["Asia/Tehran", "Europe/London", "America/New_York"])];
const appearances = [["light", "Light"], ["dark", "Dark"], ["system", "Follow this device"]];

export function AccountMenu({ user, simple, busy, onSwitch, onSettings, onSignOut }) {
  const [open, setOpen] = useState(false);
  const select = action => () => { setOpen(false); action(); };
  return <Dropdown isOpen={open} onOpenChange={setOpen}>
    <DropdownTrigger aria-label="Account menu" isDisabled={busy}
      className="sidebar-footer w-full text-start outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
      <span className="sidebar-avatar bg-accent-100 text-accent-800" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
      <span className="sidebar-identity">
        <span className="text-body-medium">{user.name}</span>
        <span className="text-caption-1-regular text-text-secondary">{user.role}</span>
      </span>
      <RiArrowDownSLine className="size-5 shrink-0 text-foreground-icon-secondary" aria-hidden />
    </DropdownTrigger>
    <DropdownPopover aria-label="Account actions" placement="top start" variant="compact">
      <DropdownItem onSelect={select(() => onSettings("profile"))}><RiUserLine className="size-4" aria-hidden />Profile &amp; preferences</DropdownItem>
      {user.role === "admin" && <DropdownItem onSelect={select(() => onSettings("general"))}>
        <RiSettings3Line className="size-4" aria-hidden />General settings
      </DropdownItem>}
      <DropdownDivider />
      <DropdownItem onSelect={select(onSwitch)}><RiLayoutGridLine className="size-4" aria-hidden />Switch to {simple ? "Advanced" : "Simple"} mode</DropdownItem>
      <DropdownItem onSelect={select(onSignOut)}><RiLogoutBoxRLine className="size-4" aria-hidden />Sign out</DropdownItem>
    </DropdownPopover>
  </Dropdown>;
}

export function AccountSettings({ section, user, preferences, request, onSaved, onClose }) {
  const general = section === "general";
  const [name, setName] = useState(general ? preferences.workspaceName : user.name);
  const [appearance, setAppearance] = useState(general ? preferences.workspaceAppearance : preferences.appearance);
  const [timeZone, setTimeZone] = useState(general ? preferences.workspaceTimeZone : preferences.timeZone);
  const zoneOptions = [...new Set([...timeZones, timeZone])].filter(zone => zone && !["workspace", "device"].includes(zone));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function submit(task, message) {
    setBusy(true);
    setResult(null);
    try {
      await task();
      setResult({ text: message });
    } catch (error) {
      setResult({ error: true, text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return <Modal isOpen size="md" isDismissable={!busy} isKeyboardDismissDisabled={busy}
    onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <ModalHeader title={general ? "General settings" : "Profile & preferences"}
      description={general ? "Defaults for everyone in this DataMoon workspace." : "Manage your account and how DataMoon looks for you."} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        {result && <p className="notice" role={result.error ? "alert" : "status"}>{result.text}</p>}
        <form className="panel" onSubmit={event => {
          event.preventDefault();
          void submit(async () => {
            onSaved(await request(general ? "admin/settings/general" : "profile", { name: name.trim(), appearance, timeZone }));
          }, general ? "General settings saved." : "Profile saved.");
        }}>
          <Input label={general ? "Workspace name" : "Display name"} value={name} onChange={setName}
            maxLength={120} isDisabled={busy} />
          {!general && <Input label="Email" type="email" value={user.email} isReadOnly
            hint="This address identifies your sign-in account." />}
          <Choice label={general ? "Default appearance" : "Appearance"} value={appearance} onChange={setAppearance}
            options={general ? appearances : [["workspace", "Use workspace default"], ...appearances]} disabled={busy} />
          <Choice label={general ? "Default time zone" : "Time zone"} value={timeZone} onChange={setTimeZone} disabled={busy}
            options={[...(!general ? [["workspace", "Use workspace default"]] : []), ["device", "Use device time zone"],
              ...zoneOptions.map(zone => [zone, zone.replaceAll("_", " ")])]} />
          <p className="text-caption-1-regular text-text-secondary">Applies to displayed timestamps. Scheduled runs keep their existing timing.</p>
          <Button type="submit" className="self-start" disabled={busy || !name.trim()}>
            {general ? "Save general settings" : "Save profile"}
          </Button>
        </form>
        {!general && (preferences.canChangePassword ? <form className="panel" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          void submit(async () => {
            if (fields.get("password") !== fields.get("confirm")) throw new Error("New passwords do not match.");
            await request("profile/password", { current: fields.get("current"), password: fields.get("password") });
            form.reset();
          }, "Password updated. Other sessions were signed out.");
        }}>
          <h2 className="text-headline-medium">Change password</h2>
          <Input label="Current password" name="current" type="password" autoComplete="current-password" isRequired isDisabled={busy} />
          <Input label="New password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} isRequired isDisabled={busy} />
          <Input label="Confirm new password" name="confirm" type="password" autoComplete="new-password" maxLength={256} isRequired isDisabled={busy} />
          <Button type="submit" variant="secondary" className="self-start" disabled={busy}>Update password</Button>
        </form> : <p className="notice">Manage your password with your identity provider.</p>)}
      </div>
    </ModalBody>
  </Modal>;
}
