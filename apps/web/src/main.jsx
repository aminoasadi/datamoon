import { WorkspaceTimeZone } from "./workspace-time";
import { RiSideBarLine } from "@remixicon/react";
import { AccountMenu, AccountSettings } from "./account-settings";
import { WorkspaceHelp } from "./workspace-help";
import { FileReplacement } from "./file-replacement";
import { SheetRefresh } from "./sheet-refresh";
import { SimpleWorkspace, WorkspaceIntro } from "./simple-workspace";
import { CollectionImport } from "./collection-import";
import { CollectionSnapshot } from "./collection-snapshot";
import { DependencyGraph } from "./dependency-graph";
import { Metrics } from "./metrics";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Database, LayoutDashboard, Plus, SquareTerminal, ChartNoAxesColumn, ArrowUpRight, Play, SlidersHorizontal, Shield, Link2, ListChecks, Sparkles, ShieldCheck, GitBranch, UserRound, UsersRound, KeyRound, ChevronRight, Search, House, MessageCircle, Building2, Table2, Files, CircleAlert, Layers3, ShieldUser, History, CircleHelp } from "lucide-react";
import { Bar, BarChart, Line, LineChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Tab, TabList, TabPanel, Tabs } from "@/components/base/tabs/tabs";
import { Textarea } from "@/components/base/textarea/textarea";
import { DirectionProvider } from "@/components/foundations/direction/direction";
import { EmailSchedules } from "./email-schedules";
import { ExportActions } from "./export-actions";
import { ChartTable } from "./chart-table";
import { SqlParameters } from "./sql-parameters";
import { SqlSnippets } from "./sql-snippets";
import { VisualQuery } from "./visual-query";
import { Choice } from "./choice";
import { ChartPicker, ChartSettings } from "./chart-picker";
import { chartConfigIssue, savedChartOptions } from "./chart-data.mjs";
import { engineLabel, isPostgres } from "./source-engines.mjs";
import { Transforms } from "./transforms";
import { Connections } from "./connections";
import { Dashboard } from "./dashboard";
import { ModelsDialog } from "./models";
import { AiGovernance } from "./ai-governance";
import { AiChat } from "./ai-chat";
import { ErroringQuestions } from "./erroring-questions";
import { ContentDiagnostics } from "./content-diagnostics";
import { DataStudio, Glossary } from "./data-studio";
import { DependencyDiagnostics } from "./dependency-diagnostics";
import { ApplicationLogs } from "./application-logs";
import { Jobs } from "./jobs";
import { SchemaViewer } from "./schema-viewer";
import { Permissions } from "./permissions";
import { PeopleAdmin, AcceptInvitation } from "./people";
import { SessionManagement, AuthenticationSettings } from "./session-management";
import { AccessPanel, SignIn } from "./access";
import "@/styles/globals.css";
import "./workspace.css";

const sampleSql = `SELECT to_char(date_trunc('month', ordered_at), 'Mon') AS month,
       sum(amount) AS revenue
FROM public.orders
WHERE ($1::date IS NULL OR ordered_at >= $1::date)
  AND ($2::date IS NULL OR ordered_at <= $2::date)
  AND ($3::text IS NULL OR category = $3::text)
GROUP BY date_trunc('month', ordered_at)
ORDER BY date_trunc('month', ordered_at);`;

const mysqlSample = "SELECT 1 AS value;";

const adminGroups = [
  ["Data", [["Data sources", Database], ["Data transforms", Layers3]]],
  ["People and access", [["People", UserRound], ["Groups", UsersRound], ["Permissions", KeyRound],
    ["Access", Shield], ["Sessions", History], ["Authentication", ShieldUser]]],
  ["Content health", [["Collection snapshots", Files], ["Dependency diagnostics", GitBranch], ["Content diagnostics", Files], ["Erroring questions", CircleAlert]]],
  ["Operations", [["Jobs", ListChecks], ["Alerts management", ListChecks], ["Application logs", ListChecks], ["Model persistence log", ListChecks], ["Help", CircleHelp]]],
  ["AI", [["AI governance", ShieldCheck]]],
];
const adminSections = adminGroups.flatMap(([, entries]) => entries);

const sections = [
  ["Dashboard", LayoutDashboard],
  ["Visual builder", SlidersHorizontal],
  ["SQL questions", SquareTerminal],
  ["Schema viewer", Table2],
  ["Data Studio", Layers3], ["Metrics", ChartNoAxesColumn], ["Glossary", Files], ["Dependency explorer", GitBranch], ["Dependency graph", GitBranch],
];

async function request(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "login") window.dispatchEvent(new Event("datamoon:session-ended"));
    throw Object.assign(new Error(result.message), { status: response.status });
  }
  return result;
}

function pointHandlers(action) {
  if (!action) return {};
  return {
    role: "button", tabIndex: 0, "aria-label": action.label, "aria-pressed": action.pressed,
    className: "drill-point", onClick: action.activate,
    onKeyDown: event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        action.activate();
      }
    },
  };
}

const AdvancedChart = lazy(() => import("./advanced-chart"));

function Chart({ result, x, y, name, type = "bar", options = {}, height = 280, pointAction }) {
  if (type === "table") return <ChartTable name={name} result={result} />;
  if (type === "kpi") return <div className="py-8" role="group" aria-label={name}>
    <p className="text-title-1-medium">{result.rows.length === 1 ? String(result.rows[0][y] ?? "—") : "—"}</p>
    <p className="text-caption-1-regular text-text-secondary">{result.rows.length === 1 ? y : "A KPI requires exactly one result row."}</p>
  </div>;
  if (type !== "bar" && type !== "line") return <Suspense fallback={<p role="status">Loading chart…</p>}>
    <AdvancedChart type={type} result={result} x={x} y={y} name={name} options={options} height={height} />
  </Suspense>;
  const Plot = type === "line" ? LineChart : BarChart;
  const data = result.rows.map((row, index) => ({
    row, index, label: String(row[x] ?? "Empty"), value: Number(row[y]),
  })).filter(point => point.row[y] != null && Number.isFinite(point.value));
  const interactiveLine = pointAction ? ({ cx, cy, payload }) => payload && Number.isFinite(cx) && Number.isFinite(cy)
    ? <circle key={payload.index} cx={cx} cy={cy} r={5} fill="var(--color-chart-1)" {...pointHandlers(pointAction(payload))} /> : null : undefined;
  const interactiveBar = pointAction ? ({ x, y, width, height, payload }) => payload && Number.isFinite(x) && Number.isFinite(y)
    ? <rect x={x} y={height < 0 ? y + height : y} width={width} height={Math.max(3, Math.abs(height))}
        rx={4} fill="var(--color-chart-1)" stroke="var(--color-chart-1-active)" {...pointHandlers(pointAction(payload))} /> : null : undefined;
  if (!data.length) return <p className="text-body-regular text-text-secondary py-8">No numeric values for this chart.</p>;
  return <div className="chart" role="group" aria-label={name}>
    <ResponsiveContainer width="100%" height={height}>
      <Plot data={data} margin={{ left: 3, right: 12, top: 12, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--color-separator-border)" strokeDasharray="4 4" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--color-text-secondary)", fontSize: 12 }} />
        <YAxis width={60} tickLine={false} axisLine={false} tick={{ fill: "var(--color-text-secondary)", fontSize: 12 }} />
        <Tooltip />
        {type === "line" ? <Line name={y} dataKey="value" stroke="var(--color-chart-1-active)" strokeWidth={2} dot={interactiveLine} activeDot={pointAction ? false : undefined} isAnimationActive={false} /> :
          <Bar name={y} dataKey="value" fill="var(--color-chart-1)" stroke="var(--color-chart-1-active)" radius={[6, 6, 0, 0]} maxBarSize={62} shape={interactiveBar} isAnimationActive={false} />}
      </Plot>
    </ResponsiveContainer>
  </div>;
}

function SessionGate() {
  const [invitation, setInvitation] = useState(() => new URLSearchParams(location.hash.slice(1)).get("invite"));
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request("session").then(setSession).catch(error => setError(error.message));
    const endSession = () => setSession(current => ({ ...current, user: null, needsSetup: false }));
    window.addEventListener("datamoon:session-ended", endSession);
    return () => window.removeEventListener("datamoon:session-ended", endSession);
  }, []);
  if (!session) return <main className="sign-in"><p role={error ? "alert" : "status"}>{error || "Loading DataMoon…"}</p></main>;
  if (invitation !== null) {
    const exitInvitation = () => {
      history.replaceState(null, "", location.pathname + location.search);
      setInvitation(null);
    };
    return <AcceptInvitation token={invitation} request={request} signedIn={Boolean(session.user)}
      onExit={exitInvitation} onAccepted={user => { exitInvitation(); setSession(current => ({ ...current, user, needsSetup: false })); }} />;
  }
  if (!session.user) return <SignIn request={request} needsSetup={session.needsSetup} oidcEnabled={session.oidcEnabled}
    onSignedIn={user => setSession(current => ({ ...current, user, needsSetup: false }))} />;
  return <WorkspaceMode key={session.user.id} user={session.user} oidcEnabled={session.oidcEnabled}
    onProfileChange={name => setSession(current => ({ ...current, user: { ...current.user, name } }))}
    onSignOut={() => setSession(current => ({ ...current, user: null, needsSetup: false }))} />;
}

function WorkspaceMode(props) {
  const [mode, setMode] = useState(undefined);
  const [preferences, setPreferences] = useState(null);
  const [settingsSection, setSettingsSection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    Promise.all([request("ui-mode"), request("preferences")]).then(([data, saved]) => {
      if (active) { setMode(data.mode); setPreferences(saved); }
    })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!preferences) return;
    const { appearance, workspaceAppearance, workspaceName } = preferences;
    const theme = appearance === "workspace" ? workspaceAppearance : appearance;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && system.matches));
    apply();
    document.title = workspaceName;
    if (theme === "system") system.addEventListener("change", apply);
    return () => {
      system.removeEventListener("change", apply);
      document.documentElement.classList.remove("dark");
      document.title = "DataMoon";
    };
  }, [preferences]);

  async function choose(next) {
    setBusy(true);
    setError("");
    try { setMode((await request("ui-mode", { mode: next })).mode); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (mode === undefined) return <main className="sign-in"><p role={error ? "alert" : "status"}>{error || "Loading your workspace…"}</p></main>;
  if (mode === null) return <WorkspaceIntro onChoose={choose} busy={busy} error={error} />;
  const timeZone = preferences.timeZone === "workspace" ? preferences.workspaceTimeZone : preferences.timeZone;
  return <WorkspaceTimeZone.Provider value={timeZone}>
    <App key={mode} {...props} mode={mode} onSwitchMode={() => choose(mode === "simple" ? "advanced" : "simple")}
      modeBusy={busy} modeError={error} workspaceName={preferences.workspaceName} onAccountSettings={setSettingsSection} />
    {settingsSection && <AccountSettings key={settingsSection} section={settingsSection} user={props.user}
      preferences={preferences} request={request} onClose={() => setSettingsSection(null)}
      onSaved={({ name, ...saved }) => {
        if (name) props.onProfileChange(name);
        setPreferences(current => ({ ...current, ...saved }));
      }} />}
  </WorkspaceTimeZone.Provider>;
}

function dashboardLink(collectionId) {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("collection", collectionId);
  return url.href;
}

function App({ user, onSignOut, oidcEnabled, mode, onSwitchMode, modeBusy, modeError, workspaceName, onAccountSettings }) {
  const simple = mode === "simple";
  const [page, setPage] = useState("Dashboard");
  const [googleReturn] = useState(() => simple ? new URLSearchParams(location.search).get("googleSheets") : null);
  const [showSimpleUpload, setShowSimpleUpload] = useState(googleReturn === "connected" || googleReturn === "failed");
  useEffect(() => {
    if (!googleReturn) return;
    const url = new URL(location.href);
    url.searchParams.delete("googleSheets");
    history.replaceState(null, "", url);
  }, [googleReturn]);
  const [simpleUploadVersion, setSimpleUploadVersion] = useState(0);
  const [showQuestionPicker, setShowQuestionPicker] = useState(false);
  const [navSearch, setNavSearch] = useState("");
  const [workspace, setWorkspace] = useState({ sources: [], collections: [], questions: [] });
  const [collectionId, setCollectionId] = useState(() => new URLSearchParams(location.search).get("collection") ?? "");
  const admin = user.role === "admin";
  const author = user.role !== "viewer";
  const area = page === "AI chat" ? "chat" : adminSections.some(([label]) => label === page) ? "admin" : "home";
  const homeLinks = simple ? [["Dashboard", LayoutDashboard]] : sections.filter(([label]) => label === "Dashboard" || label === "Glossary" || author);
  const query = navSearch.trim().toLowerCase();
  const navigation = query
    ? [...homeLinks, ...(!simple && author ? [["AI chat", Sparkles]] : []), ...(!simple && admin ? adminSections : [])]
      .filter(([label]) => label.toLowerCase().includes(query))
    : area === "admin" ? adminSections : area === "home" ? homeLinks : [];
  const activeCollection = workspace.collections.find(collection => String(collection.id) === collectionId);
  const collectionQuestions = workspace.questions.filter(question => question.collectionId === activeCollection?.id);
  const collectionOptions = workspace.collections.map(collection => [String(collection.id), collection.name]);
  const [sourceId, setSourceId] = useState("");
  const [tables, setTables] = useState([]);
  const selectedSource = workspace.sources.find(source => String(source.id) === sourceId);
  const catalogVersion = selectedSource?.catalogVersion;
  const mysqlSource = Boolean(selectedSource && !isPostgres(selectedSource.engine));
  const visualSources = workspace.sources.filter(source => isPostgres(source.engine));
  const [sql, setSql] = useState(sampleSql);
  const [parameters, setParameters] = useState([]);
  const sqlEditor = useRef(null);
  const [snippetSelection, setSnippetSelection] = useState(null);
  const [modelDialog, setModelDialog] = useState(null);
  const [chartType, setChartType] = useState("bar");
  const [settings, setSettings] = useState({ secondary: "", target: "100" });
  const chartOptions = savedChartOptions(chartType, settings);
  const [questionName, setQuestionName] = useState("Monthly revenue");
  const [preview, setPreview] = useState(null);
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [cards, setCards] = useState([]);
  const [chatLaunch, setChatLaunch] = useState(null);
  const [showDockedChat, setShowDockedChat] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  const showChatButton = useRef(null);
  const dockedChatVisible = simple && author && page === "Dashboard" && showDockedChat;

  function openDockedChat() {
    setShowDockedChat(true);
    if (window.matchMedia("(max-width: 1099px)").matches) {
      requestAnimationFrame(() => document.getElementById("dashboard-ai-panel")?.scrollIntoView({ block: "start" }));
    }
  }
  const [dashboardStartTab, setDashboardStartTab] = useState("overview");
  const dashboardRequest = useRef(0);
  const [appliedDashboardFilters, setAppliedDashboardFilters] = useState(null);
  const [showEmailSchedules, setShowEmailSchedules] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [category, setCategory] = useState("");
  const [crossFilter, setCrossFilter] = useState(null);
  const [parameterFilters, setParameterFilters] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function changeSql(value) {
    setSql(value);
    setPreview(null);
  }

  function openSnippets() {
    const { selectionStart, selectionEnd } = sqlEditor.current;
    setSnippetSelection({ start: selectionStart, end: selectionEnd });
  }

  function insertSqlReference(reference, selection) {
    const { selectionStart, selectionEnd } = sqlEditor.current;
    const { start, end } = selection ?? { start: selectionStart, end: selectionEnd };
    changeSql(sql.slice(0, start) + reference + sql.slice(end));
    setSnippetSelection(null);
    requestAnimationFrame(() => {
      const editor = sqlEditor.current;
      editor?.focus();
      editor?.setSelectionRange(start + reference.length, start + reference.length);
    });
  }

  async function loadWorkspace() {
    const data = await request("workspace");
    setWorkspace(data);
    setSourceId(current => data.sources.some(source => String(source.id) === current)
      ? current : String(data.sources[0]?.id ?? ""));
    setCollectionId(current => current || String(data.collections[0]?.id ?? ""));
    return data;
  }

  useEffect(() => {
    loadWorkspace().catch(error => setError(error.message));
  }, []);

  useEffect(() => {
    if (page !== "Dashboard" || !activeCollection) return;
    let active = true;
    const version = ++dashboardRequest.current;
    setCards([]);
    setAppliedDashboardFilters(null);
    const filters = { collectionId: activeCollection.id, start: null, end: null };
    request("dashboard/run", filters)
      .then(result => {
        if (!active || version !== dashboardRequest.current) return;
        setCards(result);
        setAppliedDashboardFilters(filters);
      })
      .catch(error => { if (active && version === dashboardRequest.current) setError(error.message); });
    return () => { active = false; };
  }, [page, activeCollection?.id]);

  function updateMetadata(status) {
    const byId = new Map(status.map(source => [source.id, source]));
    setWorkspace(current => ({ ...current, sources: current.sources.map(source => {
      const updated = byId.get(source.id);
      if (!updated || updated.catalogVersion < source.catalogVersion ||
          (updated.catalogVersion === source.catalogVersion &&
            (updated.lastSyncAttempt ?? "") < (source.lastSyncAttempt ?? ""))) return source;
      return { ...source, ...updated };
    }) }));
  }

  useEffect(() => {
    if (!author || !["Data sources", "SQL questions", "Visual builder"].includes(page)) return;
    let active = true;
    const poll = setInterval(async () => {
      try {
        const status = await request("sources/metadata");
        if (active) updateMetadata(status);
      } catch {
        // Keep the last metadata status when a poll cannot complete.
      }
    }, 10000);
    return () => { active = false; clearInterval(poll); };
  }, [page, author]);

  useEffect(() => {
    if (!selectedSource) return;
    setSql(current => current === sampleSql || current === mysqlSample ? (mysqlSource ? mysqlSample : sampleSql) : current);
  }, [selectedSource?.id, mysqlSource]);

  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    setTables([]);
    request(`sources/${sourceId}/tables`).then(result => { if (active) setTables(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [sourceId, catalogVersion]);

  function navigate(next, focusContent = false) {
    setError("");
    setStatus("");
    if (next === "Dashboard") {
      setDashboardStartTab("overview");
      setStart("");
      setEnd("");
      setCategory("");
      setCrossFilter(null);
      setParameterFilters({});
    }
    setPage(next);
    if (focusContent) requestAnimationFrame(() => document.getElementById("workspace-main")?.focus());
  }

  async function perform(task) {
    setBusy(true);
    setError("");
    setStatus("");
    try { await task(); } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  async function connectionsChanged() {
    await loadWorkspace();
    setPreview(null);
  }

  function chooseSqlSource(value, engine) {
    setSourceId(value);
    setPreview(null);
    const example = isPostgres(engine) ? sampleSql : mysqlSample;
    if (sql === sampleSql || sql === mysqlSample) setSql(example);
  }

  async function connectionCreated(result) {
    await connectionsChanged();
    chooseSqlSource(String(result.id), result.engine);
    navigate("SQL questions");
    setStatus(`Connected to ${result.name}.`);
  }

  async function csvImported(result) {
    await loadWorkspace();
    setSourceId(String(result.sourceId));
    setParameters([]);
    setQuestionName(result.table);
    changeSql(`SELECT * FROM "${result.schema}"."${result.table}" LIMIT 100;`);
    navigate("SQL questions");
    setStatus(`Imported ${result.rowCount.toLocaleString()} rows into ${result.schema}.${result.table}.` +
      (result.catalogPending ? " The catalog is refreshing." : ""));
  }

  function runQuery() {
    setPreview(null);
    perform(async () => {
      const exportQuery = { sourceId: Number(sourceId), sql, parameters, start: null, end: null };
      const result = await request("preview", exportQuery);
      setX(result.columns[0] ?? "");
      setY(result.columns[1] ?? result.columns[0] ?? "");
      setPreview({ ...result, exportQuery });
    });
  }

  async function finishSave(added) {
    await loadWorkspace();
    if (added) navigate("Dashboard", true);
    setStatus(added ? "Chart saved and added to the dashboard." : "Question saved. You can find it under Saved questions.");
  }

  function startQuestion() {
    if (workspace.sources.length) setShowQuestionPicker(true);
    else if (admin) navigate("Data sources");
  }

  function saveQuestion(addToDashboard) {
    perform(async () => {
      await request("questions", { sourceId: Number(sourceId), name: questionName.trim(), collectionId: activeCollection.id, sql, parameters, x: x || preview.columns[0], y: y || preview.columns[0], chartType, chartOptions, addToDashboard });
      await finishSave(addToDashboard);
    });
  }

  function changeCollection(value) {
    setCards([]);
    setStart("");
    setEnd("");
    setCategory("");
    setCrossFilter(null);
    setParameterFilters({});
    setError("");
    setCollectionId(value);
    history.replaceState(null, "", dashboardLink(value));
  }

  async function refreshDashboard(nextCross = crossFilter, fresh = false) {
    const filters = {
      collectionId: activeCollection.id, start: start || null, end: end || null, category: category || null, parameterFilters,
      crossFilter: nextCross ? { questionId: nextCross.questionId, value: nextCross.value } : null,
    };
    const applied = fresh && appliedDashboardFilters ? appliedDashboardFilters : filters;
    const version = ++dashboardRequest.current;
    const updated = await request("dashboard/run", { ...applied, fresh });
    if (version !== dashboardRequest.current) return updated;
    setAppliedDashboardFilters(applied);
    setCards(updated);
    setCrossFilter(nextCross);
    return updated;
  }

  function applyFilters(event) {
    event.preventDefault();
    perform(refreshDashboard);
  }

  function clearDashboardFilters() {
    perform(async () => {
      const filters = { collectionId: activeCollection.id, start: null, end: null, category: null, parameterFilters: {}, crossFilter: null };
      const version = ++dashboardRequest.current;
      const updated = await request("dashboard/run", filters);
      if (version !== dashboardRequest.current) return;
      setStart("");
      setEnd("");
      setCategory("");
      setParameterFilters({});
      setCrossFilter(null);
      setAppliedDashboardFilters(filters);
      setCards(updated);
      setStatus("Dashboard filters cleared.");
    });
  }

  function addToDashboard(questionId) {
    perform(async () => {
      await request("dashboard/cards", { questionId });
      await loadWorkspace();
      navigate("Dashboard");
    });
  }

  const navItem = ([label, Icon]) => <Button key={label} variant="ghost" aria-current={label === page ? "page" : undefined}
    className="nav-item" leadingIcon={Icon} disabled={busy} onClick={() => { setNavSearch(""); navigate(label); }}>{label}</Button>;
  const savedQuestions = (<section className="panel">
            <h2 className="text-headline-medium">Saved questions</h2>
            {collectionQuestions.length ? collectionQuestions.map(question => <div className="question-row" key={question.id}>
              <div><div className="text-body-medium">{question.name}</div>
                <div className="text-caption-1-regular text-text-secondary">{question.isVisual ? "Visual query" : "SQL query"}</div></div>
              <div className="flex flex-wrap gap-2">
                {!question.isVisual && <Button size="small" variant="secondary" disabled={busy}
                  onClick={() => setModelDialog({ question })}>Create model</Button>}
                <ExportActions label={`Export saved question ${question.name}`} endpoint="questions/export"
                  payload={{ questionId: question.id }} disabled={busy} />
                <Button variant="secondary" size="small" disabled={busy || question.onDashboard} onClick={() => addToDashboard(question.id)}>
                  {question.onDashboard ? "On dashboard" : "Add to dashboard"}</Button>
              </div>
            </div>) : <p className="text-body-regular text-text-secondary">Saved charts will appear here.</p>}
          </section>);

  const chatPanel = author ? (
          <AiChat active={simple ? dockedChatVisible : page === "AI chat"} docked={simple} onHide={simple ? () => {
            setShowDockedChat(false);
            requestAnimationFrame(() => showChatButton.current?.focus());
          } : undefined} launch={chatLaunch} workspace={workspace} request={request} Chart={Chart} onChartSaved={() => perform(loadWorkspace)}
            onOpenSql={(card, source) => {
              setSourceId(String(source));
              setParameters([]);
              setQuestionName(card.name);
              changeSql(card.sql);
              navigate("SQL questions");
            }}
            onDashboard={({ collectionId: destination, tab }) => {
              if (String(destination) !== collectionId) changeCollection(String(destination));
              navigate("Dashboard");
              setDashboardStartTab(String(tab.id));
              perform(loadWorkspace);
            }} />
  ) : null;

  return <div className="workspace bg-background-full text-text-primary">
    <a className="skip-main" href="#workspace-main">Skip to main content</a>
    <aside className="sidebar" aria-label="DataMoon sidebar">
      <Tabs className="sidebar-area-tabs" selectedKey={area} keyboardActivation="manual" isDisabled={busy}
        onSelectionChange={key => {
          setNavSearch("");
          navigate(key === "admin" ? "People" : key === "chat" ? "AI chat" : "Dashboard");
        }}>
        <TabList aria-label="DataMoon areas" className="sidebar-area-strip">
          <Tab id="home" icon={House} aria-label="Home"><span className="sidebar-area-label">Home</span></Tab>
          {!simple && author && <Tab id="chat" icon={MessageCircle} aria-label="Chat"><span className="sidebar-area-label">Chat</span></Tab>}
          {!simple && admin && <Tab id="admin" icon={Building2} aria-label="Admin"><span className="sidebar-area-label">Admin</span></Tab>}
        </TabList>
        <TabPanel id={area} className="sidebar-area-panel">
          <div className="sidebar-search">
            <Input aria-label="Find a page" placeholder="Find a page" leadingIcon={Search} value={navSearch} onChange={setNavSearch} />
          </div>
          <nav aria-label="Workspace" className="sidebar-navigation">
            {!query && area === "admin" ? adminGroups.map(([name, items]) => <section key={name} aria-label={name} className="sidebar-group">
              <p className="sidebar-group-label text-caption-1-medium text-text-secondary">{name}</p>
              {items.map(navItem)}
            </section>) : navigation.map(navItem)}
            {query && !navigation.length && <p className="sidebar-group-label text-caption-1-regular text-text-secondary">No matching pages.</p>}
          </nav>
        </TabPanel>
      </Tabs>
      <div className="brand"><img src="/datamoon-logo.svg" width={40} height={40} className="brand-mark" alt="" />
        <strong className="text-headline-medium truncate">{workspaceName}</strong></div>
      <AccountMenu user={user} simple={simple} busy={modeBusy || busy} onSwitch={onSwitchMode}
        onSettings={onAccountSettings} onSignOut={() => perform(async () => { await request("logout", {}); onSignOut(); })} />
    </aside>
    <main id="workspace-main" tabIndex={-1} className={page === "Dashboard" ? `dashboard-main${dockedChatVisible ? " dashboard-with-chat" : ""}` : undefined}>
      <div className="content">
        <header className="workspace-heading" hidden={page === "AI chat"}>
          <div className="workspace-crumbs text-caption-1-medium text-text-secondary" aria-label="Current location">
            <img src="/datamoon-logo.svg" width={18} height={18} alt="" /><span className="brand-capsule">{workspaceName}</span><ChevronRight size={13} aria-hidden="true" />
            <span>{page === "Dashboard" && activeCollection ? activeCollection.name : page}</span>
          </div>
          <div className="row-between">
            <h1 className="text-title-1-medium">{page === "Dashboard" ? "Analytics dashboard" : page}</h1>
            {page === "Dashboard" && simple && (workspace.csvEnabled || (author && !showDockedChat)) &&
              <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                {workspace.csvEnabled && <Button className="workspace-action" size="small"
                  leadingIcon={Plus} disabled={busy} onClick={() => setShowSimpleUpload(true)}>Add dashboard</Button>}
                {author && !showDockedChat && <Button ref={showChatButton} iconOnly variant="secondary" size="small"
                  leadingIcon={RiSideBarLine} aria-label="Show chat" title="Show chat" aria-controls="dashboard-ai-panel"
                  aria-expanded={false} onClick={openDockedChat} />}
              </div>}
            {page === "Dashboard" && !simple && author && (workspace.sources.length > 0 || admin) && <Button className="workspace-action" size="small" leadingIcon={Plus} disabled={busy}
              onClick={startQuestion}>
              {workspace.sources.length ? "New question" : "Connect a database"}
            </Button>}
          </div>
        </header>
        {showQuestionPicker && <Modal isOpen onOpenChange={setShowQuestionPicker}>
          <ModalHeader title="Create a question" description="Choose how you want to query your data." />
          <ModalBody>
            <div className="flex flex-col gap-3">
              {visualSources.length > 0 && <Button variant="secondary" onClick={() => { setShowQuestionPicker(false); navigate("Visual builder", true); }}>
                Visual builder
              </Button>}
              <Button variant="secondary" onClick={() => { setShowQuestionPicker(false); navigate("SQL questions", true); }}>Write SQL</Button>
            </div>
          </ModalBody>
        </Modal>}
        {modelDialog && <ModelsDialog request={request} sourceId={sourceId} question={modelDialog.question}
          onClose={() => setModelDialog(null)}
          onInsert={reference => { insertSqlReference(reference, modelDialog.selection); setModelDialog(null); }}
          onCreated={model => { setModelDialog(null); setStatus(`Model saved: ${model.name}.`); }} />}
        {error && <p className="notice text-body-regular" role="alert">{error}</p>}
        {status && <p className="notice text-body-regular" role="status">{status}</p>}

        {modeError && <p role="alert" className="notice">{modeError}</p>}
        {simple && workspace.csvEnabled && <SimpleWorkspace key={simpleUploadVersion} privateFiles={!admin} googleReturn={admin && simpleUploadVersion === 0 && !googleReturn?.startsWith("refresh") ? googleReturn : null} open={showSimpleUpload} onClose={() => setShowSimpleUpload(false)}
          request={request} Chart={Chart}
          onDashboard={async id => {
            await loadWorkspace();
            changeCollection(String(id));
            setShowSimpleUpload(false);
            setSimpleUploadVersion(version => version + 1);
            navigate("Dashboard", true);
          }}
          onAsk={admin ? dataset => perform(async () => {
            if (dataset) {
              await loadWorkspace();
              setChatLaunch({ sourceId: String(dataset.sourceId), table: `${dataset.schema}.${dataset.table}` });
            }
            setShowSimpleUpload(false);
            if (page !== "Dashboard") navigate("Dashboard", true);
            openDockedChat();
          }) : undefined} />}
        {page === "AI governance" && admin && <AiGovernance request={request} collections={workspace.collections} />}
        {page === "Erroring questions" && admin && <ErroringQuestions request={request} />}
        {page === "Collection snapshots" && admin && <div className="flex flex-col gap-4">
          <CollectionSnapshot collections={workspace.collections} request={request} />
          <CollectionImport sources={workspace.sources} request={request} onImported={loadWorkspace} />
        </div>}
        {page === "Content diagnostics" && admin && <ContentDiagnostics request={request} onOpen={row => {
          changeCollection(String(row.collectionId));
          navigate(row.visual ? "Visual builder" : "SQL questions");
        }} />}
        {page === "Dependency diagnostics" && admin && <DependencyDiagnostics request={request} />}
        {page === "Jobs" && admin && <Jobs request={request} />}
        {page === "Alerts management" && admin && <Jobs request={request} alertsOnly />}
        {page === "Model persistence log" && admin && <Jobs request={request} modelsOnly />}
        {page === "Application logs" && admin && <ApplicationLogs request={request} />}
        {(page === "People" || page === "Groups") && admin && <PeopleAdmin key={page} page={page} request={request} />}
        {page === "Data Studio" && author && <DataStudio workspace={workspace} admin={admin} navigate={navigate} request={request} />}
        {page === "Metrics" && author && <Metrics sources={visualSources} request={request}
          onOpen={({ source, metric, sql: metricSql, parameters: metricParameters }) => {
            changeCollection(String(metric.collectionId));
            setSourceId(source);
            setParameters(metricParameters);
            changeSql(metricSql);
            setQuestionName(metric.name);
            navigate("SQL questions", true);
          }}
          onDashboard={async destination => {
            await loadWorkspace();
            changeCollection(String(destination));
            navigate("Dashboard", true);
            setStatus("Metric added to the dashboard.");
          }} />}
        {page === "Glossary" && <Glossary collections={workspace.collections} request={request} author={author} />}
        {page === "Dependency graph" && author && <DependencyGraph request={request} />}
        {page === "Dependency explorer" && author && <DependencyDiagnostics request={request} studio />}
        {page === "Schema viewer" && author && <SchemaViewer sources={workspace.sources} request={request} refreshWorkspace={loadWorkspace} />}
        {page === "Help" && admin && <WorkspaceHelp onNavigate={navigate} />}
        {page === "Permissions" && admin && <Permissions request={request} />}
        {page === "Sessions" && admin && <SessionManagement request={request} />}
        {page === "Authentication" && admin && <AuthenticationSettings request={request} enabled={oidcEnabled} />}
        {page === "Access" && admin && <AccessPanel request={request} perform={perform} busy={busy}
          refreshWorkspace={loadWorkspace} setStatus={setStatus} setError={setError} />}
        {["Dashboard", "Visual builder", "SQL questions"].includes(page) && collectionOptions.length > 0 &&
          <div className={page === "Dashboard" ? "row-between dashboard-toolbar" : "row-between"}>
            <Choice label="Collection" value={activeCollection ? collectionId : ""} options={collectionOptions}
              onChange={changeCollection} disabled={busy} />
            {page === "Dashboard" && activeCollection && !activeCollection.privateUpload && <Button variant="secondary" leadingIcon={Link2} disabled={busy}
              onClick={() => perform(async () => {
                await navigator.clipboard.writeText(dashboardLink(activeCollection.id));
                setStatus("Dashboard link copied.");
              })}>Copy dashboard link</Button>}
          </div>}
        {["Dashboard", "Visual builder", "SQL questions"].includes(page) && !activeCollection &&
          <p className="notice text-body-regular">You do not have access to {collectionId ? "this collection" : "any collections"}.</p>}

        {page === "Data transforms" && admin && <Transforms sources={workspace.sources} request={request}
          onOpenOutput={job => perform(async () => {
            await loadWorkspace();
            setSourceId(String(job.outputSourceId));
            setParameters([]);
            setQuestionName(job.name);
            changeSql(`SELECT * FROM uploads."${job.outputTable}";`);
            navigate("SQL questions");
          })} />}
        {page === "Data sources" && admin && <Connections workspace={workspace} request={request}
          onConnected={connectionCreated} onChanged={connectionsChanged} onMetadata={updateMetadata} onImported={csvImported} perform={perform} busy={busy} setStatus={setStatus} />}

        {!simple && author && <div hidden={page !== "AI chat"}>{chatPanel}</div>}

        {page === "SQL questions" && author && <div className="panels">
          <section className="panel">
            <div className="row-between">
              <h2 className="text-headline-medium">SQL editor</h2>
              <div className="flex gap-2">
                <Button size="small" variant="secondary" disabled={busy} onClick={openSnippets}>SQL snippets</Button>
                <Button size="small" variant="secondary" disabled={busy || !sourceId} onClick={() => {
                  const { selectionStart: start, selectionEnd: end } = sqlEditor.current;
                  setModelDialog({ selection: { start, end } });
                }}>Models</Button>
              </div>
            </div>
            <label className="flex flex-col gap-2 text-body-medium">Source<select className="field" value={sourceId}
              onChange={event => {
                const value = event.target.value;
                chooseSqlSource(value, workspace.sources.find(source => String(source.id) === value)?.engine);
              }}>
              <option value="">Select a source</option>
              {workspace.sources.map(source => <option value={source.id} key={source.id}>{source.name} · {engineLabel(source.engine)}</option>)}
            </select></label>
            {!!tables.length && <div className="flex flex-wrap gap-2" aria-label="Available tables">
              {tables.map(table => <code className="table-chip text-caption-1-regular" key={JSON.stringify(table)}>{table.schema}.{table.name}</code>)}</div>}
            <Textarea ref={sqlEditor} label="SQL query" rows={9} className="sql-field" value={sql} onChange={changeSql}
              hint={mysqlSource ? "Use MySQL-compatible syntax and named parameters such as {{category}}."
                : "Use named parameters such as {{category}}, or use $1, $2, and $3 for the legacy dashboard bindings."} />
            {snippetSelection && <SqlSnippets request={request} dialect={mysqlSource ? "mysql" : "postgres"} selectedSql={sql.slice(snippetSelection.start, snippetSelection.end)}
              onInsert={reference => insertSqlReference(reference, snippetSelection)} onClose={() => setSnippetSelection(null)} />}
            <details className="builder-advanced">
              <summary className="text-body-medium">SQL parameters{parameters.length ? ` · ${parameters.length} configured` : ""}</summary>
              <SqlParameters value={parameters} busy={busy} onInsert={insertSqlReference}
                onChange={value => { setParameters(value); setPreview(null); }} />
            </details>
            <Button className="self-start" leadingIcon={Play} onClick={runQuery} disabled={busy || !sourceId || !sql.trim()}>{busy ? "Working…" : "Run query"}</Button>
            {preview && <section className="flex flex-col gap-4" aria-label="Query preview">
              <ChartPicker value={chartType} onChange={setChartType} disabled={busy} />
              <ChartSettings type={chartType} columns={preview.columns} x={x} y={y} setX={setX} setY={setY}
                settings={settings} setSettings={setSettings} disabled={busy} />
              <Chart result={preview} x={x} y={y} name="Chart preview" type={chartType} options={chartOptions} />
              <p className="text-caption-1-regular text-text-secondary">{preview.rows.length} rows{preview.truncated ? " shown (result truncated)" : ""}</p>
              <ExportActions label="Export query result" endpoint="preview/export"
                payload={{ ...preview.exportQuery, name: questionName }} disabled={busy} />
              <Input label="Question name" value={questionName} onChange={setQuestionName} />
              <div className="flex flex-wrap gap-2">
                {[true, false].map(add => <Button key={String(add)} variant={add ? "primary" : "secondary"}
                  onClick={() => saveQuestion(add)} disabled={busy || !activeCollection || Boolean(chartConfigIssue(chartType, preview.columns, x, y, chartOptions)) || !questionName.trim()}>
                  {add ? "Save and add to dashboard" : "Save as chart"}
                </Button>)}
              </div>
            </section>}
          </section>
          {savedQuestions}
        </div>}

        {page === "Visual builder" && author && <div className="panels">
          <div><Button variant="secondary" size="small" onClick={() => navigate("Metrics", true)}>Use a saved metric</Button></div>
          {!visualSources.length && <p className="notice text-body-regular">Visual builder uses PostgreSQL. Open SQL questions to query MySQL or MariaDB.</p>}
          <VisualQuery sources={visualSources} sourceId={mysqlSource ? "" : sourceId} setSourceId={value => { setSourceId(value); setPreview(null); }}
            tables={mysqlSource ? [] : tables} catalogVersion={catalogVersion} collectionId={activeCollection?.id} request={request} perform={perform} busy={busy} Chart={Chart}
            onSaved={finishSave} />
          {savedQuestions}
        </div>}

        {page === "Dashboard" && activeCollection && <div className="flex flex-col gap-5">
          {simple && admin && workspace.csvEnabled && <FileReplacement key={activeCollection.id} collectionId={activeCollection.id}
            request={request} busy={busy} setStatus={setStatus} onRefresh={() => refreshDashboard(crossFilter, true)} />}
          {simple && admin && workspace.csvEnabled && <SheetRefresh key={activeCollection.id} collectionId={activeCollection.id}
            request={request} googleReturn={googleReturn} busy={busy} perform={perform} setStatus={setStatus}
            onRefresh={() => refreshDashboard(crossFilter, true)} />}
          {!simple && workspace.emailSchedulesEnabled && <Button variant="secondary" size="small" className="self-start"
            onClick={() => setShowEmailSchedules(true)}>Email and alerts</Button>}
          {showEmailSchedules && <EmailSchedules collectionId={activeCollection.id} questions={collectionQuestions}
            request={request} onClose={() => setShowEmailSchedules(false)} />}
          <Dashboard key={activeCollection.id} initialTab={dashboardStartTab} author={author && !simple && !activeCollection.privateUpload} collectionId={activeCollection.id} sources={workspace.sources}
              cards={cards} setCards={setCards} request={request} perform={perform} busy={busy} setStatus={setStatus}
              start={start} setStart={setStart} end={end} setEnd={setEnd} category={category} setCategory={setCategory}
              parameterFilters={parameterFilters} setParameterFilters={setParameterFilters}
              exportFilters={appliedDashboardFilters}
              crossFilter={crossFilter} onCrossFilter={value => perform(() => refreshDashboard(value))}
              applyFilters={applyFilters} onClearFilters={clearDashboardFilters} refresh={refreshDashboard} onRefreshData={workspace.queryCacheSeconds > 0
                ? () => perform(() => refreshDashboard(crossFilter, true)) : undefined} Chart={Chart}
              emptyState={!collectionQuestions.some(question => question.onDashboard) && <section className="panel empty">
            <div className="empty-icon bg-accent-100 text-accent-800"><ChartNoAxesColumn size={28} /></div>
            <h2 className="text-title-3-semibold">{author ? "Build your first dashboard" : "No dashboard charts available"}</h2>
            {author && <p className="text-body-regular text-text-secondary">Save a question as a chart, and add it to this dashboard.</p>}
            {!simple && author && (workspace.sources.length > 0 || admin) && <Button trailingIcon={ArrowUpRight} onClick={startQuestion}>
              {workspace.sources.length ? "Create a question" : "Connect a database"}</Button>}
          </section>} />
        </div>}
      </div>
      {simple && author && <aside id="dashboard-ai-panel" className="dashboard-chat-panel" aria-label="Dashboard AI chat" hidden={!dockedChatVisible}>
        {chatPanel}
      </aside>}
    </main>
  </div>;
}

createRoot(document.getElementById("root")).render(<DirectionProvider locale="en-US"><SessionGate /></DirectionProvider>);
