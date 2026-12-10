import React, { useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import {
  Activity, ChartArea, ChartBar, ChartColumn, ChartNoAxesCombined, ChartPie, ChevronDown, FileText,
  Gauge, LayoutGrid, ListFilter, MapPin, Network, PanelsTopLeft, ScatterChart, Square, Table2, TrendingUp,
  Workflow, ChartCandlestick, ListTree,
} from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Choice } from "./choice";
import { axisLabels, secondaryLabels, usesRecord, usesSingleValue, usesTarget } from "./chart-data.mjs";
import { ChartThumbnail } from "./chart-thumbnail";
import chartTypes from "../../../packages/chart-types.json";

const icons = [Activity, ChartArea, ChartColumn, ChartNoAxesCombined, TrendingUp, ChartBar, Workflow,
  ScatterChart, ChartPie, Table2, LayoutGrid, FileText, MapPin, ChartCandlestick, Square,
  PanelsTopLeft, Gauge, ListFilter, ListTree, Network];

export function ChartPicker({ value, onChange, disabled }) {
  const { t } = useWorkspaceLanguage();
  const [expanded, setExpanded] = useState(() => chartTypes.slice(11).some(([id]) => id === value));
  function options(entries, offset) {
    return <div className="chart-picker-grid">{entries.map(([id, label], index) =>
      <Button key={id} size="small" variant={id === value ? "primary" : "secondary"}
        leadingIcon={icons[index + offset]} aria-pressed={id === value} disabled={disabled}
        onClick={() => onChange(id)}>{t(label)}</Button>)}</div>;
  }
  return <section aria-label={t("Chart type")} className="flex flex-col gap-3">
    <h3 className="text-body-medium">{t("Chart type")}</h3>
    {options(chartTypes.slice(0, 11), 0)}
    <Button size="small" variant="ghost" className="self-start" trailingIcon={ChevronDown} aria-expanded={expanded}
      onClick={() => setExpanded(current => !current)}>{t(expanded ? "Fewer charts" : "More charts")}</Button>
    {expanded && options(chartTypes.slice(11), 11)}
  </section>;
}

export function ChartCardPicker({ value, onChange, disabled }) {
  const { t } = useWorkspaceLanguage();
  return <section aria-label={t("Chart type")} className="flex flex-col gap-2">
    <h3 className="text-body-medium">{t("Chart type")}</h3>
    <div className="grid grid-cols-2 gap-2 min-[460px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5">
      {chartTypes.map(([id, label]) => (
        <Button key={id} variant="secondary" size="small" disabled={disabled}
          aria-pressed={value === id} onClick={() => onChange(id)}
          className="h-auto min-w-0 py-2 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-accent-500">
          <span className="flex max-w-full flex-col items-center gap-1">
            <ChartThumbnail type={id} />
            <span className="whitespace-normal text-center text-caption-1-semibold">{t(label)}</span>
          </span>
        </Button>
      ))}
    </div>
  </section>;
}

export function ChartSettings({ type, columns, x, y, setX, setY, settings, setSettings, disabled }) {
  const { t } = useWorkspaceLanguage();
  if (usesRecord(type) || (!setX && !secondaryLabels[type] && !usesTarget(type))) return null;
  const [xLabel, yLabel] = axisLabels[type] ?? ["X axis", usesSingleValue(type) ? "Value" : "Y axis"];
  const choices = columns.map(column => [column, column]);
  const extraChoices = choices.filter(([column]) => column !== x && column !== y);
  return <div className="form-grid">
    {setX && !usesSingleValue(type) && <Choice label={t(xLabel)} value={x} options={choices} onChange={setX} disabled={disabled} />}
    {setY && <Choice label={t(yLabel)} value={y} options={choices} onChange={setY} disabled={disabled} />}
    {secondaryLabels[type] && <Choice label={t(secondaryLabels[type])} options={extraChoices}
      value={extraChoices.some(([column]) => column === settings.secondary) ? settings.secondary : ""}
      onChange={secondary => setSettings(current => ({ ...current, secondary }))} disabled={disabled || !extraChoices.length} />}
    {secondaryLabels[type] && !setX && <p className="text-caption-1-regular text-text-secondary">Use a SQL question with three result columns for this chart.</p>}
    {usesTarget(type) && <Input label={t("Target")} type="number" step="any" value={settings.target} isDisabled={disabled}
      onChange={target => setSettings(current => ({ ...current, target }))} />}
  </div>;
}
