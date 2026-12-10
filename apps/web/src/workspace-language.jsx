import React, { createContext, useContext, useLayoutEffect, useState } from "react";
import { DirectionProvider } from "@/components/foundations/direction/direction";
import { TemplateCopyProvider } from "@/components/foundations/template-copy/template-copy";
import { Button } from "@/components/base/buttons/button";
import { RiTranslate2 } from "@remixicon/react";
import { persianErrorText } from "./workspace-errors.mjs";
import { persianCopy } from "./workspace-copy.mjs";

const languageKey = "datamoon:language";
const WorkspaceLanguage = createContext(null);
function interpolate(text, values) {
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(values, key) ? String(values[key]) : token);
}

const english = (text, values) => interpolate(text, values);
const persian = (text, values) => interpolate(Object.hasOwn(persianCopy, text) ? persianCopy[text] : text, values);

function readLanguage() {
  try {
    return localStorage.getItem(languageKey) === "fa" ? "fa" : "en";
  } catch {
    return "en";
  }
}

export function WorkspaceLanguageProvider({ children }) {
  const [language, setLanguage] = useState(readLanguage);
  const isPersian = language === "fa";
  const locale = isPersian ? "fa-IR" : "en-US";
  const t = isPersian ? persian : english;

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = isPersian ? "rtl" : "ltr";
  }, [locale, isPersian]);

  function toggle() {
    const next = isPersian ? "en" : "fa";
    setLanguage(next);
    try {
      localStorage.setItem(languageKey, next);
    } catch {
      // The active session can still switch languages without browser storage.
    }
  }

  return <WorkspaceLanguage.Provider value={{ t, errorText: isPersian ? persianErrorText : english, locale, isPersian, toggle }}>
    <DirectionProvider locale={locale}>
      <TemplateCopyProvider translate={t}>{children}</TemplateCopyProvider>
    </DirectionProvider>
  </WorkspaceLanguage.Provider>;
}

export function useWorkspaceLanguage() {
  return useContext(WorkspaceLanguage);
}

export function LanguageButton() {
  const { isPersian, toggle } = useWorkspaceLanguage();
  return <Button variant="secondary" size="small" leadingIcon={RiTranslate2} onClick={toggle}>
    <span lang={isPersian ? "en" : "fa"}>{isPersian ? "English" : "فارسی"}</span>
  </Button>;
}
