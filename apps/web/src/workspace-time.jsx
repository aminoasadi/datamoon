import { createContext, useContext } from "react";

export const WorkspaceTimeZone = createContext("device");

export function useWorkspaceTime() {
  const zone = useContext(WorkspaceTimeZone);
  const options = zone === "device" ? undefined : { timeZone: zone };
  return value => value ? new Date(value).toLocaleString(undefined, options) : "—";
}
