import React, { useState } from "react";
import { RiMore2Fill } from "@remixicon/react";
import { Dropdown, DropdownDivider, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { cx } from "@/utils/cx";

export function WorkspaceToolbar({ label, actions, children, className }) {
  return <section aria-label={label} className={cx("workspace-toolbar", className)}>
    {children && <div className="workspace-toolbar-fields">{children}</div>}
    {actions && <div className="workspace-toolbar-actions">{actions}</div>}
  </section>;
}

export function DashboardActions({ label, busy, groups }) {
  const [open, setOpen] = useState(false);
  const visibleGroups = groups.map(group => group.filter(Boolean)).filter(group => group.length > 0);
  if (!visibleGroups.length) return null;
  return <Dropdown isOpen={open} onOpenChange={setOpen}>
    <DropdownTrigger isDisabled={busy} className="workspace-menu-trigger">
      <RiMore2Fill className="size-4 shrink-0" aria-hidden />
      {label}
    </DropdownTrigger>
    <DropdownPopover placement="bottom end" aria-label={label} variant="compact">
      {visibleGroups.map((group, index) => <React.Fragment key={group[0].label}>
        {index > 0 && <DropdownDivider />}
        {group.map(({ label, run, icon: Icon }) => <DropdownItem key={label} onSelect={() => { setOpen(false); run(); }}>
          <Icon className="size-4 shrink-0" aria-hidden />
          <span>{label}</span>
        </DropdownItem>)}
      </React.Fragment>)}
    </DropdownPopover>
  </Dropdown>;
}
