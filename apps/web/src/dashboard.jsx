import { MetricSources } from "./metric-source";
import React, { useEffect, useRef, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { ArrowDown, ArrowUp, GripHorizontal, MoveDiagonal, Pencil } from "lucide-react";
import { RiBarChartBoxLine, RiFilter3Line, RiListUnordered, RiStackLine } from "@remixicon/react";
import { StatCards } from "@/components/application/dashboard/stat-cards";
import { Skeleton, SkeletonText } from "@/components/base/skeleton/skeleton";
import { Button } from "@/components/base/buttons/button";
import { DashboardFilters } from "./linked-filters";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Tab, TabList, TabPanel, Tabs } from "@/components/base/tabs/tabs";
import { SqlParameters } from "./sql-parameters";
import { ExportActions } from "./export-actions";
import { ChartTable } from "./chart-table";
import { isPostgres } from "./source-engines.mjs";
import { Choice } from "./choice";

const tabKey = id => id == null ? "overview" : String(id);
const overview = { id: null, name: "Overview" };

const widthOptions = Array.from({ length: 10 }, (_, index) => [String(index + 3), `${index + 3} of 12 columns`]);
const heightOptions = Array.from({ length: 6 }, (_, index) => [String(index + 3), `${index + 3} rows`]);

const builtInFilters = [["category", "Category"], ["start", "Start date"], ["end", "End date"]];
const supportsPoints = type => type === "line" || type === "bar";

function crossValue(raw, key) {
  if (!["string", "number", "boolean"].includes(typeof raw) || raw === "") return null;
  const value = String(raw);
  if (value.length > (key === "category" ? 500 : 2000)) return null;
  if (key === "start" || key === "end" || key.startsWith("date:")) {
    return /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value) ? value.slice(0, 10) : null;
  }
  if (key.startsWith("number:") && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
  if (key.startsWith("boolean:") && !["true", "false"].includes(value)) return null;
  return value;
}

function CategoryBinding({ card, form, setForm, onSave, busy }) {
  const visual = !("sql" in form);
  return <div className="builder-section">
    {visual ? <Choice label="Category column" value={form.dashboardCategory ? `column:${form.dashboardCategory}` : "none"}
      options={[["none", "Unbound"], ...form.columns.map(column => [`column:${column.name}`, column.label ?? column.name])]}
      onChange={value => setForm({ ...form, dashboardCategory: value === "none" ? "" : value.slice(7) })}
      disabled={busy} /> :
      <Textarea label="SQL question" value={form.sql} onChange={sql => setForm({ ...form, sql })} rows={8}
        hint={!isPostgres(form.engine) ? "Use the named parameter settings below."
          : "Use the named parameter settings below or the positional dashboard bindings."} />}
    {!visual && <SqlParameters value={form.parameters ?? []} busy={busy}
      onChange={parameters => setForm({ ...form, parameters })} />}
    <Button size="small" variant="secondary" className="self-start" disabled={busy}
      onClick={() => onSave(card.id, visual ? { column: form.dashboardCategory } : { sql: form.sql, parameters: form.parameters })}>Save category binding</Button>
  </div>;
}

function DrillRows({ selection, request, onClose }) {
  const { errorText } = useWorkspaceLanguage();
  const [detail, setDetail] = useState(null);
  const [inspecting, setInspecting] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("dashboard/drill", selection.body)
      .then(rows => { if (active) setDetail(rows); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [request, selection]);
  return <Modal isOpen size="xl" onOpenChange={open => { if (!open) onClose(); }}>
    <ModalHeader title={`Underlying rows · ${selection.label}`} description={selection.previousStage ? `${selection.name} · Previous query stage` : selection.name} />
    <ModalBody>
      {error ? <p role="alert" className="text-body-regular text-text-error-primary">{errorText(error)}</p> : detail ? <>
        <p className="text-caption-1-regular text-text-secondary mb-3">{detail.rows.length} rows{detail.truncated ? " shown · result truncated" : ""}</p>
        <ChartTable name="Underlying rows" result={detail} />
      </> : <p role="status" className="text-body-regular">Loading underlying rows…</p>}
    </ModalBody>
    <ModalFooter><Button variant="secondary" onClick={onClose}>Close</Button></ModalFooter>
  </Modal>;
}

export function Dashboard({ initialTab = "overview", author, collectionId, dashboardId, sources, cards, setCards, request, perform, busy, loading, setStatus,
  start, setStart, end, setEnd, relativeRange, setRelativeRange, category, setCategory, parameterFilters, setParameterFilters, applyFilters, onClearFilters, refresh, onRefreshData, Chart, emptyState, crossFilter, onCrossFilter, exportFilters, viewControls, dataTools }) {
  const { t, locale, isPersian, errorText } = useWorkspaceLanguage();
  const [draft, setDraft] = useState(null);
  const [tabs, setTabs] = useState(null);
  const [currentTab, setCurrentTab] = useState(initialTab);
  const [newTabName, setNewTabName] = useState(null);
  const [tabError, setTabError] = useState("");
  useEffect(() => {
    let active = true;
    request(`dashboard/tabs/${collectionId}${dashboardId ? `?dashboardId=${dashboardId}` : ""}`).then(rows => {
      if (active) setTabs([overview, ...rows]);
    }).catch(() => {
      if (active) setTabs([]);
    });
    return () => { active = false; };
  }, [collectionId, dashboardId, request]);
  const [detail, setDetail] = useState(null);
  const [inspecting, setInspecting] = useState(null);
  const [binding, setBinding] = useState(null);
  const dragging = useRef(null);
  const grid = useRef(null);
  const displayed = (draft ?? cards).filter(card => tabKey(card.tabId) === currentTab);
  const tabOptions = (tabs ?? []).map(tab => [tabKey(tab.id), tab.id == null ? t(tab.name) : tab.name]);
  const customFilters = new Map(cards.flatMap(card => (card.customFilters ?? []).map(filter => [filter.key, filter])));
  const changed = draft && draft.some((card, index) => {
    const saved = cards[index];
    return !saved || saved.id !== card.id || saved.width !== card.width || saved.height !== card.height || saved.tabId !== card.tabId;
  });

  function move(from, to) {
    if (from === to || to < 0 || from < 0 || to >= displayed.length) return;
    setDraft(current => {
      const reordered = [...current];
      reordered.splice(to, 0, reordered.splice(from, 1)[0]);
      return reordered;
    });
  }

  function selectTab(key) {
    setInspecting(null);
    setCurrentTab(String(key));
    setBinding(null);
    setDetail(null);
  }

  function createTab(event) {
    event.preventDefault();
    perform(async () => {
      setTabError("");
      try {
        const tab = await request("dashboard/tabs", { collectionId, dashboardId, name: newTabName.trim() });
        setTabs(current => [...current, tab]);
        setNewTabName(null);
        selectTab(tabKey(tab.id));
        setStatus("Dashboard tab added.");
      } catch (error) {
        setTabError(error.message);
      }
    });
  }

  function moveToTab(card, key) {
    const target = tabs.find(tab => tabKey(tab.id) === key);
    if (!target || target.id === card.tabId) return;
    setDraft(current => [...current.filter(item => item.id !== card.id), { ...card, tabId: target.id }]);
    setBinding(null);
  }

  function resize(id, dimensions) {
    setDraft(current => current?.map(card => card.id === id ? { ...card, ...dimensions } : card));
  }

  function resizePointer(event, card) {
    if (event.button !== 0 || !window.matchMedia("(min-width: 760px)").matches) return;
    const target = event.currentTarget;
    const columnWidth = (grid.current.clientWidth + 16) / 12;
    const { clientX, clientY, pointerId } = event;
    target.setPointerCapture(pointerId);
    function onMove(next) {
      resize(card.id, {
        width: Math.max(3, Math.min(12, card.width + Math.round((next.clientX - clientX) * (isPersian ? -1 : 1) / columnWidth))),
        height: Math.max(3, Math.min(8, card.height + Math.round((next.clientY - clientY) / 88))),
      });
    }
    function stop() {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("lostpointercapture", stop);
    }
    target.addEventListener("pointermove", onMove);
    target.addEventListener("lostpointercapture", stop);
  }

  function save() {
    perform(async () => {
      await request("dashboard/layout", { collectionId, dashboardId, cards: draft.map(({ id, width, height, tabId }) => ({
        id, width, height, tabId, fromTabId: cards.find(card => card.id === id)?.tabId,
      })) });
      setCards(draft);
      setDraft(null);
      setBinding(null);
      setStatus("Dashboard layout saved.");
    });
  }

  function toggleBinding(card) {
    if (binding?.id === card.id) return setBinding(null);
    perform(async () => setBinding({ id: card.id, form: await request("dashboard/binding", { questionId: card.id }) }));
  }

  function saveBinding(questionId, value) {
    perform(async () => {
      await request("dashboard/binding/save", { questionId, ...value });
      const result = await refresh();
      const updated = new Map(result.map(card => [card.id, card]));
      setDraft(current => current?.filter(card => updated.has(card.id))
        .map(({ id, width, height, tabId }) => ({ ...updated.get(id), width, height, tabId })));
      setBinding(null);
      setStatus("Category binding saved.");
    });
  }

  function saveCrossFilterKey(card, key) {
    perform(async () => {
      const updated = await request("dashboard/cross-filter", { questionId: card.id, filterKey: key === "none" ? null : key });
      const updateCard = item => item.id === card.id ? { ...item, crossFilterKey: updated.filterKey } : item;
      setCards(current => current.map(updateCard));
      setDraft(current => current?.map(updateCard));
      if (crossFilter?.questionId === card.id) await refresh(null);
      setStatus("Cross-filter setting saved.");
    });
  }

  function crossTargets(card) {
    const targets = new Map(builtInFilters);
    for (const other of cards) {
      if (other.id === card.id) continue;
      for (const filter of other.customFilters ?? []) targets.set(filter.key, `${filter.name} (${filter.type})`);
    }
    return targets;
  }

  function pointAction(card, point, drill, cross) {
    if (cross) {
      const value = crossValue(point.row[card.x], card.crossFilterKey);
      if (value === null) return null;
      const active = crossFilter?.questionId === card.id && crossFilter.value === value;
      return {
        label: `Filter dashboard by ${point.label}`,
        pressed: active,
        activate: () => onCrossFilter(active ? null : {
          questionId: card.id, value, filterLabel: crossTargets(card).get(card.crossFilterKey) ?? card.crossFilterKey,
        }),
      };
    }
    if (!drill) return null;
    return {
      label: `Show rows for ${point.label}`,
      activate: () => setDetail({ name: card.name, label: point.label, previousStage: drill.previousStage, body: {
        questionId: card.id, start: drill.start, end: drill.end, category: drill.category, key: drill.keys[point.index],
      } }),
    };
  }

  const visibleResults = displayed.filter(card => card.result && !card.error);
  const applied = exportFilters;
  const activeFilters = [applied?.start, applied?.end, applied?.category,
    ...Object.values(applied?.parameterFilters ?? {})].filter(value => value !== "" && value != null).length + Number(Boolean(crossFilter)) +
    Number(Boolean(applied?.relativeRange && applied.relativeRange !== "custom"));
  const summary = [
    {
      label: "Charts on this tab", value: displayed.length.toLocaleString(locale), icon: RiBarChartBoxLine, tone: "blue",
      hint: "Charts assigned to the selected dashboard tab.",
    },
    {
      label: "Dashboard tabs", value: tabs?.length.toLocaleString(locale) ?? "—", icon: RiStackLine, tone: "purple",
      hint: "Tabs in this dashboard, including Overview.",
    },
    {
      label: "Result rows shown",
      value: visibleResults.length ? visibleResults.reduce((count, card) => count + card.result.rows.length, 0).toLocaleString(locale) : "—",
      icon: RiListUnordered, tone: "emerald",
      hint: "Rows returned by the charts on this tab after filters and query limits.",
    },
    {
      label: "Active filters", value: activeFilters.toLocaleString(locale), icon: RiFilter3Line, tone: "orange",
      hint: "Applied dashboard filters, including any selection made on a chart.",
    },
  ];

  return <>
    <DashboardFilters author={author} collectionId={collectionId} dashboardId={dashboardId} sources={sources} customFilters={customFilters}
      request={request} busy={busy} editing={Boolean(draft)} start={start} setStart={setStart} end={end} setEnd={setEnd}
      relativeRange={relativeRange} setRelativeRange={setRelativeRange} category={category} setCategory={setCategory} parameterFilters={parameterFilters}
      setParameterFilters={setParameterFilters} applyFilters={applyFilters} onClearFilters={onClearFilters} onRefreshData={onRefreshData} viewControls={viewControls?.(Boolean(draft))} />
    {dataTools}
    {crossFilter && <div className="panel row-between">
      <p className="text-body-medium" role="status">{t("Cross-filter")}: {t(crossFilter.filterLabel ?? "Category")} = {crossFilter.value}</p>
      <Button size="small" variant="secondary" disabled={busy || Boolean(draft)}
        onClick={() => onCrossFilter(null)}>{t("Clear cross-filter")}</Button>
    </div>}
    {tabs?.length === 0 && <p role="alert" className="text-body-regular text-text-error-primary">{t("Dashboard tabs could not be loaded.")}</p>}
    <Tabs selectedKey={currentTab} onSelectionChange={selectTab} isDisabled={busy}>
      <div className="dashboard-tabbar">
        <div className="min-w-0 flex-1 overflow-x-auto">
          <TabList aria-label={t("Dashboard tabs")}>
            {(tabs?.length ? tabs : [overview]).map(tab => <Tab key={tabKey(tab.id)} id={tabKey(tab.id)}>{tab.id == null ? t(tab.name) : <bdi>{tab.name}</bdi>}</Tab>)}
          </TabList>
        </div>
        {author && <div className="dashboard-tab-actions">
          <Button variant="secondary" size="small" disabled={busy || !tabs?.length}
            onClick={() => { setTabError(""); setNewTabName(""); }}>{t("Add tab")}</Button>
          {!draft && cards.length > 0 &&
            <Button variant="secondary" size="small" leadingIcon={Pencil} disabled={busy} onClick={() => setDraft(cards)}>{t("Edit dashboard")}</Button>}
        </div>}
      </div>
      {draft && <div className="dashboard-edit-toolbar">
        <p className="text-body-regular text-text-secondary">{t("Reorder or resize cards, or move them to another tab.")}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => { setDraft(null); setBinding(null); }}>{t(changed ? "Discard layout changes" : "Done editing")}</Button>
          <Button disabled={busy || !changed} onClick={save}>{t("Save layout")}</Button>
        </div>
      </div>}
    <TabPanel id={currentTab}>
      {loading && <p className="sr-only" role="status">{t("Loading dashboard charts")}</p>}
      {!loading && !displayed.length && (currentTab === "overview" && emptyState
        ? emptyState
        : <p className="panel text-body-regular text-text-secondary">{t("No charts on this tab.")}</p>)}
    <div className="dashboard-grid" ref={grid} aria-busy={loading}>
      {loading && <div className="panel col-span-full" aria-hidden="true">
        <SkeletonText lines={2} className="max-w-44" />
        <Skeleton className="h-52 w-full" />
      </div>}
      {!loading && displayed.map((card, index) => {
        const drill = !draft && supportsPoints(card.chartType) ? card.drill : null;
        const cross = !draft && supportsPoints(card.chartType) && card.crossFilterKey;
        const inspect = drill && inspecting === card.id;
        const targets = draft && supportsPoints(card.chartType) ? crossTargets(card) : null;
        return <section className="panel dashboard-card" key={card.id}
        data-card-id={card.id} style={{ "--card-width": card.width, "--card-height": card.height }}
        onDragOver={draft ? event => { if (dragging.current !== null) event.preventDefault(); } : undefined}
        onDrop={draft ? event => {
          event.preventDefault();
          const source = displayed.findIndex(item => item.id === dragging.current);
          dragging.current = null;
          move(source, index);
        } : undefined}>
        <div className="row-between dashboard-card-heading">
          <h2 className="text-headline-medium">{card.name}</h2>
          {draft && <Button variant="ghost" size="small" iconOnly leadingIcon={GripHorizontal} draggable={!busy}
            aria-label={`Drag ${card.name} to reorder`} className="drag-handle"
            onDragStart={event => {
              dragging.current = card.id;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(card.id));
            }} onDragEnd={() => { dragging.current = null; }} />}
        </div>
        {draft && <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button iconOnly size="small" variant="secondary" leadingIcon={ArrowUp} disabled={busy || index === 0}
              aria-label={`Move ${card.name} earlier`} onClick={() => move(index, index - 1)} />
            <Button iconOnly size="small" variant="secondary" leadingIcon={ArrowDown} disabled={busy || index === draft.length - 1}
              aria-label={`Move ${card.name} later`} onClick={() => move(index, index + 1)} />
            <Button size="small" variant="secondary" disabled={busy} aria-expanded={binding?.id === card.id}
              onClick={() => toggleBinding(card)}>Category binding</Button>
          </div>
          <div className="form-grid">
            <Choice label={`Width for ${card.name}`} value={String(card.width)} options={widthOptions}
              onChange={value => resize(card.id, { width: Number(value) })} disabled={busy} />
            <Choice label={`Height for ${card.name}`} value={String(card.height)} options={heightOptions}
              onChange={value => resize(card.id, { height: Number(value) })} disabled={busy} />
          </div>
          {tabOptions.length > 1 && <Choice label={`Tab for ${card.name}`} value={tabKey(card.tabId)} options={tabOptions}
            onChange={key => moveToTab(card, key)} disabled={busy} />}
          {targets && <Choice label={`Cross-filter for ${card.name}`} value={card.crossFilterKey || "none"}
            options={[["none", "Off"], ...targets]} disabled={busy} onChange={key => saveCrossFilterKey(card, key)} />}
          {binding?.id === card.id && <CategoryBinding card={card} form={binding.form} setForm={form => setBinding({ id: card.id, form })} onSave={saveBinding} busy={busy} />}
        </div>}
        {card.error ? <p role="alert" className="text-body-regular">{errorText(card.error)}</p> : <>
          <Chart result={card.result} x={card.x} y={card.y} name={card.name} type={card.chartType} options={card.chartOptions} height={card.height * 88 - 72}
            pointAction={!busy && (cross || drill) ? point => pointAction(card, point, drill, cross && !inspect) : undefined} />
          {cross && drill && <Button size="small" variant="secondary" disabled={busy} aria-pressed={Boolean(inspect)}
            onClick={() => setInspecting(inspect ? null : card.id)}>{inspect ? "Use cross-filter clicks" : "Inspect underlying rows"}</Button>}
          {cross && !inspect && <p className="text-caption-1-regular text-text-secondary">
            Select a point to filter other cards by {crossTargets(card).get(card.crossFilterKey) ?? card.crossFilterKey}.
          </p>}
          {drill && (!cross || inspect) && <p className="text-caption-1-regular text-text-secondary">Select a chart point to see its underlying rows.</p>}
          <MetricSources sources={card.result.metricSources} />
          <p className="text-caption-1-regular text-text-secondary">{card.result.rows.length} rows
            {card.result.truncated ? " · truncated" : ""} · {(card.result.dateBindings?.join() === "end" ? "End date bound" :
              ["No date binding", "Start date bound", "Start and end dates bound"][card.result.dateParameters])}</p>
          <p className="text-caption-1-regular text-text-secondary">{card.result.categoryBound ? "Category bound" : "No category binding"}</p>
          {card.cachedAt && <p className="text-caption-1-regular text-text-secondary">Cached result · {new Date(card.cachedAt).toLocaleTimeString()}</p>}
          {!draft && <ExportActions label={`Export ${card.name}`} endpoint="dashboard/export"
            payload={{ ...exportFilters, questionId: card.id }} disabled={busy || !exportFilters} />}
        </>}
        {draft && <Button variant="ghost" size="xs" iconOnly leadingIcon={MoveDiagonal} tabIndex={-1}
          aria-label={`Drag to resize ${card.name}`} className="resize-handle" disabled={busy}
          onPointerDown={event => resizePointer(event, card)} />}
      </section>;
      })}
    </div>
    </TabPanel>
    </Tabs>
    <details className="dashboard-summary builder-advanced">
      <summary className="text-body-medium">{t("Dashboard overview")}</summary>
      <div className="dashboard-summary-grid">
        <StatCards variant="footer" stats={summary.map(stat => ({ ...stat, label: t(stat.label), hint: t(stat.hint) }))} />
      </div>
    </details>
    {newTabName !== null && <Modal isOpen size="sm" onOpenChange={open => { if (!open && !busy) setNewTabName(null); }}>
      <form onSubmit={createTab}>
        <ModalHeader title={t("Add dashboard tab")} />
        <ModalBody>
          <Input label={t("Tab name")} value={newTabName} onChange={setNewTabName} maxLength={80}
            isDisabled={busy} autoFocus />
          {tabError && <p role="alert" className="text-body-regular text-text-error-primary">{errorText(tabError)}</p>}
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setNewTabName(null)}>{t("Cancel")}</Button>
          <Button type="submit" disabled={busy || !newTabName.trim()}>Create tab</Button>
        </ModalFooter>
      </form>
    </Modal>}
    {detail && <DrillRows selection={detail} request={request} onClose={() => setDetail(null)} />}
  </>;
}
