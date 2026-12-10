import { createContext, useContext } from "react";
import { useWorkspaceLanguage } from "./workspace-language";

export const WorkspaceTimeZone = createContext("device");

export function useWorkspaceTime() {
  const zone = useContext(WorkspaceTimeZone);
  const { isPersian, locale } = useWorkspaceLanguage();
  const options = zone === "device" ? undefined : { timeZone: zone };
  return value => value ? new Date(value).toLocaleString(isPersian ? locale : undefined, options) : "—";
}
