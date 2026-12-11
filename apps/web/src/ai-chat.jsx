import { MetricSources } from "./metric-source";
import { RiSideBarLine } from "@remixicon/react";
import { useWorkspaceLanguage } from "./workspace-language";
import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, ChartNoAxesColumn, ChevronRight, Database, Plus, Settings2, Sparkles } from "lucide-react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Tabs, TabList, Tab, TabPanel } from "@/components/base/tabs/tabs";
import { Textarea } from "@/components/base/textarea/textarea";
import { ChartTable } from "./chart-table";
import { ExportActions } from "./export-actions";
import { OpenRouterModel } from "./openrouter-model";
import { Choice } from "./choice";

const modes = [["answer", "Answer from data"], ["query", "Draft a SQL query"], ["chart", "Build a chart"], ["dashboard", "Build a dashboard"]];
const starters = [
  ["answer", "What stands out in this data?"],
  ["query", "Write a query to summarize the latest data."],
  ["chart", "Show a trend in this data as a chart."],
  ["dashboard", "Build a dashboard with key metrics and a breakdown."],
];

function Output({ turn, collections, request, Chart, onOpenSql, onDashboard, onSaved, onChartSaved }) {
  const { errorText } = useWorkspaceLanguage();
  const { plan, source, mode, saved } = turn;
  const [name, setName] = useState(mode === "chart" ? plan.cards[0].name : plan.name);
  const [collection, setCollection] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const destination = collection || collections[0]?.[0] || "";
  const sourceId = Number(source);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = { sourceId, collectionId: Number(destination), name: name.trim() };
      if (mode === "dashboard") {
        onSaved(await request("ai/dashboard", { ...payload, cards: plan.cards.map(({ result, ...card }) => card) }));
      } else {
        const { sql, x, y, chartType } = plan.cards[0];
        onSaved(await request("questions", { ...payload, sql, x, y, chartType }));
        onChartSaved();
      }
    } catch (error) { setError(error.message); }
    finally { setSaving(false); }
  }

  return <div className="ai-output-list">
    {plan.cards.map((card, index) => <article className="ai-artifact" key={index}>
      <h3 className="text-body-medium">{card.name}</h3>
      {card.result && (mode !== "answer" && card.chartType !== "table"
        ? <Chart result={card.result} x={card.x} y={card.y} type={card.chartType} name={card.name} height={185} />
        : <ChartTable name={card.name} result={card.result} />)}
      {card.result?.truncated && <p className="text-caption-1-regular text-text-secondary">Preview limited to 50 rows.</p>}
      {mode === "query" ? <pre className="ai-sql">{card.sql}</pre> : <details className="text-caption-1-regular">
        <summary className="cursor-pointer">View SQL</summary><pre className="ai-sql">{card.sql}</pre>
      </details>}
      <Button variant="secondary" size="small" className="self-start" onClick={() => onOpenSql(card, source)}>Open in SQL editor</Button>
      {card.result && <ExportActions label={`Export ${card.name}`} endpoint="preview/export"
        payload={{ sourceId, sql: card.sql, name: card.name, start: null, end: null }} />}
    </article>)}
    {["chart", "dashboard"].includes(mode) && (saved
      ? (mode === "dashboard" ? <Button variant="secondary" size="small" onClick={() => onDashboard(saved)}>Open dashboard tab</Button>
        : <p className="notice" role="status">Chart saved to your collection.</p>)
      : <form className="ai-artifact" onSubmit={save}>
        <Input label={mode === "dashboard" ? "Dashboard tab name" : "Chart name"} value={name} onChange={setName} maxLength={80} isDisabled={saving} />
        <Choice label="Save to collection" value={destination} options={collections} onChange={setCollection} disabled={saving} />
        {error && <p className="notice" role="alert">{errorText(error)}</p>}
        <Button type="submit" className="workspace-action self-start" disabled={saving || !name.trim() || !destination}>
          {saving ? "Saving…" : mode === "dashboard" ? "Save dashboard" : "Save chart"}
        </Button>
      </form>)}
  </div>;
}

export function AiChat({ active, launch, docked = false, onHide, workspace, request, Chart, onOpenSql, onDashboard, onChartSaved }) {
  const { t, errorText } = useWorkspaceLanguage();
  const [settings, setSettings] = useState(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [inheritModel, setInheritModel] = useState(true);
  const [suggestions, setSuggestions] = useState([]);
  const [reference, setReference] = useState(null);
  const [settingsError, setSettingsError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedSource, setSource] = useState("");
  const [mode, setMode] = useState("answer");
  const [shareRows, setShareRows] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState([]);
  const [selected, setSelected] = useState(-1);
  const [pane, setPane] = useState(docked ? "chat" : "outputs");
  const [pending, setPending] = useState("");
  const conversation = useRef(null);
  const sources = workspace.sources.map(source => [String(source.id), source.name]);
  const source = sources.some(([id]) => id === selectedSource) ? selectedSource : sources[0]?.[0] || "";
  const sourceName = sources.find(([id]) => id === source)?.[1];
  const collections = workspace.collections.map(collection => [String(collection.id), collection.name]);
  const selectedTurn = turns[selected];

  useEffect(() => {
    if (!launch) return;
    setSource(launch.sourceId);
    setMode("answer");
    setReference(null);
    if (docked) setPane("chat");
    setPrompt(`Summarize the data in ${launch.table}.`);
  }, [launch, docked]);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    request("ai/settings").then(result => {
      if (mounted) { setSettings(result); setModel(result.model); setInheritModel(result.useWorkspaceModel); }
    }).catch(error => { if (mounted) setSettingsError(error.message); });
    return () => { mounted = false; };
  }, [active, request]);

  useEffect(() => {
    if (active && conversation.current) conversation.current.scrollTop = conversation.current.scrollHeight;
  }, [active, pending, turns.length]);

  useEffect(() => {
    setSuggestions([]);
    setReference(null);
    if (!active || !source || !settings?.enabled) return;
    let current = true;
    request(`ai/suggestions/${source}`).then(items => { if (current) setSuggestions(items); }).catch(() => {});
    return () => { current = false; };
  }, [active, source, settings?.enabled, request]);

  const effectiveMode = settings?.executeQueries === false ? "query" : mode;

  async function updateSettings(disconnect) {
    setSettingsError("");
    setSaving(true);
    try {
      const result = disconnect ? await request("ai/disconnect", {}) : await request("ai/settings", { apiKey, model: inheritModel || !settings.allowPersonalModels ? "" : model });
      setApiKey("");
      setSettings(result);
      setModel(result.model); setInheritModel(result.useWorkspaceModel);
      if (!disconnect) setPane(docked ? "chat" : "outputs");
    } catch (error) {
      setSettingsError(error.message);
    } finally {
      setSaving(false);
    }
  }

  function showOutput(index, scroll = false) {
    setSelected(index);
    setPane("outputs");
    if (scroll && !docked && window.matchMedia("(max-width: 1050px)").matches) {
      requestAnimationFrame(() => document.getElementById("ai-workspace-output")?.scrollIntoView({ block: "start" }));
    }
  }

  async function send(event) {
    event.preventDefault();
    const message = prompt.trim();
    if (!message || !source || !settings?.enabled || pending) return;
    const history = turns.filter(turn => turn.source === source && turn.plan).flatMap(turn => [
      { role: "user", content: turn.prompt.slice(0, 1800) },
      ...(turn.mode !== "answer" && turn.plan.message ? [{ role: "assistant", content: turn.plan.message.slice(0, 1800) }] : []),
    ]).slice(-8);
    setPending(message);
    setPrompt("");
    const turn = { prompt: message, source, mode: effectiveMode };
    try {
      turn.plan = await request("ai/chat", { mode: effectiveMode, message, sourceId: Number(source), history, referenceModelId: reference?.source === source ? reference.id : null, shareRows: effectiveMode === "answer" && settings.shareRows && shareRows });
    } catch (error) {
      turn.error = error.message;
    } finally {
      setTurns(current => [...current, turn]);
      if (turn.plan?.cards.length) {
        if (docked) setSelected(turns.length);
        else showOutput(turns.length);
      }
      setPending("");
    }
  }

  const Heading = docked ? "h2" : "h1";
  const composerOptions = <>
        <div className="ai-composer-controls">
          <Choice label={t("Data source")} value={source} options={sources} onChange={setSource} disabled={Boolean(pending)} />
          <Choice label={t("Task")} value={effectiveMode} options={(settings?.executeQueries === false ? modes.filter(([task]) => task === "query") : modes).map(([id, label]) => [id, t(label)])} onChange={setMode} disabled={Boolean(pending)} />
        </div>
        {effectiveMode === "answer" && settings?.enabled && settings.shareRows && <Checkbox isSelected={shareRows} onChange={setShareRows} isDisabled={Boolean(pending)}>
          Share a sample of result rows with OpenRouter for a written answer
        </Checkbox>}
        {effectiveMode === "answer" && settings?.enabled && !settings.shareRows && <p className="text-caption-1-regular text-text-secondary">{t("Workspace policy keeps result rows inside DataMoon.")}</p>}
        <p className="text-caption-1-regular text-text-secondary">{t("OpenRouter receives your message, the selected source’s table and column names, and the SQL definition of any reference model you attach.")}</p>
  </>;
  const conversationPanel = (
    <section className="ai-conversation" aria-label={t("Data chat")}>
      <header className="row-between ai-conversation-header">
        <div className="min-w-0">
          <Heading className="text-title-2-semibold">{t("AI chat")}</Heading>
          <p className="ai-source-context text-caption-1-medium text-text-secondary"><Database size={14} aria-hidden="true" />{sourceName ? <bdi>{sourceName}</bdi> : t("No data source selected")}</p>
        </div>
        <Button size="small" variant="secondary" leadingIcon={Plus} disabled={Boolean(pending) || !turns.length} onClick={() => {
          setTurns([]); setSelected(-1); setPrompt(""); setShareRows(false); setReference(null);
        }}>{t("New chat")}</Button>
      </header>
      <div className="ai-chat-scroll" ref={conversation}>
        {!turns.length && !pending && <div className="ai-welcome">
          <span className="ai-welcome-icon" aria-hidden="true"><Sparkles size={docked ? 18 : 24} /></span>
          <h3 className={docked ? "text-headline-medium" : "text-title-2-semibold"}>{t("Ask your data")}</h3>
          {docked && settings?.enabled && !settings.configured ? <>
            <p className="text-caption-1-regular text-text-secondary">{t("Connect OpenRouter to ask questions or build charts from your data.")}</p>
            <Button size="small" className="self-start" onClick={() => setPane("settings")}>{t("Connect OpenRouter")}</Button>
          </> : <div className="ai-starters">
            {starters.filter(([task]) => settings?.executeQueries !== false ? !docked || task !== "query" : task === "query").map(([task, message]) => <Button key={task}
              variant="secondary" className="ai-starter rtl:[&>svg:last-child]:rotate-180" trailingIcon={docked ? ChevronRight : undefined} onClick={() => {
                setMode(task); setPrompt(message); setReference(null);
              }}>{docked ? { answer: "Summarize my data", query: "Draft a SQL query", chart: "Show a trend", dashboard: "Build a dashboard" }[task] : message}</Button>)}
            {suggestions.map(item => <Button key={item.id} variant="secondary" className="ai-starter rtl:[&>svg:last-child]:rotate-180" onClick={() => {
              setReference({ ...item, source }); setPrompt(item.message);
            }}>Explore {item.name}</Button>)}
          </div>}
        </div>}
        {(turns.length > 0 || pending) && <ol className="ai-messages" aria-label="Conversation">
          {turns.map((turn, index) => <li className="ai-turn" key={index}>
            <p className="ai-user-message" dir="auto">{turn.prompt}</p>
            {turn.error && <p className="notice" role="alert">{errorText(turn.error)}</p>}
            {turn.plan?.warning && <p className="notice" role="status">{turn.plan.warning} Query results are available in Outputs.</p>}
            {turn.plan?.message && <p className="ai-reply" dir="auto">{turn.plan.message}</p>}
            <MetricSources sources={turn.plan?.metricSources} />
            {turn.plan?.cards.length > 0 && <Button size="small" variant="secondary" className="self-start"
              leadingIcon={ChartNoAxesColumn} onClick={() => showOutput(index, true)}>{turn.plan.cards.length > 1 ? "View outputs" : turn.mode === "answer"
                ? "View query results" : turn.plan.cards[0].name}</Button>}
          </li>)}
          {pending && <li className="ai-turn"><p className="ai-user-message" dir="auto">{pending}</p>
            <p role="status" className="text-body-regular text-text-secondary">Working on your request…</p></li>}
        </ol>}
      </div>
      <form className="ai-compose" onSubmit={send}>
        {settings?.enabled === false && <p className="notice" role="status">{settings.instanceEnabled ? "Your administrator has disabled AI chat for this account." : "AI is disabled for this workspace."}</p>}
        {!docked && settings?.enabled && !settings.configured && <Button variant="secondary" size="small" className="self-start"
          onClick={() => { setPane("settings"); if (window.matchMedia("(max-width: 1050px)").matches)
            requestAnimationFrame(() => document.getElementById("ai-workspace-output")?.scrollIntoView()); }}>{t("Connect OpenRouter")}</Button>}
        {reference?.source === source && <Button variant="ghost" size="small" className="self-start"
          onClick={() => setReference(null)}>Remove reference model: {reference.name}</Button>}
        <div className="ai-input-row">
          <Textarea aria-label="Message" value={prompt} onChange={value => { setPrompt(value); if (reference?.metric) setReference(null); }} maxLength={3000} rows={2}
            placeholder="Ask about your data…" isDisabled={Boolean(pending)} />
          <Button type="submit" leadingIcon={ArrowUp} iconOnly aria-label={t("Send")} className="workspace-action ai-send"
            disabled={!settings?.enabled || !source || !prompt.trim() || Boolean(pending)} />
        </div>
        {docked ? <details className="ai-dock-options">
          <summary className="text-caption-1-medium">Data, task and sharing</summary>
          {composerOptions}
        </details> : composerOptions}
      </form>
    </section>
  );
  const inspectorPanel = (
    <aside id="ai-workspace-output" className="ai-inspector" aria-label="AI workspace panels">
      {!docked && <div className="ai-inspector-switch" aria-label="AI panels" role="group">
        <Button size="small" variant={pane === "outputs" ? "secondary" : "ghost"} leadingIcon={ChartNoAxesColumn}
          aria-pressed={pane === "outputs"} onClick={() => setPane("outputs")}>Outputs</Button>
        <Button size="small" variant={pane === "settings" ? "secondary" : "ghost"} leadingIcon={Settings2}
          aria-pressed={pane === "settings"} onClick={() => setPane("settings")}>OpenRouter</Button>
      </div>}
      <div className="ai-inspector-body">
        {pane === "outputs" ? selectedTurn?.plan?.cards.length
          ? <Output key={selected} turn={selectedTurn} {...{ collections, request, Chart, onOpenSql, onDashboard, onChartSaved }}
              onSaved={saved => setTurns(current => current.map(turn => turn === selectedTurn ? { ...turn, saved } : turn))} />
          : <p className="ai-output-empty text-body-regular text-text-secondary">Your query results, charts, and dashboard drafts appear here.</p>
          : <form className="ai-output-list" onSubmit={event => { event.preventDefault(); updateSettings(false); }}>
            <h2 className="text-headline-medium">OpenRouter settings</h2>
            <p className="text-caption-1-medium text-text-secondary" role="status">{settings?.configured ? "API key saved" : "Add your API key"}</p>
            <Input label="OpenRouter API key" type="password" autoComplete="new-password" maxLength={512}
              placeholder={settings?.configured ? "Enter a new key to replace it" : "sk-or-…"}
              value={apiKey} onChange={setApiKey} isDisabled={saving || !settings?.enabled} />
            {settings?.allowPersonalModels && <Checkbox isSelected={inheritModel} onChange={setInheritModel} isDisabled={saving || !settings.enabled}>
              Use workspace model ({settings.defaultModel})
            </Checkbox>}
            {settings && !settings.allowPersonalModels && <p className="text-caption-1-regular">Workspace model: {settings.defaultModel}</p>}
            {settings?.allowPersonalModels && !inheritModel && <OpenRouterModel active={active && settings?.enabled} request={request} value={model} onChange={setModel} disabled={saving || !settings?.enabled} />}
            {settingsError && <p className="notice" role="alert">{errorText(settingsError)}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="small" disabled={!settings?.enabled || saving || (!inheritModel && settings.allowPersonalModels && !model.trim()) || (!settings.configured && !apiKey.trim())}>Save OpenRouter settings</Button>
              {settings?.configured && <Button variant="secondary" size="small" disabled={saving} onClick={() => updateSettings(true)}>Remove API key</Button>}
            </div>
          </form>}
      </div>
    </aside>
  );

  return docked ? <Tabs className="ai-workbench-docked" selectedKey={pane} onSelectionChange={setPane}>
    <div className="flex items-center gap-1 pe-2">
      <div className="min-w-0 flex-1">
        <TabList aria-label="AI panels" className="ai-dock-tabs">
          <Tab id="chat">{t("Chat")}</Tab>
          <Tab id="outputs">Outputs</Tab>
          <Tab id="settings">OpenRouter</Tab>
        </TabList>
      </div>
      {onHide && <Button iconOnly size="small" variant="ghost" className="ai-dock-hide" leadingIcon={RiSideBarLine}
        aria-label={t("Hide chat")} title={t("Hide chat")} aria-controls="dashboard-ai-panel" aria-expanded onClick={onHide} />}
    </div>
    <TabPanel id="chat">{conversationPanel}</TabPanel>
    <TabPanel id="outputs">{pane === "outputs" && inspectorPanel}</TabPanel>
    <TabPanel id="settings">{pane === "settings" && inspectorPanel}</TabPanel>
  </Tabs> : <div className="ai-workbench">{conversationPanel}{inspectorPanel}</div>;
}
