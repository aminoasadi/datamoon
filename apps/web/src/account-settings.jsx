import React, { useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { RiArrowDownSLine, RiLogoutBoxRLine, RiSettings3Line, RiUserLine, RiLayoutGridLine, RiTranslate2 } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Dropdown, DropdownDivider, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { Choice } from "./choice";

const timeZones = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? ["Asia/Tehran", "Europe/London", "America/New_York"])];
const appearances = [["light", "Light"], ["dark", "Dark"], ["system", "Follow this device"]];

export function AccountMenu({ user, simple, collapsed, busy, onSwitch, onSettings, onSignOut }) {
  const { t, isPersian, toggle } = useWorkspaceLanguage();
  const [open, setOpen] = useState(false);
  const select = action => () => { setOpen(false); action(); };
  return <Dropdown isOpen={open} onOpenChange={setOpen}>
    <DropdownTrigger aria-label={t("Account menu")} isDisabled={busy} data-collapsed={collapsed || undefined}
      className="sidebar-footer w-full text-start outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
      <span className="sidebar-avatar bg-accent-100 text-accent-800" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
      {!collapsed && <><span className="sidebar-identity">
        <span className="text-body-medium"><bdi>{user.name}</bdi></span>
        <span className="text-caption-1-regular text-text-secondary">{t(user.role)}</span>
      </span>
      <RiArrowDownSLine className="size-5 shrink-0 text-foreground-icon-secondary" aria-hidden /></>}
    </DropdownTrigger>
    <DropdownPopover aria-label={t("Account actions")} placement="top start" variant="compact">
      <DropdownItem onSelect={select(() => onSettings("profile"))}><RiUserLine className="size-4" aria-hidden />{t("Profile & preferences")}</DropdownItem>
      {user.role === "admin" && <DropdownItem onSelect={select(() => onSettings("general"))}>
        <RiSettings3Line className="size-4" aria-hidden />{t("General settings")}
      </DropdownItem>}
      <DropdownItem onSelect={select(toggle)}>
        <RiTranslate2 className="size-4" aria-hidden />
        <span lang={isPersian ? "en" : "fa"}>{isPersian ? "English" : "فارسی"}</span>
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem onSelect={select(onSwitch)}><RiLayoutGridLine className="size-4" aria-hidden />{t(simple ? "Switch to Advanced mode" : "Switch to Simple mode")}</DropdownItem>
      <DropdownItem onSelect={select(onSignOut)}><RiLogoutBoxRLine className="size-4" aria-hidden />{t("Sign out")}</DropdownItem>
    </DropdownPopover>
  </Dropdown>;
}

export function AccountSettings({ section, user, preferences, request, onSaved, onClose }) {
  const { t } = useWorkspaceLanguage();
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
    <ModalHeader title={t(general ? "General settings" : "Profile & preferences")}
      description={t(general ? "Defaults for everyone in this DataMoon workspace." : "Manage your account and how DataMoon looks for you.")} />
    <ModalBody>
      <div className="flex flex-col gap-4">
        {result && <p className="notice" role={result.error ? "alert" : "status"}>{result.text}</p>}
        <form className="panel" onSubmit={event => {
          event.preventDefault();
          void submit(async () => {
            onSaved(await request(general ? "admin/settings/general" : "profile", { name: name.trim(), appearance, timeZone }));
          }, general ? "General settings saved." : "Profile saved.");
        }}>
          <Input label={t(general ? "Workspace name" : "Display name")} value={name} onChange={setName}
            maxLength={120} isDisabled={busy} />
          {!general && <Input label={t("Email")} type="email" value={user.email} isReadOnly
            hint={t("This address identifies your sign-in account.")} />}
          <Choice label={t(general ? "Default appearance" : "Appearance")} value={appearance} onChange={setAppearance}
            options={(general ? appearances : [["workspace", "Use workspace default"], ...appearances]).map(([id, label]) => [id, t(label)])} disabled={busy} />
          <Choice label={t(general ? "Default time zone" : "Time zone")} value={timeZone} onChange={setTimeZone} disabled={busy}
            options={[...(!general ? [["workspace", t("Use workspace default")]] : []), ["device", t("Use device time zone")],
              ...zoneOptions.map(zone => [zone, zone.replaceAll("_", " ")])]} />
          <p className="text-caption-1-regular text-text-secondary">Applies to displayed timestamps. Scheduled runs keep their existing timing.</p>
          <Button type="submit" className="self-start" disabled={busy || !name.trim()}>
            {t(general ? "Save general settings" : "Save profile")}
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
          <h2 className="text-headline-medium">{t("Change password")}</h2>
          <Input label={t("Current password")} name="current" type="password" autoComplete="current-password" isRequired isDisabled={busy} />
          <Input label={t("New password")} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} isRequired isDisabled={busy} />
          <Input label={t("Confirm new password")} name="confirm" type="password" autoComplete="new-password" maxLength={256} isRequired isDisabled={busy} />
          <Button type="submit" variant="secondary" className="self-start" disabled={busy}>{t("Update password")}</Button>
        </form> : <p className="notice">Manage your password with your identity provider.</p>)}
      </div>
    </ModalBody>
  </Modal>;
}
