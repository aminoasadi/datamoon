import { DashboardActions, WorkspaceToolbar } from "./workspace-toolbar";
import { cx } from "@/utils/cx";
import { RiCalendarScheduleLine, RiLink, RiShieldKeyholeLine } from "@remixicon/react";
import { BackgroundQueries } from "./background-queries";
import { DashboardSharing, SharedDashboard } from "./dashboard-sharing";
import { WorkspaceTimeZone } from "./workspace-time";
import { useWorkspaceLanguage, WorkspaceLanguageProvider } from "./workspace-language";
import {
  RiDatabase2Line, RiDashboardLine, RiEqualizerLine, RiTerminalBoxLine, RiShieldLine, RiListCheck2, RiShieldCheckLine, RiGitBranchLine, RiUserLine, RiGroupLine, RiKey2Line, RiTableLine, RiFileCopy2Line, RiErrorWarningLine, RiStackLine, RiShieldUserLine, RiHistoryLine, RiQuestionLine,
  RiAddLine, RiChatSmile3Fill, RiHome7Fill, RiBuilding2Line, RiSideBarLine, RiSparklingLine,
} from "@remixicon/react";
import { AccountMenu, AccountSettings } from "./account-settings";
import { WorkspaceHelp } from "./workspace-help";
import { FileReplacement } from "./file-replacement";
import { SheetRefresh } from "./sheet-refresh";
import { SimpleWorkspace, WorkspaceIntro } from "./simple-workspace";
import { SimpleDatabaseChart } from "./simple-database-chart";
import { CollectionImport } from "./collection-import";
import { CollectionSnapshot } from "./collection-snapshot";
import { DependencyGraph } from "./dependency-graph";
import { Metrics } from "./metrics";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChartNoAxesColumn, ArrowUpRight, Play, Sparkles } from "lucide-react";
import { Bar, BarChart, Line, LineChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { Button } from "@/components/base/buttons/button";
import { Breadcrumb, BreadcrumbItem } from "@/components/base/breadcrumb/breadcrumb";
import { Input } from "@/components/base/input/input";
import { DashboardSidebar } from "@/components/application/dashboard/dashboard-sidebar";
import { Textarea } from "@/components/base/textarea/textarea";
import { EmailSchedules } from "./email-schedules";
import { ExportActions } from "./export-actions";
import { ChartTable } from "./chart-table";
import { SqlParameters } from "./sql-parameters";
import { SqlSnippets } from "./sql-snippets";
import { VisualQuery } from "./visual-query";
import { Select, SelectItem } from "@/components/base/select/select";
import { ChartCardPicker, ChartPicker, ChartSettings } from "./chart-picker";
import { chartConfigIssue, savedChartOptions, secondaryLabels } from "./chart-data.mjs";
import { engineLabel, isPostgres, sqlDialect } from "./source-engines.mjs";
import { Transforms } from "./transforms";
import { Connections, DatabaseOnboarding } from "./connections";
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

const portableSample = "SELECT 1 AS value;";

const adminGroups = [
  ["Data", [["Data sources", RiDatabase2Line], ["Data transforms", RiStackLine]]],
  ["People and access", [["People", RiUserLine], ["Groups", RiGroupLine], ["Permissions", RiKey2Line],
    ["Access", RiShieldLine], ["Sessions", RiHistoryLine], ["Authentication", RiShieldUserLine]]],
  ["Content health", [["Collection snapshots", RiFileCopy2Line], ["Dependency diagnostics", RiGitBranchLine], ["Content diagnostics", RiFileCopy2Line], ["Erroring questions", RiErrorWarningLine]]],
  ["Operations", [["Jobs", RiListCheck2], ["Alerts management", RiListCheck2], ["Application logs", RiListCheck2], ["Model persistence log", RiListCheck2], ["Help", RiQuestionLine]]],
  ["AI", [["AI governance", RiShieldCheckLine]]],
];

const sections = [
  ["Dashboard", RiDashboardLine],
  ["Visual builder", RiEqualizerLine],
  ["SQL questions", RiTerminalBoxLine],
  ["Schema viewer", RiTableLine],
  ["Data Studio", RiStackLine], ["Metrics", RiDashboardLine], ["Glossary", RiFileCopy2Line], ["Dependency explorer", RiGitBranchLine], ["Dependency graph", RiGitBranchLine],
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
  return <div className="chart" dir="ltr" role="group" aria-label={name}>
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
  const { t, errorText } = useWorkspaceLanguage();
  const [invitation, setInvitation] = useState(() => new URLSearchParams(location.hash.slice(1)).get("invite"));
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request("session").then(setSession).catch(error => setError(error.message));
    const endSession = () => setSession(current => ({ ...current, user: null, needsSetup: false }));
    window.addEventListener("datamoon:session-ended", endSession);
    return () => window.removeEventListener("datamoon:session-ended", endSession);
  }, []);
  if (!session) return <main className="sign-in"><p role={error ? "alert" : "status"}>{error ? errorText(error) : t("Loading DataMoon…")}</p></main>;
  if (invitation !== null) {
    const exitInvitation = () => {
      history.replaceState(null, "", location.pathname + location.search);
      setInvitation(null);
    };
    return <AcceptInvitation token={invitation} request={request} signedIn={Boolean(session.user)}
      onExit={exitInvitation} onAccepted={user => { exitInvitation(); setSession(current => ({ ...current, user, needsSetup: false })); }} />;
  }
  if (!session.user) return <SignIn request={request} needsSetup={session.needsSetup} setupTokenRequired={session.setupTokenRequired} oidcEnabled={session.oidcEnabled}
    onSignedIn={user => setSession(current => ({ ...current, user, needsSetup: false }))} />;
  return <WorkspaceMode key={session.user.id} user={session.user} oidcEnabled={session.oidcEnabled}
    onProfileChange={name => setSession(current => ({ ...current, user: { ...current.user, name } }))}
    onSignOut={() => setSession(current => ({ ...current, user: null, needsSetup: false }))} />;
}

function WorkspaceMode(props) {
  const { t, errorText } = useWorkspaceLanguage();
  const [mode, setMode] = useState(undefined);
  const [onboardingMode, setOnboardingMode] = useState(null);
  const [onboardingSource, setOnboardingSource] = useState(null);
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

  async function choose(next, source = null) {
    setBusy(true);
    setError("");
    try {
      const { mode: savedMode } = await request("ui-mode", { mode: next });
      setOnboardingSource(source);
      setMode(savedMode);
    }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (mode === undefined) return <main className="sign-in"><p role={error ? "alert" : "status"}>{error ? errorText(error) : t("Loading your workspace…")}</p></main>;
  if (mode === null && onboardingMode) return <DatabaseOnboarding mode={onboardingMode} request={request}
    busy={busy} error={error} onContinue={source => choose(onboardingMode, source)}
    onBack={() => { setError(""); setOnboardingMode(null); }} />;
  if (mode === null) return <WorkspaceIntro onChoose={next => {
    if (props.user.role === "admin") setOnboardingMode(next);
    else void choose(next);
  }} busy={busy} error={error} />;
  const timeZone = preferences.timeZone === "workspace" ? preferences.workspaceTimeZone : preferences.timeZone;
  return <WorkspaceTimeZone.Provider value={timeZone}>
    <App key={mode} {...props} mode={mode} initialSource={onboardingSource}
      onSwitchMode={() => choose(mode === "simple" ? "advanced" : "simple")}
      modeBusy={busy} modeError={error} workspaceName={preferences.workspaceName} onAccountSettings={setSettingsSection} />
    {settingsSection && <AccountSettings key={settingsSection} section={settingsSection} user={props.user}
      preferences={preferences} request={request} onClose={() => setSettingsSection(null)}
      onSaved={({ name, ...saved }) => {
        if (name) props.onProfileChange(name);
        setPreferences(current => ({ ...current, ...saved }));
      }} />}
  </WorkspaceTimeZone.Provider>;
}

function dashboardLink(collectionId, dashboardId, viewId) {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("collection", collectionId);
  if (dashboardId) url.searchParams.set("dashboard", dashboardId);
  if (viewId) url.searchParams.set("view", viewId);
  return url.href;
}

function App({ user, onSignOut, oidcEnabled, mode, initialSource, onSwitchMode, modeBusy, modeError, workspaceName, onAccountSettings }) {
  const { t, errorText } = useWorkspaceLanguage();
  const simple = mode === "simple";
  const [page, setPage] = useState("Dashboard");
  const [googleReturn] = useState(() => simple ? new URLSearchParams(location.search).get("googleSheets") : null);
  const [showSimpleUpload, setShowSimpleUpload] = useState(googleReturn === "connected" || googleReturn === "failed");
  const [showSimpleChart, setShowSimpleChart] = useState(() => simple && Boolean(initialSource));
  const [dashboardVersion, setDashboardVersion] = useState(0);
  useEffect(() => {
    if (!googleReturn) return;
    const url = new URL(location.href);
    url.searchParams.delete("googleSheets");
    history.replaceState(null, "", url);
  }, [googleReturn]);
  const [simpleUploadVersion, setSimpleUploadVersion] = useState(0);
  const [questionPicker, setQuestionPicker] = useState(null);
  const [pickedChart, setPickedChart] = useState(null);
  const [initialVisualChart, setInitialVisualChart] = useState(undefined);
  const [workspace, setWorkspace] = useState({ sources: [], collections: [], questions: [] });
  const [collectionId, setCollectionId] = useState(() => new URLSearchParams(location.search).get("collection") ?? "");
  const [dashboardId, setDashboardId] = useState(() => Number(new URLSearchParams(location.search).get("dashboard")) || null);
  const [selectedView, setSelectedView] = useState(null);
  const initialView = useRef(new URLSearchParams(location.search).get("view"));
  const [savedViews, setSavedViews] = useState([]);
  const [dashboardDialog, setDashboardDialog] = useState(null);
  const [dashboardName, setDashboardName] = useState("");
  const [relativeRange, setRelativeRange] = useState("custom");
  const admin = user.role === "admin";
  const author = user.role !== "viewer";
  const activeCollection = workspace.collections.find(collection => String(collection.id) === collectionId);
  const collectionDashboards = (workspace.dashboards ?? []).filter(dashboard => dashboard.collectionId === activeCollection?.id);
  const dashboardMissing = dashboardId != null && !collectionDashboards.some(dashboard => dashboard.id === dashboardId);
  const canAddChart = Boolean(activeCollection && !dashboardMissing && !activeCollection.privateUpload && workspace.sources.length);
  const collectionQuestions = workspace.questions.filter(question => question.collectionId === activeCollection?.id);
  const [sourceId, setSourceId] = useState(() => initialSource ? String(initialSource.id) : "");
  const [tables, setTables] = useState([]);
  const selectedSource = workspace.sources.find(source => String(source.id) === sourceId);
  const catalogVersion = selectedSource?.catalogVersion;
  const nonPostgresSource = Boolean(selectedSource && !isPostgres(selectedSource.engine));
  const postgresSources = workspace.sources.filter(source => isPostgres(source.engine));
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
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [appliedDashboardFilters, setAppliedDashboardFilters] = useState(null);
  const [showEmailSchedules, setShowEmailSchedules] = useState(false);
  const [showDashboardSharing, setShowDashboardSharing] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [category, setCategory] = useState("");
  const [crossFilter, setCrossFilter] = useState(null);
  const [parameterFilters, setParameterFilters] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(() => initialSource ? t("Connected to {name}.", { name: initialSource.name }) : "");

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
    if (page !== "Dashboard" || !activeCollection || dashboardMissing) return;
    let active = true;
    const version = ++dashboardRequest.current;
    const destination = { collectionId: activeCollection.id, dashboardId };
    const defaultFilters = { ...destination, start: null, end: null };
    const viewId = initialView.current;
    setDashboardLoading(true);
    setCards([]);
    setAppliedDashboardFilters(null);
    setSavedViews([]);
    if (!activeCollection.privateUpload) {
      request("dashboard/views/list", destination)
        .then(views => { if (active) setSavedViews(views); })
        .catch(error => { if (active) setError(error.message); });
    }
    async function openDashboard() {
      let view = null;
      if (viewId) {
        try {
          view = await request("dashboard/views/open", { ...destination, viewId });
        } catch (error) {
          if (active && version === dashboardRequest.current) {
            setError(error.message);
            unsetDashboardView();
          }
        }
      }
      const filters = { ...defaultFilters, ...view?.filters };
      const result = await request("dashboard/run", filters);
      if (!active || version !== dashboardRequest.current) return;
      setCards(result);
      setAppliedDashboardFilters(filters);
      useFilterValues(filters, result);
      setSelectedView(view);
    }
    openDashboard()
      .catch(error => { if (active && version === dashboardRequest.current) setError(error.message); })
      .finally(() => { if (active && version === dashboardRequest.current) setDashboardLoading(false); });
    return () => { active = false; };
  }, [page, activeCollection?.id, dashboardId, dashboardMissing]);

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
    setSql(current => current === sampleSql || current === portableSample ? (nonPostgresSource ? portableSample : sampleSql) : current);
  }, [selectedSource?.id, nonPostgresSource]);

  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    setTables([]);
    request(`sources/${sourceId}/tables`).then(result => { if (active) setTables(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [sourceId, catalogVersion]);

  function navigate(next, focusContent = false) {
    setInitialVisualChart(undefined);
    setError("");
    setStatus("");
    if (next === "Dashboard") {
      if (page !== "Dashboard") setDashboardLoading(true);
      setDashboardStartTab("overview");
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
    const example = isPostgres(engine) ? sampleSql : portableSample;
    if (sql === sampleSql || sql === portableSample) setSql(example);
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
    if (added && page === "Dashboard") await refreshDashboard(crossFilter, true);
    if (added) navigate("Dashboard", true);
    setStatus(added ? "Chart saved and added to the dashboard." : "Question saved. You can find it under Saved questions.");
  }

  function startQuestion() {
    if (workspace.sources.length) setQuestionPicker("question");
    else if (admin) navigate("Data sources");
  }

  function startChart() {
    setPickedChart(null);
    setQuestionPicker("chart");
  }

  function openQuestionEditor(next) {
    setQuestionPicker(null);
    navigate(next, true);
    if (questionPicker === "chart") {
      if (next === "Visual builder") setInitialVisualChart(pickedChart);
      else setChartType(pickedChart);
    }
  }

  function saveQuestion(addToDashboard) {
    perform(async () => {
      await request("questions", { sourceId: Number(sourceId), name: questionName.trim(), collectionId: activeCollection.id, dashboardId, sql, parameters, x: x || preview.columns[0], y: y || preview.columns[0], chartType, chartOptions, addToDashboard });
      await finishSave(addToDashboard);
    });
  }

  function useFilterValues(filters, cards) {
    setStart(filters.start ?? "");
    setEnd(filters.end ?? "");
    setRelativeRange(filters.relativeRange ?? "custom");
    setCategory(filters.category ?? "");
    setParameterFilters(filters.parameterFilters ?? {});
    const cross = filters.crossFilter;
    const key = cards.find(card => card.id === cross?.questionId)?.crossFilterKey;
    const label = key?.includes(":") ? key.split(":")[1] : { category: "Category", start: "Start date", end: "End date" }[key];
    setCrossFilter(cross ? { ...cross, filterLabel: label ?? key } : null);
  }

  function unsetDashboardView() {
    if (!initialView.current) return;
    initialView.current = null;
    setSelectedView(null);
    history.replaceState(null, "", dashboardLink(activeCollection.id, dashboardId));
  }

  function changeDashboard(nextDashboard, nextCollection = collectionId) {
    if (nextDashboard === dashboardId && nextCollection === collectionId) return;
    dashboardRequest.current += 1;
    setDashboardLoading(true);
    setDashboardStartTab("overview");
    setCards([]);
    useFilterValues({}, []);
    setSelectedView(null);
    setSavedViews([]);
    initialView.current = null;
    setShowEmailSchedules(false);
    setShowDashboardSharing(false);
    setError("");
    setStatus("");
    setCollectionId(nextCollection);
    setDashboardId(nextDashboard);
    history.replaceState(null, "", dashboardLink(nextCollection, nextDashboard));
  }

  function changeCollection(value) {
    changeDashboard(null, value);
  }

  async function refreshDashboard(nextCross = crossFilter, fresh = false) {
    const filters = {
      collectionId: activeCollection.id, dashboardId, relativeRange,
      start: relativeRange === "custom" ? start || null : null,
      end: relativeRange === "custom" ? end || null : null,
      category: category || null, parameterFilters,
      crossFilter: nextCross ? { questionId: nextCross.questionId, value: nextCross.value } : null,
    };
    const applied = fresh && appliedDashboardFilters ? appliedDashboardFilters : filters;
    const version = ++dashboardRequest.current;
    const updated = await request("dashboard/run", { ...applied, fresh });
    if (version !== dashboardRequest.current) return updated;
    if (!fresh) unsetDashboardView();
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
      const filters = { collectionId: activeCollection.id, dashboardId, start: null, end: null };
      const version = ++dashboardRequest.current;
      const updated = await request("dashboard/run", filters);
      if (version !== dashboardRequest.current) return;
      useFilterValues(filters, updated);
      unsetDashboardView();
      setAppliedDashboardFilters(filters);
      setCards(updated);
      setStatus("Dashboard filters cleared.");
    });
  }

  function openDashboardView(viewId) {
    perform(async () => {
      const destination = { collectionId: activeCollection.id, dashboardId };
      const version = ++dashboardRequest.current;
      const view = await request("dashboard/views/open", { ...destination, viewId });
      const filters = { ...destination, ...view.filters };
      const result = await request("dashboard/run", filters);
      if (version !== dashboardRequest.current) return;
      useFilterValues(filters, result);
      setAppliedDashboardFilters(filters);
      setCards(result);
      setSelectedView(view);
      initialView.current = view.id;
      history.replaceState(null, "", dashboardLink(activeCollection.id, dashboardId, view.id));
    });
  }

  function promptDashboardName(kind) {
    setError("");
    setDashboardName("");
    setDashboardDialog(kind);
  }

  function saveDashboardName(event) {
    event.preventDefault();
    if (!dashboardName.trim() || busy) return;
    perform(async () => {
      if (dashboardDialog === "dashboard") {
        const dashboard = await request("dashboard/create", { collectionId: activeCollection.id, name: dashboardName.trim() });
        setWorkspace(current => ({ ...current, dashboards: [...(current.dashboards ?? []), dashboard] }));
        changeDashboard(dashboard.id);
      } else {
        const view = await request("dashboard/views/save", { ...appliedDashboardFilters, name: dashboardName.trim() });
        setSavedViews(views => [view, ...views]);
        setSelectedView(view);
        initialView.current = view.id;
        history.replaceState(null, "", dashboardLink(activeCollection.id, dashboardId, view.id));
        setStatus("Dashboard view saved.");
      }
      setDashboardDialog(null);
    });
  }

  function addToDashboard(questionId) {
    perform(async () => {
      await request("dashboard/cards", { questionId, dashboardId });
      await finishSave(true);
    });
  }

  const savedQuestions = (<section className="panel">
            <h2 className="text-headline-medium">{t("Saved questions")}</h2>
            {collectionQuestions.length ? collectionQuestions.map(question => <div className="question-row" key={question.id}>
              <div className="min-w-0 break-words"><div className="text-body-medium"><bdi>{question.name}</bdi></div>
                <div className="text-caption-1-regular text-text-secondary">{t(question.isVisual ? "Visual query" : "SQL query")}</div></div>
              <div className="flex flex-wrap gap-2">
                {!question.isVisual && <Button size="small" variant="secondary" disabled={busy}
                  onClick={() => setModelDialog({ question })}>{t("Create model")}</Button>}
                <ExportActions label={`Export saved question ${question.name}`} endpoint="questions/export"
                  payload={{ questionId: question.id }} disabled={busy} />
                <Button variant="secondary" size="small" disabled={busy || question.onDashboard} onClick={() => addToDashboard(question.id)}>
                  {t(question.onDashboard ? ((question.dashboardId ?? null) === dashboardId ? "On dashboard" : "On another dashboard") : "Add to dashboard")}</Button>
              </div>
            </div>) : <p className="text-body-regular text-text-secondary">{t("Saved charts will appear here.")}</p>}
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
              const currentDefault = String(destination) === collectionId && dashboardId === null;
              changeCollection(String(destination));
              navigate("Dashboard");
              setDashboardStartTab(String(tab.id));
              setDashboardVersion(value => value + 1);
              perform(async () => {
                await loadWorkspace();
                if (currentDefault && page === "Dashboard") await refreshDashboard(crossFilter, true);
              });
            }} />
  ) : null;

  const navRows = entries => entries.map(([label, icon]) => ({
    key: label,
    label: t(label),
    icon,
    onSelect: () => { if (!busy) navigate(label, true); },
  }));
  const homeRows = navRows(simple ? sections.slice(0, 1) :
    sections.filter(([label]) => label === "Dashboard" || label === "Glossary" || author));
  const sidebarTabs = [
    { key: "home", label: t("Home"), icon: RiHome7Fill, items: homeRows },
    ...(author ? [{ key: "chat", label: t("Chat"), icon: RiChatSmile3Fill, items: navRows([["AI chat", RiSparklingLine]]) }] : []),
    ...(admin ? [{ key: "admin", label: t("Admin"), icon: RiBuilding2Line, items: [],
      sections: adminGroups.map(([title, entries]) => ({ key: title, title: t(title), items: navRows(entries) })) }] : []),
  ];

  return <div className="workspace bg-background-full text-text-primary">
    <a className="skip-main" href="#workspace-main">{t("Skip to main content")}</a>
    <DashboardSidebar className="workspace-sidebar" selected={page}
      items={simple ? homeRows : undefined} tabs={simple ? undefined : sidebarTabs}
      renderHeader={collapsed => <div className="flex min-w-0 items-center gap-2 px-1">
        <img src="/datamoon-logo.svg" width={24} height={24} className="shrink-0" alt={collapsed ? workspaceName : ""} />
        {!collapsed && <strong dir="auto" className="truncate text-body-medium">{workspaceName}</strong>}
      </div>}
      renderFooter={collapsed => <AccountMenu user={user} simple={simple} collapsed={collapsed}
        busy={modeBusy || busy} onSwitch={onSwitchMode} onSettings={onAccountSettings}
        onSignOut={() => perform(async () => { await request("logout", {}); onSignOut(); })} />} />
    <main id="workspace-main" tabIndex={-1} className={cx("workspace-main", page === "Dashboard" && "dashboard-main", dockedChatVisible && "dashboard-with-chat")}>
      <div className="content">
        <header className="workspace-heading" hidden={page === "AI chat"}>
          <Breadcrumb aria-label={t("Current location")}>
            <BreadcrumbItem onClick={page !== "Dashboard" && !busy ? () => navigate("Dashboard", true) : undefined}>
              <img src="/datamoon-logo.svg" width={16} height={16} className="shrink-0" alt="" />
              {workspaceName}
            </BreadcrumbItem>
            <BreadcrumbItem current>{page === "Dashboard" && activeCollection ? <bdi>{activeCollection.name}</bdi> : t(page)}</BreadcrumbItem>
          </Breadcrumb>
          <div className="workspace-title-row">
            <h1 className="text-title-1-medium">
              {page === "Dashboard" && dashboardId && !dashboardMissing
                ? <bdi>{collectionDashboards.find(dashboard => dashboard.id === dashboardId)?.name}</bdi>
                : t(page === "Dashboard" ? "Analytics dashboard" : page)}
            </h1>
            {page === "Dashboard" && simple && (workspace.csvEnabled || (author && (canAddChart || !showDockedChat))) &&
              <div className="workspace-heading-actions">
                {author && canAddChart && <Button variant="primary" size="small" leadingIcon={RiAddLine}
                  disabled={busy || dashboardLoading} onClick={() => setShowSimpleChart(true)}>{t("Add chart")}</Button>}
                {workspace.csvEnabled && <Button variant={author && canAddChart ? "secondary" : "primary"} size="small"
                  leadingIcon={RiAddLine} disabled={busy} onClick={() => setShowSimpleUpload(true)}>{t("Add dashboard")}</Button>}
                {author && !showDockedChat && <Button ref={showChatButton} iconOnly variant="secondary" size="small"
                  leadingIcon={RiSideBarLine} aria-label={t("Show chat")} title={t("Show chat")} aria-controls="dashboard-ai-panel"
                  aria-expanded={false} onClick={openDockedChat} />}
              </div>}
            {page === "Dashboard" && !simple && author && (workspace.sources.length > 0 || admin) &&
              <div className="workspace-heading-actions">
                <Button variant={canAddChart ? "secondary" : "primary"} size="small" leadingIcon={RiAddLine}
                  disabled={busy} onClick={startQuestion}>
                  {t(workspace.sources.length ? "New question" : "Connect a database")}
                </Button>
                {canAddChart &&
                  <Button variant="primary" size="small" leadingIcon={RiAddLine} disabled={busy} onClick={startChart}>{t("Add chart")}</Button>}
              </div>}
          </div>
        </header>
        {questionPicker && <Modal isOpen size={questionPicker === "chart" ? "xl" : "md"}
          onOpenChange={open => { if (!open) setQuestionPicker(null); }}>
          <ModalHeader title={t(questionPicker === "chart" ? "Add chart" : "Create a question")}
            description={t(questionPicker === "chart"
              ? "Choose a chart type and how to build its query. Save and add it to place it on the dashboard overview."
              : "Choose how you want to query your data.")} />
          <ModalBody>
            <div className="flex flex-col gap-3">
              {questionPicker === "chart" &&
                <ChartCardPicker value={pickedChart} onChange={setPickedChart} disabled={busy} />}
              {workspace.sources.length > 0 && <Button variant="secondary"
                disabled={questionPicker === "chart" && (!pickedChart || Boolean(secondaryLabels[pickedChart]))}
                onClick={() => openQuestionEditor("Visual builder")}>
                {t("Visual builder")}
              </Button>}
              {questionPicker === "chart" && pickedChart && secondaryLabels[pickedChart] &&
                <p className="text-caption-1-regular text-text-secondary">{t("Use SQL to return the three fields this chart needs.")}</p>}
              <Button variant="secondary" disabled={questionPicker === "chart" && !pickedChart}
                onClick={() => openQuestionEditor("SQL questions")}>{t("Write SQL")}</Button>
            </div>
          </ModalBody>
        </Modal>}
        {modelDialog && <ModelsDialog request={request} sourceId={sourceId} question={modelDialog.question}
          onClose={() => setModelDialog(null)}
          onInsert={reference => { insertSqlReference(reference, modelDialog.selection); setModelDialog(null); }}
          onCreated={model => { setModelDialog(null); setStatus(`Model saved: ${model.name}.`); }} />}
        {error && <p className="notice text-body-regular" role="alert">{errorText(error)}</p>}
        {status && <p className="notice text-body-regular" role="status">{t(status)}</p>}

        {modeError && <p role="alert" className="notice">{errorText(modeError)}</p>}
        {simple && author && canAddChart && showSimpleChart && <SimpleDatabaseChart key={`${activeCollection.id}:${dashboardId}`}
          sources={workspace.sources} initialSourceId={sourceId} collection={activeCollection} dashboardId={dashboardId} request={request} Chart={Chart}
          onClose={() => setShowSimpleChart(false)} onSaved={() => {
            setShowSimpleChart(false);
            setDashboardStartTab("overview");
            setDashboardVersion(value => value + 1);
            perform(async () => {
              await Promise.all([loadWorkspace(), refreshDashboard(crossFilter, true)]);
              setStatus("Chart saved and added to the dashboard.");
            });
          }} />}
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
        {page === "Metrics" && author && <Metrics sources={postgresSources} request={request} admin={admin}
          collectionId={activeCollection?.id} dashboardId={dashboardMissing ? null : dashboardId}
          onOpen={({ source, metric, sql: metricSql, parameters: metricParameters }) => {
            if (String(metric.collectionId) !== collectionId) changeCollection(String(metric.collectionId));
            setSourceId(source);
            setParameters(metricParameters);
            changeSql(metricSql);
            setQuestionName(metric.name);
            navigate("SQL questions", true);
          }}
          onDashboard={async destination => {
            await loadWorkspace();
            if (String(destination) !== collectionId) changeCollection(String(destination));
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
        {["Dashboard", "Visual builder", "SQL questions"].includes(page) && workspace.collections.length > 0 &&
          <WorkspaceToolbar label={t(page === "Dashboard" ? "Dashboard context" : "Save destination")}
            actions={page === "Dashboard" && activeCollection && !activeCollection.privateUpload &&
              <DashboardActions label={t("Dashboard actions")} busy={busy} groups={[
                [author && { label: t("New dashboard"), icon: RiAddLine, run: () => promptDashboardName("dashboard") }],
                [!dashboardMissing && { label: t(selectedView ? "Copy view link" : "Copy dashboard link"), icon: RiLink,
                  run: () => perform(async () => {
                    await navigator.clipboard.writeText(dashboardLink(activeCollection.id, dashboardId, selectedView?.id));
                    setStatus(selectedView ? "Dashboard view link copied." : "Dashboard link copied.");
                  }) },
                !dashboardMissing && admin && { label: t("Dashboard access and sharing"), icon: RiShieldKeyholeLine,
                  run: () => setShowDashboardSharing(true) },
                !dashboardMissing && !simple && workspace.emailSchedulesEnabled && { label: t("Scheduled reports"), icon: RiCalendarScheduleLine,
                  run: () => setShowEmailSchedules(true) }],
              ]} />}>
            <Select label={t("Collection")} selectedKey={activeCollection ? collectionId : null}
              placeholder={t("Select a collection")} isDisabled={busy} className="workspace-context-field"
              triggerClassName="w-full" popoverClassName="min-w-(--trigger-width)"
              onSelectionChange={key => { if (key != null && key !== collectionId) changeCollection(key); }}>
              {workspace.collections.map(({ id, name }) => (
                <SelectItem key={id} id={String(id)} textValue={name}><bdi>{name}</bdi></SelectItem>
              ))}
            </Select>
            {activeCollection && !activeCollection.privateUpload && <Select label={t("Dashboard")}
              className="workspace-context-field" triggerClassName="w-full"
              selectedKey={dashboardMissing ? null : String(dashboardId ?? "default")}
              placeholder={t("Select a dashboard")} isDisabled={busy}
              onSelectionChange={key => { if (key != null) changeDashboard(key === "default" ? null : Number(key)); }}>
              <SelectItem id="default">{t("Default dashboard")}</SelectItem>
              {collectionDashboards.map(dashboard => <SelectItem key={dashboard.id} id={String(dashboard.id)} textValue={dashboard.name}><bdi>{dashboard.name}</bdi></SelectItem>)}
            </Select>}
          </WorkspaceToolbar>}
        {["Dashboard", "Visual builder", "SQL questions"].includes(page) && !activeCollection &&
          <p className="notice text-body-regular">{t(collectionId ? "You do not have access to this collection." : "You do not have access to any collections.")}</p>}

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

        {page === "SQL questions" && author && <div className="workspace-page-stack">
          <section className="panel">
            <div className="row-between">
              <h2 className="text-headline-medium">{t("SQL editor")}</h2>
              <div className="flex gap-2">
                <Button size="small" variant="secondary" disabled={busy} onClick={openSnippets}>{t("SQL snippets")}</Button>
                <Button size="small" variant="secondary" disabled={busy || !sourceId} onClick={() => {
                  const { selectionStart: start, selectionEnd: end } = sqlEditor.current;
                  setModelDialog({ selection: { start, end } });
                }}>{t("Models")}</Button>
              </div>
            </div>
            <Select label={t("Source")} className="workspace-context-field" triggerClassName="w-full"
              selectedKey={sourceId || null} placeholder={t("Select a source")} isDisabled={busy}
              onSelectionChange={value => { if (value != null) chooseSqlSource(value, workspace.sources.find(source => String(source.id) === value)?.engine); }}>
              {workspace.sources.map(source => <SelectItem id={String(source.id)} key={source.id} textValue={`${source.name} · ${engineLabel(source.engine)}`}>
                <bdi>{source.name}</bdi> · {engineLabel(source.engine)}
              </SelectItem>)}
            </Select>
            {!!tables.length && <details className="builder-advanced">
              <summary className="text-body-medium">{t("Available tables")} · {tables.length}</summary>
              <div className="builder-section">
                <div className="flex flex-wrap gap-2">
                  {tables.map(table => <code className="table-chip text-caption-1-regular" key={JSON.stringify(table)}>{table.schema}.{table.name}</code>)}
                </div>
              </div>
            </details>}
            <Textarea ref={sqlEditor} label={t("SQL query")} rows={9} className="sql-field" value={sql} onChange={changeSql}
              hint={nonPostgresSource ? "Use the source engine’s SQL syntax and named parameters such as {{category}}."
                : "Use named parameters such as {{category}}, or use $1, $2, and $3 for the legacy dashboard bindings."} />
            {snippetSelection && <SqlSnippets request={request} dialect={sqlDialect(selectedSource?.engine)} selectedSql={sql.slice(snippetSelection.start, snippetSelection.end)}
              onInsert={reference => insertSqlReference(reference, snippetSelection)} onClose={() => setSnippetSelection(null)} />}
            <details className="builder-advanced">
              <summary className="text-body-medium">SQL parameters{parameters.length ? ` · ${parameters.length} configured` : ""}</summary>
              <SqlParameters value={parameters} busy={busy} onInsert={insertSqlReference}
                onChange={value => { setParameters(value); setPreview(null); }} />
            </details>
            <div className="flex flex-wrap items-start gap-2">
              <Button leadingIcon={Play} onClick={runQuery} disabled={busy || !sourceId || !sql.trim()}>{t(busy ? "Working…" : "Run query")}</Button>
              <BackgroundQueries request={request} disabled={busy}
                input={{ sourceId: Number(sourceId), sql, parameters, start: null, end: null }}
                onResult={(input, result, backgroundQueryId) => {
                  setSourceId(String(input.sourceId));
                  changeSql(input.sql);
                  setParameters(input.parameters);
                  setX(result.columns[0] ?? "");
                  setY(result.columns[1] ?? result.columns[0] ?? "");
                  setPreview({ ...result, exportQuery: input, backgroundQueryId });
                }} />
            </div>
            {preview && <section className="flex flex-col gap-4" aria-label={t("Query preview")}>
              <ChartPicker value={chartType} onChange={setChartType} disabled={busy} />
              <ChartSettings type={chartType} columns={preview.columns} x={x} y={y} setX={setX} setY={setY}
                settings={settings} setSettings={setSettings} disabled={busy} />
              <Chart result={preview} x={x} y={y} name="Chart preview" type={chartType} options={chartOptions} />
              <p className="text-caption-1-regular text-text-secondary">{preview.rows.length} rows{preview.truncated ? " shown (result truncated)" : ""}</p>
              <ExportActions label={t("Export query result")} endpoint={preview.backgroundQueryId ? "background-queries/export" : "preview/export"}
                payload={{ ...(preview.backgroundQueryId ? { jobId: preview.backgroundQueryId } : preview.exportQuery), name: questionName }} disabled={busy} />
              <Input label={t("Question name")} value={questionName} onChange={setQuestionName} />
              <div className="flex flex-wrap gap-2">
                {[true, false].map(add => <Button key={String(add)} variant={add ? "primary" : "secondary"}
                  onClick={() => saveQuestion(add)} disabled={busy || !activeCollection || dashboardMissing || Boolean(chartConfigIssue(chartType, preview.columns, x, y, chartOptions)) || !questionName.trim()}>
                  {t(add ? "Save and add to dashboard" : "Save as chart")}
                </Button>)}
              </div>
            </section>}
          </section>
          {savedQuestions}
        </div>}

        {page === "Visual builder" && author && <div className="workspace-page-stack">
          <VisualQuery sources={workspace.sources} sourceId={sourceId} setSourceId={value => { setSourceId(value); setPreview(null); }}
            tables={tables} catalogVersion={catalogVersion} collectionId={dashboardMissing ? null : activeCollection?.id} dashboardId={dashboardId} request={request} perform={perform} busy={busy} Chart={Chart}
            initialChartType={initialVisualChart} onSaved={finishSave} />
          {activeCollection && !dashboardMissing && postgresSources.length > 0 &&
            <details className="panel col-span-full">
              <summary className="text-body-medium">{t("Use a saved metric")}</summary>
              <Metrics key={activeCollection.id} sources={postgresSources} request={request} compact
                collectionId={activeCollection.id} dashboardId={dashboardId} onDashboard={() => finishSave(true)} />
            </details>}
          {savedQuestions}
        </div>}

        {dashboardMissing && activeCollection && ["Dashboard", "Visual builder", "SQL questions"].includes(page) &&
          <p role="alert" className="notice">{t("Dashboard not found.")}</p>}
        {dashboardDialog && <Modal isOpen onOpenChange={open => { if (!open && !busy) { setDashboardDialog(null); setError(""); } }}>
          <form className="flex flex-col gap-3" onSubmit={saveDashboardName}>
            <ModalHeader title={t(dashboardDialog === "dashboard" ? "New dashboard" : "Save filtered view")}
              description={dashboardDialog === "view" ? t("Saves the applied filters. Anyone with collection access and the link can open this view.") : undefined} />
            <ModalBody>
              <Input label={t(dashboardDialog === "dashboard" ? "Dashboard name" : "View name")}
                value={dashboardName} onChange={setDashboardName} maxLength={80} autoFocus isDisabled={busy} />
              {error && <p role="alert" className="notice">{errorText(error)}</p>}
            </ModalBody>
            <ModalFooter>
              <Button type="submit" disabled={busy || !dashboardName.trim()}>{t("Save")}</Button>
            </ModalFooter>
          </form>
        </Modal>}
        {page === "Dashboard" && activeCollection && !dashboardMissing && <div className="flex flex-col gap-5">
          {showDashboardSharing && admin && <DashboardSharing collectionId={activeCollection.id} dashboardId={dashboardId}
            request={request} sources={workspace.sources} onClose={() => setShowDashboardSharing(false)} />}
          {showEmailSchedules && <EmailSchedules collectionId={activeCollection.id} dashboardId={dashboardId} appliedFilters={appliedDashboardFilters}
            questions={collectionQuestions.filter(question => !question.dashboardId)}
            request={request} onClose={() => setShowEmailSchedules(false)} />}
          <Dashboard key={`${activeCollection.id}:${dashboardId}:${dashboardVersion}`} initialTab={dashboardStartTab} author={author && !simple && !activeCollection.privateUpload} collectionId={activeCollection.id} dashboardId={dashboardId} sources={workspace.sources}
              cards={cards} setCards={setCards} request={request} perform={perform} busy={busy || dashboardLoading}
              loading={dashboardLoading} setStatus={setStatus}
              start={start} setStart={setStart} end={end} setEnd={setEnd} relativeRange={relativeRange} setRelativeRange={setRelativeRange} category={category} setCategory={setCategory}
              parameterFilters={parameterFilters} setParameterFilters={setParameterFilters}
              dataTools={simple && admin && workspace.csvEnabled && <div className="dashboard-data-actions">
                <FileReplacement key={`file:${activeCollection.id}`} collectionId={activeCollection.id}
                  request={request} busy={busy} setStatus={setStatus} onRefresh={() => refreshDashboard(crossFilter, true)} />
                <SheetRefresh key={`sheet:${activeCollection.id}`} collectionId={activeCollection.id}
                  request={request} googleReturn={googleReturn} busy={busy} perform={perform} setStatus={setStatus}
                  onRefresh={() => refreshDashboard(crossFilter, true)} />
              </div>}
              exportFilters={appliedDashboardFilters}
              viewControls={editing => !activeCollection.privateUpload && <>
                {(savedViews.length > 0 || selectedView) && <Select aria-label={t("Saved views")} placeholder={t("Saved views")}
                  selectedKey={selectedView?.id ?? null} isDisabled={busy || dashboardLoading || editing}
                  onSelectionChange={key => { if (key && key !== selectedView?.id) openDashboardView(key); }}>
                  {(selectedView && !savedViews.some(view => view.id === selectedView.id) ? [selectedView, ...savedViews] : savedViews)
                    .map(view => <SelectItem key={view.id} id={view.id} textValue={view.name}><bdi>{view.name}</bdi></SelectItem>)}
                </Select>}
                <Button type="button" variant="secondary" size="small"
                  disabled={busy || dashboardLoading || editing || !appliedDashboardFilters}
                  onClick={() => promptDashboardName("view")}>{t("Save filtered view")}</Button>
              </>}
              crossFilter={crossFilter} onCrossFilter={value => perform(() => refreshDashboard(value))}
              applyFilters={applyFilters} onClearFilters={clearDashboardFilters} refresh={refreshDashboard} onRefreshData={workspace.queryCacheSeconds > 0
                ? () => perform(() => refreshDashboard(crossFilter, true)) : undefined} Chart={Chart}
              emptyState={!collectionQuestions.some(question => question.onDashboard && (question.dashboardId ?? null) === dashboardId) && <section className="panel empty">
            <div className="empty-icon bg-accent-100 text-accent-800"><ChartNoAxesColumn size={28} /></div>
            <h2 className="text-title-3-semibold">{t(author ? "Build your first dashboard" : "No dashboard charts available")}</h2>
            {author && <p className="text-body-regular text-text-secondary">{t("Save a question as a chart, and add it to this dashboard.")}</p>}
            {!simple && author && (workspace.sources.length > 0 || admin) && <Button trailingIcon={ArrowUpRight} onClick={startQuestion}>
              {t(workspace.sources.length ? "Create a question" : "Connect a database")}</Button>}
          </section>} />
        </div>}
      </div>
      {simple && author && <aside id="dashboard-ai-panel" className="dashboard-chat-panel" aria-label={t("Dashboard AI chat")} hidden={!dockedChatVisible}>
        {chatPanel}
      </aside>}
    </main>
  </div>;
}

const sharedPath = location.pathname.match(/^\/shared\/([0-9a-f-]+)$/);
createRoot(document.getElementById("root")).render(<WorkspaceLanguageProvider>
  {sharedPath ? <SharedDashboard shareId={sharedPath[1]} request={request} Chart={Chart} /> : <SessionGate />}
</WorkspaceLanguageProvider>);
