import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import pg from "pg";

const appDatabaseUrl = process.env.APP_DATABASE_URL;
const demoPort = Number(process.env.DEMO_DB_PORT ?? 5432);
const port = Number(process.env.DATAMOON_TEST_PORT ?? 44173);
const smokeUrl = process.env.DATAMOON_SMOKE_URL;
const url = new URL("/api/", smokeUrl ?? `http://127.0.0.1:${port}`);
const smokeDemoHost = process.env.DATAMOON_SMOKE_DEMO_HOST ?? (smokeUrl ? "demo-db" : "127.0.0.1");
const smokeDemoPort = Number(process.env.DATAMOON_SMOKE_DEMO_PORT ?? demoPort);

test("authentication, authoring, dashboard sharing, and grant revocation", { skip: !appDatabaseUrl && !smokeUrl, timeout: 65000 }, async t => {
  if (!smokeUrl) {
    const db = new pg.Client({ connectionString: appDatabaseUrl });
    await db.connect();
    const schema = `access_test_${randomBytes(8).toString("hex")}`;
    t.after(() => db.end());
    await db.query(`CREATE SCHEMA "${schema}"`);
    const isolatedDatabase = new URL(appDatabaseUrl);
    isolatedDatabase.searchParams.set("options", `-c search_path=${schema}`);
    const server = spawn(process.execPath, ["apps/api/server.mjs"], {
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), DATAMOON_PUBLIC_ORIGIN: "",
        DATAMOON_KEY: randomBytes(32).toString("hex"), APP_DATABASE_URL: isolatedDatabase.href },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stopped = once(server, "exit");
    t.after(async () => {
      server.kill();
      await stopped;
      const cleanup = new pg.Client({ connectionString: appDatabaseUrl });
      await cleanup.connect();
      try { await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`); } finally { await cleanup.end(); }
    });

    await Promise.race([
      once(server.stdout, "data"),
      stopped.then(([code]) => { throw new Error(`Test server exited with code ${code}`); }),
    ]);
  }

  async function call(path, body, cookie, status = 200) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(new URL(path, url), { method: body === undefined ? "GET" : "POST", headers,
      body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(data)}`);
    return { data, cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }

  async function exportFile(path, body, cookie, status = 200) {
    const response = await fetch(new URL(path, url), { method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal(response.status, status);
    return response;
  }

  const seed = { name: "Test admin", email: "admin@example.test", password: randomBytes(16).toString("hex") };
  const frontPage = await fetch(new URL("/", url));
  assert.equal(frontPage.status, 200);
  assert.match(await frontPage.text(), /<title>DataMoon<\/title>/);
  assert.equal((await call("session")).data.needsSetup, true);
  await call("workspace", undefined, undefined, 401);
  const admin = (await call("setup", seed)).cookie;
  await call("setup", seed, undefined, 409);
  const collectionId = (await call("admin/collections", { name: "Team analytics" }, admin)).data.id;
  const sourceId = (await call("sources", { name: "Sample orders", host: smokeDemoHost, port: smokeDemoPort,
    database: "demo", user: "datamoon_reader", password: "datamoon_demo", ssl: false }, admin)).data.id;
  const pgMeta = (await call("sources/metadata", undefined, admin)).data.find(item => item.id === sourceId);
  assert.equal(pgMeta.catalogVersion, 1);
  assert.ok(pgMeta.tableCount >= 1 && pgMeta.columnCount >= 4);
  const pgSync = (await call(`admin/sources/${sourceId}/sync`, {}, admin)).data;
  assert.equal(pgSync.changed, false);
  assert.equal(pgSync.catalogVersion, pgMeta.catalogVersion);
  assert.equal(pgSync.syncFailed, false);
  const monitored = (await call("admin/jobs", undefined, admin)).data;
  assert.ok(monitored.jobs.some(job => job.kind === "metadata" && job.id === sourceId));
  assert.ok(monitored.history.some(run => run.kind === "metadata" && run.jobId === sourceId &&
    run.trigger === "manual" && run.status === "No changes" && run.finishedAt));
  if (process.env.DATAMOON_TEST_INVITE_MAIL_FAILURE) {
    const email = "smtp-failure@example.test";
    const failed = (await call("admin/invitations", { email, role: "viewer", groupIds: [], sendEmail: true }, admin)).data;
    assert.equal(failed.emailStatus, "Failed");
    assert.equal((await call("invitations/info", { token: failed.token })).data.email, email);
    const stored = (await call("admin/people", undefined, admin)).data.invites.find(row => row.id === failed.id);
    assert.equal(stored.emailStatus, "Failed");
    assert.equal(stored.status, "Pending");
    assert.equal(stored.emailSentAt, null);
  }
  const group = (await call("admin/groups", {
    name: "Invited teammates", userIds: [], collectionIds: [collectionId], sourceIds: [sourceId],
  }, admin)).data;
  const invitation = { email: "invited@example.test", role: "author", groupIds: [group.id] };
  const original = (await call("admin/invitations", invitation, admin)).data;
  const replaced = (await call("admin/invitations", invitation, admin)).data;
  await call("invitations/info", { token: original.token }, undefined, 410);
  await call("admin/invitations/revoke", { invitationId: replaced.id }, admin);
  await call("invitations/info", { token: replaced.token }, undefined, 410);
  const activeInvite = (await call("admin/invitations", invitation, admin)).data;
  const accept = { token: activeInvite.token, name: "Invited author", password: randomBytes(16).toString("hex") };
  const invited = await call("invitations/accept", accept);
  await call("invitations/accept", accept, undefined, 410);
  await call("admin/people", undefined, invited.cookie, 403);
  const memberWorkspace = (await call("workspace", undefined, invited.cookie)).data;
  assert.deepEqual(memberWorkspace.collections.map(item => item.id), [collectionId]);
  assert.deepEqual(memberWorkspace.sources.map(item => item.id), [sourceId]);
  const permissionPath = `admin/permissions?kind=user&id=${invited.data.user.id}`;
  await call(permissionPath, undefined, invited.cookie, 403);
  await call("admin/permissions/subjects", undefined, invited.cookie, 403);
  await call("admin/grants", { userId: invited.data.user.id, collectionIds: [collectionId], sourceIds: [] }, admin);
  const permissions = (await call(permissionPath, undefined, admin)).data.resources;
  assert.deepEqual(permissions.find(row => row.type === "Collection" && row.id === collectionId), {
    id: collectionId, name: "Team analytics", type: "Collection", direct: true,
    groups: ["Invited teammates"], admin: false, assigned: false, allowed: true,
  });
  assert.ok(permissions.some(row => row.type === "Data source" && row.id === sourceId && row.allowed && !row.direct));
  const groupPermissions = (await call(`admin/permissions?kind=group&id=${group.id}`, undefined, admin)).data;
  assert.ok(groupPermissions.resources.some(row => row.type === "Data source" && row.id === sourceId && row.assigned));
  const savedGroup = (await call("admin/people", undefined, admin)).data.groups.find(row => row.id === group.id);
  const groupUpdate = { groupId: group.id, revision: savedGroup.revision, name: savedGroup.name,
    userIds: [invited.data.user.id], collectionIds: [collectionId], sourceIds: [] };
  await call("admin/groups", { ...groupUpdate, revision: groupUpdate.revision - 1 }, admin, 409);
  await call("admin/groups", { ...groupUpdate, preview: true }, invited.cookie, 403);
  const draft = { ...groupUpdate, userIds: [] };
  const { changes, reviewToken } = (await call("admin/groups", { ...draft, preview: true }, admin)).data;
  assert.deepEqual(changes.map(row => [row.email, row.type, row.resourceId, row.granted]),
    [[invitation.email, "Data source", sourceId, false]]);
  assert.ok((await call("workspace", undefined, invited.cookie)).data.sources.some(row => row.id === sourceId));
  const directDraft = { userId: invited.data.user.id, collectionIds: [collectionId], sourceIds: [sourceId] };
  const directPreview = (await call("admin/grants", { ...directDraft, preview: true }, admin)).data;
  assert.deepEqual(directPreview.changes, []);
  await call("admin/grants", { ...directDraft, reviewToken: directPreview.reviewToken }, admin);
  await call("admin/groups", { ...draft, reviewToken }, admin, 409);
  await call("admin/grants", { ...directDraft, sourceIds: [] }, admin);
  const confirmed = (await call("admin/groups", { ...groupUpdate, preview: true }, admin)).data;
  await call("admin/groups", { ...groupUpdate, reviewToken: confirmed.reviewToken }, admin);
  assert.deepEqual((await call("workspace", undefined, invited.cookie)).data.sources, []);
  const revoked = (await call(permissionPath, undefined, admin)).data.resources;
  assert.ok(revoked.some(row => row.type === "Data source" && row.id === sourceId && !row.allowed));
  await call("preview", { sourceId, sql: "SELECT 1", start: null, end: null }, invited.cookie, 403);
  const authorCredentials = { name: "Test author", email: "author@example.test", password: randomBytes(16).toString("hex") };
  const viewerCredentials = { name: "Test viewer", email: "viewer@example.test", password: randomBytes(16).toString("hex") };
  const authorId = (await call("admin/users", { ...authorCredentials, role: "author" }, admin)).data.id;
  const viewerId = (await call("admin/users", { ...viewerCredentials, role: "viewer" }, admin)).data.id;
  const { cookie: author } = await call("login", authorCredentials);
  const { cookie: viewer } = await call("login", viewerCredentials);
  await call("admin/access", undefined, author, 403);
  await call(`admin/sources/${sourceId}/sync`, {}, author, 403);
  await call("sources/metadata", undefined, viewer, 403);
  assert.deepEqual((await call("sources/metadata", undefined, author)).data, []);
  await call("admin/jobs", undefined, author, 403);
  await call("admin/jobs", undefined, viewer, 403);
  const range = { collectionId, start: "2026-03-01", end: "2026-04-30" };
  const snippet = { name: "order_dates",
    sql: "($1::date IS NULL OR ordered_at >= $1::date) AND ($2::date IS NULL OR ordered_at <= $2::date)" };
  await call("snippets", undefined, viewer, 403);
  await call("snippets", snippet, viewer, 403);
  assert.deepEqual((await call("snippets", snippet, author)).data, snippet);
  await call("snippets", snippet, author, 409);
  assert.ok((await call("snippets", undefined, admin)).data.some(item => item.name === snippet.name));
  const sql = `SELECT category, sum(amount) AS revenue FROM public.orders
    WHERE {{snippet: order_dates}}
    GROUP BY category ORDER BY category`;
  const question = { collectionId, sourceId, name: "Revenue by category", sql, x: "category", y: "revenue" };

  await call("questions", question, author, 403);
  await call("admin/grants", { userId: authorId, collectionIds: [collectionId], sourceIds: [] }, admin);
  await call("questions", question, author, 403);
  await call("admin/grants", { userId: authorId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
  const preview = { sourceId, start: range.start, end: range.end };
  const reusedSql = "SELECT sum(amount) AS revenue FROM public.orders WHERE {{snippet: order_dates}}";
  assert.deepEqual((await call("preview", { ...preview, sql: reusedSql }, author)).data.rows, [{ revenue: "7380.00" }]);
  await call("preview", { ...preview, sql: reusedSql.replace("order_dates", "missing_dates") }, author, 400);
  const questionId = (await call("questions", question, author)).data.id;
  await call("dashboard/cards", { questionId }, author);

  await call("dashboard/run", range, viewer, 403);
  await call("admin/grants", { userId: viewerId, collectionIds: [], sourceIds: [sourceId] }, admin);
  await call("dashboard/run", range, viewer, 403);
  await call("admin/grants", { userId: viewerId, collectionIds: [collectionId], sourceIds: [] }, admin);
  assert.deepEqual((await call("dashboard/run", range, viewer)).data, []);
  await call("admin/grants", { userId: viewerId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
  const cards = (await call("dashboard/run", range, viewer)).data;
  assert.deepEqual(cards[0].result.rows, [{ category: "Services", revenue: "3070.00" }, { category: "Software", revenue: "4310.00" }]);
  assert.equal(cards[0].sql, undefined);
  assert.equal(cards[0].sourceId, undefined);
  await call("preview", { sourceId, sql, start: null, end: null }, viewer, 403);
  await call(`sources/${sourceId}/tables`, undefined, viewer, 403);
  await call("dashboard/cards", { questionId }, viewer, 403);
  const layout = { collectionId, cards: [{ id: questionId, width: 7, height: 5 }] };
  await call("dashboard/layout", layout, viewer, 403);
  await call("dashboard/binding", { questionId }, viewer, 403);
  const sqlWithCategory = sql.replace("GROUP BY", "AND ($3::text IS NULL OR category = $3::text) GROUP BY");
  await call("dashboard/binding/save", { questionId, sql: sqlWithCategory }, author);
  const visual = {
    schema: "public", table: "orders", groupBy: "base:ordered_at", grain: "month",
    aggregation: "sum", measure: "base:amount", filters: [], dashboardDate: "base:ordered_at",
    sort: "group_asc", limit: 50,
    join: { schema: "public", table: "order_categories", type: "inner", baseColumn: "category", joinedColumn: "category" },
  };
  const joinedPreview = (await call("visual/preview", { sourceId,
    visual: { ...visual, groupBy: "joined:team", grain: "" } }, author)).data;
  assert.deepEqual(joinedPreview.rows.map(row => row.group), ["Delivery", "Product"]);
  const visualId = (await call("visual/questions", { sourceId, collectionId, name: "Visual revenue", visual }, author)).data.id;
  await call("dashboard/cards", { questionId: visualId }, author);
  await call("dashboard/binding/save", { questionId: visualId, column: "amount" }, author, 400);
  const bindings = (await call("dashboard/binding", { questionId: visualId }, author)).data.columns;
  assert.ok(bindings.some(column => column.name === "joined:category"));
  await call("dashboard/binding/save", { questionId: visualId, column: "joined:category" }, author);
  await call("dashboard/layout", layout, author, 409);
  await call("dashboard/layout", { collectionId, cards: [{ id: visualId, width: 8, height: 6 }, layout.cards[0]] }, author);
  const filtered = (await call("dashboard/run", { ...range, category: "Software" }, viewer)).data;
  assert.deepEqual(filtered.map(card => [card.id, card.width, card.height, card.result.categoryBound]),
    [[visualId, 8, 6, true], [questionId, 7, 5, true]]);
  assert.deepEqual(filtered[0].result.rows.map(row => row.value), ["2350.00", "1960.00"]);
  assert.deepEqual(filtered[1].result.rows, [{ category: "Software", revenue: "4310.00" }]);
  assert.equal(filtered[0].drill, undefined);
  const authorCards = (await call("dashboard/run", { ...range, category: "Software" }, author)).data;
  assert.deepEqual(authorCards[0].drill.keys, ["2026-03-01", "2026-04-01"]);
  const drill = { questionId: visualId, ...range, category: "Software", key: authorCards[0].drill.keys[0] };
  await call("dashboard/drill", drill, viewer, 403);
  const detail = (await call("dashboard/drill", drill, author)).data;
  assert.equal(detail.rows.length, 1);
  assert.equal(detail.rows[0]["Base table · amount"], "2350.00");
  assert.equal(detail.rows[0]["Joined table · team"], "Product");
  assert.deepEqual((await call("dashboard/drill", { ...drill, category: "Services", key: "2025-03-01" }, author)).data.rows, []);
  await call("dashboard/drill", { ...drill, questionId }, author, 404);
  assert.equal((await call("dashboard/run", { ...range, category: "Software'--" }, viewer)).data[1].result.rows.length, 0);
  assert.equal((await call("dashboard/run", range, viewer)).data[1].result.rows.length, 2);
  await call("dashboard/cross-filter", { questionId, filterKey: "category" }, viewer, 403);
  await call("dashboard/cross-filter", { questionId, filterKey: "category" }, author);
  const crossCards = (await call("dashboard/run", { ...range, crossFilter: { questionId, value: "Services" } }, viewer)).data;
  assert.equal(crossCards[1].crossFilterKey, "category");
  assert.equal(crossCards[1].result.rows.length, 2);
  assert.deepEqual(crossCards[0].result.rows.map(row => row.value), ["1450.00", "1620.00"]);
  const savedExport = await exportFile("questions/export", { questionId, format: "csv" }, author);
  assert.match(await savedExport.text(), /Software,13500\.00/);
  await exportFile("questions/export", { questionId, format: "csv" }, viewer, 403);
  const filteredExport = await exportFile("dashboard/export", { ...range, questionId: visualId, format: "csv",
    crossFilter: { questionId, value: "Services" } }, viewer);
  assert.match(filteredExport.headers.get("content-disposition"), /Visual%20revenue\.csv/);
  assert.equal(await filteredExport.text(), "group,value\r\n2026-03-01,1450.00\r\n2026-04-01,1620.00\r\n");
  const sourceExport = await exportFile("dashboard/export", { ...range, questionId, format: "csv",
    crossFilter: { questionId, value: "Services" } }, viewer);
  assert.match(await sourceExport.text(), /Software,4310\.00/);
  const xlsx = await exportFile("dashboard/export", { ...range, questionId: visualId, format: "xlsx" }, viewer);
  assert.equal(xlsx.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 4).toString("hex"), "504b0304");
  const draftRequest = { sourceId, sql: "SELECT n FROM generate_series(1, 10005) AS n ORDER BY n",
    start: null, end: null, format: "csv" };
  await exportFile("preview/export", draftRequest, viewer, 403);
  const largeExport = await exportFile("preview/export", draftRequest, author);
  assert.equal(largeExport.headers.get("x-datamoon-truncated"), "true");
  const lines = (await largeExport.text()).trimEnd().split("\r\n");
  assert.equal(lines.length, 10001);
  assert.equal(lines.at(-1), "10000");
  const clearedCards = (await call("dashboard/run", range, viewer)).data;
  assert.deepEqual(clearedCards[0].result.rows.map(row => row.value), ["3800.00", "3580.00"]);
  await call("dashboard/run", { ...range, crossFilter: { questionId: visualId, value: "Services" } }, viewer, 400);

  await call("admin/grants", { userId: viewerId, collectionIds: [collectionId], sourceIds: [] }, admin);
  assert.deepEqual((await call("dashboard/run", range, viewer)).data, []);
  assert.deepEqual((await call("workspace", undefined, viewer)).data.questions, []);
  await exportFile("dashboard/export", { ...range, questionId: visualId, format: "csv" }, viewer, 404);
  const target = `admin/sources/${sourceId}`;
  await call(target, undefined, author, 403);
  await call(`${target}/test`, {}, viewer, 403);
  await call(`${target}/remove`, { revision: 1 }, author, 403);
  const stored = (await call(target, undefined, admin)).data;
  assert.equal(stored.password, undefined);
  assert.deepEqual(stored.dependencies.map(chart => chart.name), ["Revenue by category", "Visual revenue"]);
  const { host, port: sourcePort, database, user, ssl, revision } = stored;
  const settings = { name: "Renamed orders", host, port: sourcePort, database, user, ssl, revision, password: null };
  await call(`${target}/update`, { ...settings, database: "missing_db" }, admin, 400);
  assert.equal((await call(target, undefined, admin)).data.name, "Sample orders");
  await call(`${target}/update`, { ...settings, password: "incorrect" }, admin, 400);
  assert.equal((await call(target, undefined, admin)).data.revision, revision);
  await call(`${target}/update`, settings, admin);
  assert.equal((await call(`${target}/test`, {}, admin)).data.name, settings.name);
  assert.equal((await call("workspace", undefined, author)).data.sources[0].name, settings.name);
  const currentRevision = (await call(target, undefined, admin)).data.revision;
  await call(`${target}/update`, settings, admin, 409);
  await call(`${target}/remove`, { revision: currentRevision }, admin, 409);
  const offDashboard = (await call("questions", { ...question, name: "Draft chart" }, author)).data.id;
  const reviewed = (await call(target, undefined, admin)).data.dependencies;
  assert.equal(reviewed.find(chart => chart.id === offDashboard).onDashboard, false);
  assert.equal((await call("dashboard/run", range, author)).data.length, 2);
  const unused = (await call("sources", { name: "Disposable", host, port: sourcePort, database, user, ssl,
    password: "datamoon_demo" }, admin)).data.id;
  const disposable = `admin/sources/${unused}`;
  assert.deepEqual((await call(disposable, undefined, admin)).data.dependencies, []);
  await call(`${disposable}/remove`, { revision: 1 }, admin);
  await call(disposable, undefined, admin, 404);
  const expression = { kind: "expression", name: "adjusted_revenue", left: "value",
    operator: "multiply", right: { kind: "number", value: 2 } };
  const stages = [
    expression,
    { kind: "filter", filters: [{ column: "adjusted_revenue", operator: "gt", value: "8000" }] },
    { kind: "summarize", groupBy: "group", grain: "year", aggregation: "sum", measure: "adjusted_revenue", sort: "group_asc" },
  ];
  const staged = { schema: "public", table: "orders", groupBy: "ordered_at", grain: "month",
    aggregation: "sum", measure: "amount", filters: [], dashboardDate: "ordered_at",
    sort: "group_asc", limit: 50, stages };
  const chainPreview = (await call("visual/preview", { sourceId, visual: staged }, author)).data;
  assert.deepEqual(chainPreview.rows, [{ group: "2026-01-01", value: "20440.00" }]);
  await call("visual/preview", { sourceId, visual: { ...staged, stages: [{ kind: "filter", filters: [] }] } }, author, 400);
  const groupedExpression = (await call("visual/preview", { sourceId, visual: { ...staged,
    stages: [...stages.slice(0, 2), { ...stages[2], groupBy: "adjusted_revenue", grain: "", aggregation: "count", measure: "" }],
  } }, author)).data;
  assert.deepEqual(groupedExpression.rows, [{ group: "9620.00", value: "1" }, { group: "10820.00", value: "1" }]);
  const zeroDivisor = (await call("visual/preview", { sourceId, visual: { ...staged,
    stages: [{ ...expression, operator: "divide", right: { kind: "number", value: 0 } }],
  } }, author)).data;
  assert.ok(zeroDivisor.rows.length > 0 && zeroDivisor.rows.every(row => row.adjusted_revenue === null));
  const review = (await call("admin/collections", { name: "Stage verification" }, admin)).data.id;
  const stageQuestion = (await call("visual/questions", {
    sourceId, collectionId: review, visual: staged, name: "Staged revenue",
  }, admin)).data.id;
  await call("dashboard/cards", { questionId: stageQuestion }, admin);
  const stagedCard = (await call("dashboard/run", { collectionId: review, start: null, end: null }, admin)).data[0];
  assert.deepEqual(stagedCard.result.rows, chainPreview.rows);
  const stagedDrill = (await call("dashboard/drill", { questionId: stageQuestion, start: null, end: null,
    key: stagedCard.drill.keys[0] }, admin)).data;
  assert.equal(stagedCard.drill.previousStage, true);
  assert.deepEqual(stagedDrill.rows.map(row => row.Value).sort(), ["4810.00", "5410.00"]);
  assert.deepEqual(stagedDrill.rows.map(row => row.adjusted_revenue).sort(), ["10820.00", "9620.00"]);
  const namedSql = `SELECT category, sum(amount) AS revenue FROM public.orders
    WHERE category = {{order_category}} AND ordered_at >= {{from_date}}
      AND amount >= {{minimum_amount}} AND NOT {{exclude_orders}}
    GROUP BY category`;
  const parameters = [
    { name: "order_category", type: "text", defaultValue: "Software", binding: "category" },
    { name: "from_date", type: "date", defaultValue: "2026-03-01", binding: "start" },
    { name: "minimum_amount", type: "number", defaultValue: "0", binding: "custom" },
    { name: "exclude_orders", type: "boolean", defaultValue: "false", binding: "" },
  ];
  const namedPreview = { sourceId, sql: namedSql, parameters, start: null, end: "2026-04-30" };
  const expectedDefault = (await call("preview", namedPreview, admin)).data;
  assert.equal(expectedDefault.rows[0].category, "Software");
  assert.deepEqual(expectedDefault.dateBindings, ["start"]);
  await call("preview", { ...namedPreview, parameters: parameters.slice(1) }, admin, 400);
  const namedId = (await call("questions", { sourceId, collectionId: review, name: "Named revenue",
    sql: namedSql, parameters, x: "category", y: "revenue" }, admin)).data.id;
  await call("dashboard/cards", { questionId: namedId }, admin);
  assert.deepEqual((await call("dashboard/binding", { questionId: namedId }, admin)).data.parameters, parameters);
  await call("dashboard/binding/save", { questionId: namedId, sql: namedSql, parameters }, admin);
  await call("admin/grants", { userId: viewerId, collectionIds: [review], sourceIds: [sourceId] }, admin);
  const namedCards = (await call("dashboard/run", { collectionId: review, start: "2026-05-01", end: null,
    category: "Services", parameterFilters: { "number:minimum_amount": "2000" } }, viewer)).data;
  assert.deepEqual(namedCards.find(card => card.id === namedId).customFilters,
    [{ key: "number:minimum_amount", name: "minimum_amount", type: "number" }]);
  const namedResult = namedCards.find(card => card.id === namedId).result;
  assert.deepEqual(namedResult.rows, [{ category: "Services", revenue: "2160.00" }]);
  assert.equal(namedResult.categoryBound, true);
  const tab = (await call("dashboard/tabs", { collectionId: review, name: "Revenue" }, admin)).data;
  assert.deepEqual((await call(`dashboard/tabs/${review}`, undefined, viewer)).data, [tab]);
  await call("dashboard/tabs", { collectionId: review, name: "Viewer tab" }, viewer, 403);
  await call("dashboard/tabs", { collectionId: review, name: " revenue " }, admin, 409);
  const externalTab = (await call("dashboard/tabs", { collectionId, name: "Other dashboard" }, admin)).data;
  const tabLayout = { collectionId: review, cards: [
    { id: stageQuestion, width: 6, height: 4, fromTabId: null, tabId: null },
    { id: namedId, width: 8, height: 5, fromTabId: null, tabId: tab.id },
  ] };
  await call("dashboard/layout", { ...tabLayout, cards: [tabLayout.cards[0], { ...tabLayout.cards[1], tabId: externalTab.id }] }, admin, 400);
  await call("dashboard/layout", tabLayout, viewer, 403);
  await call("dashboard/layout", tabLayout, admin);
  await call("dashboard/layout", tabLayout, admin, 409);
  const tabCards = (await call("dashboard/run", { collectionId: review, start: null, end: null }, viewer)).data;
  assert.deepEqual(tabCards.map(({ id, tabId, width, height }) => ({ id, tabId, width, height })), [
    { id: stageQuestion, tabId: null, width: 6, height: 4 },
    { id: namedId, tabId: tab.id, width: 8, height: 5 },
  ]);
  assert.equal(tabCards[1].result.rows[0].category, "Software");
  const lookupSql = `SELECT c.team, sum(o.amount) AS revenue FROM public.orders o
    JOIN public.order_categories c ON c.category = o.category
    WHERE ({{team}} IS NULL OR c.team = {{team}}) GROUP BY c.team ORDER BY c.team`;
  const linkedQuestion = (await call("questions", { sourceId, collectionId: review, name: "Team revenue", sql: lookupSql,
    x: "team", y: "revenue", parameters: [{ name: "team", type: "text", binding: "custom", defaultValue: null }] }, admin)).data.id;
  await call("dashboard/cards", { questionId: linkedQuestion }, admin);
  const linkConfig = { collectionId: review, sourceId, parentKey: "category", childKey: "text:team",
    schema: "public", table: "order_categories", parentColumn: "category", childColumn: "team" };
  await call("dashboard/linked-filters", linkConfig, viewer, 403);
  const link = (await call("dashboard/linked-filters", linkConfig, admin)).data;
  assert.deepEqual((await call(`dashboard/linked-filters/${review}`, undefined, viewer)).data, [link]);
  await call("dashboard/linked-filters", linkConfig, admin, 409);
  const options = { collectionId: review, linkId: link.id };
  const lookup = (field, parentValue, cookie = viewer, status = 200) =>
    call("dashboard/linked-filters/options", { ...options, field, parentValue }, cookie, status);
  assert.deepEqual((await lookup("parent", null)).data.values, ["Services", "Software"]);
  assert.deepEqual((await lookup("child", "Software")).data.values, ["Product"]);
  assert.deepEqual((await lookup("child", "Services")).data.values, ["Delivery"]);
  assert.deepEqual((await lookup("child", null)).data.values, []);
  const withTeam = (await call("dashboard/run", { collectionId: review, start: null, end: null,
    category: "Services", parameterFilters: { "text:team": "Delivery" } }, viewer)).data;
  assert.deepEqual(withTeam.find(card => card.id === linkedQuestion).result.rows.map(row => row.team), ["Delivery"]);
  await call("admin/grants", { userId: viewerId, collectionIds: [review], sourceIds: [] }, admin);
  assert.deepEqual((await call(`dashboard/linked-filters/${review}`, undefined, viewer)).data, []);
  await lookup("child", "Services", viewer, 403);
  await call("dashboard/linked-filters/remove", options, admin);
  if (process.env.DATAMOON_TEST_MYSQL_PORT) {
    const mysqlSettings = { engine: "mysql", name: "Local MySQL", host: "127.0.0.1",
      port: Number(process.env.DATAMOON_TEST_MYSQL_PORT), database: "demo",
      user: "datamoon_reader", password: "datamoon_demo", ssl: false };
    const mysqlSource = (await call("sources", mysqlSettings, admin)).data;
    assert.equal(mysqlSource.engine, "mysql");
    assert.deepEqual(mysqlSource.tables, [{ schema: "demo", name: "orders" }]);
    const mysqlId = mysqlSource.id;
    assert.equal((await call(`admin/sources/${mysqlId}/test`, {}, admin)).data.tableCount, 1);
    const mysqlSync = (await call(`admin/sources/${mysqlId}/sync`, {}, admin)).data;
    assert.equal(mysqlSync.syncFailed, false);
    assert.ok(mysqlSync.columnCount >= 4);
    assert.equal(mysqlSync.changed, false);
    assert.ok((await call(`sources/${mysqlId}/columns?schema=demo&table=orders`, undefined, admin)).data
      .some(column => column.name === "amount" && column.type === "decimal"));
    const mysqlCollection = (await call("admin/collections", { name: "MySQL analytics" }, admin)).data.id;
    await call("admin/grants", { userId: authorId, collectionIds: [mysqlCollection], sourceIds: [mysqlId] }, admin);
    const mysqlSql = `WITH totals AS (
      SELECT category, SUM(amount) AS revenue FROM orders
      WHERE ({{category}} IS NULL OR category = {{category}}) GROUP BY category
    ) SELECT category, revenue FROM totals ORDER BY category;`;
    const mysqlParameters = [{ name: "category", type: "text", defaultValue: null, binding: "category" }];
    const mysqlPreview = { sourceId: mysqlId, sql: mysqlSql, parameters: mysqlParameters, start: null, end: null };
    assert.deepEqual((await call("preview", mysqlPreview, author)).data.rows, [
      { category: "Services", revenue: "3070.00" }, { category: "Software", revenue: "4310.00" },
    ]);
    await call("preview", { ...mysqlPreview, sql: "SELECT 1; SELECT 2", parameters: [] }, author, 400);
    await call("preview", { ...mysqlPreview, sql: "UPDATE orders SET amount = 0", parameters: [] }, author, 400);
    const mysqlQuestion = (await call("questions", { sourceId: mysqlId, collectionId: mysqlCollection,
      name: "Revenue from MySQL", sql: mysqlSql, parameters: mysqlParameters, x: "category", y: "revenue" }, author)).data.id;
    await call("dashboard/cards", { questionId: mysqlQuestion }, author);
    await call("admin/grants", { userId: viewerId, collectionIds: [mysqlCollection], sourceIds: [mysqlId] }, admin);
    const mysqlDashboard = { collectionId: mysqlCollection, start: null, end: null, category: "Software" };
    const mysqlCards = (await call("dashboard/run", mysqlDashboard, viewer)).data;
    assert.deepEqual(mysqlCards[0].result.rows, [{ category: "Software", revenue: "4310.00" }]);
    const mysqlFile = await exportFile("dashboard/export", { ...mysqlDashboard, questionId: mysqlQuestion, format: "csv" }, viewer);
    assert.equal(await mysqlFile.text(), "category,revenue\r\nSoftware,4310.00\r\n");
    const mysqlVisual = { schema: "demo", table: "orders", groupBy: "category", aggregation: "sum", measure: "amount",
      grain: "", filters: [], dashboardDate: "ordered_at", dashboardCategory: "category", sort: "group_asc", limit: 50 };
    const mysqlVisualQuestion = (await call("visual/questions", { collectionId: mysqlCollection, sourceId: mysqlId,
      name: "MySQL visual revenue", visual: mysqlVisual, addToDashboard: true }, author)).data;
    assert.deepEqual((await call("dashboard/run", mysqlDashboard, viewer)).data.find(card => card.id === mysqlVisualQuestion.id).result.rows,
      [{ group: "Software", value: "4310.00" }]);
    const mysqlBase = (await call("questions", { sourceId: mysqlId, collectionId: mysqlCollection, name: "MySQL order rows",
      sql: "SELECT category, amount FROM orders", x: "category", y: "amount" }, author)).data.id;
    const mysqlModel = (await call("models", { questionId: mysqlBase, name: "MySQL orders model" }, author)).data;
    const modeled = (await call("preview", { sourceId: mysqlId, start: null, end: null,
      sql: `SELECT SUM(amount) AS revenue FROM {{model: ${mysqlModel.id}}} AS orders` }, author)).data;
    assert.deepEqual(modeled.rows, [{ revenue: "7380.00" }]);

  }
  if (process.env.DATAMOON_TEST_CLICKHOUSE_PORT) {
    await t.test("ClickHouse source, native SQL, visual charts, and linked filters", async () => {
      const { data: source } = await call("sources", { engine: "clickhouse", name: "Local ClickHouse", host: "127.0.0.1",
        port: Number(process.env.DATAMOON_TEST_CLICKHOUSE_PORT), database: "demo",
        user: "datamoon_reader", password: "datamoon_demo", ssl: false }, admin);
      assert.equal(source.engine, "clickhouse");
      assert.ok(source.tables.some(table => table.schema === "demo" && table.name === "orders"));
      const sourceId = source.id;
      const collection = (await call("admin/collections", { name: "ClickHouse QA" }, admin)).data;
      const range = { collectionId: collection.id, start: "2026-04-01", end: "2026-04-30", category: "Software" };
      const parameters = [{ name: "team", type: "text", defaultValue: null, binding: "custom" }];
      const sql = "SELECT team, sum(amount) AS revenue FROM orders WHERE ({{team}} IS NULL OR team = {{team}}) GROUP BY team";
      assert.equal((await call("preview", { sourceId, sql, parameters, start: null, end: null }, admin)).data.rows.length, 2);
      await call("preview", { sourceId, sql: "SELECT 1; SELECT 2", start: null, end: null }, admin, 400);
      await call("questions", { sourceId, collectionId: collection.id, name: "Team revenue",
        sql, parameters, x: "team", y: "revenue", addToDashboard: true }, admin);
      const visual = { schema: "demo", table: "orders", groupBy: "category", aggregation: "sum", measure: "amount",
        grain: "", filters: [], dashboardDate: "ordered_at", dashboardCategory: "category", sort: "group_asc", limit: 20 };
      const { data: question } = await call("visual/questions", { sourceId, collectionId: collection.id,
        name: "Category revenue", visual, addToDashboard: true }, admin);
      const cards = (await call("dashboard/run", range, admin)).data;
      assert.deepEqual(cards.find(card => card.id === question.id).result.rows.map(row => [row.group, Number(row.value)]), [["Software", 20]]);
      const exported = await exportFile("dashboard/export", { ...range, questionId: question.id, format: "csv" }, admin);
      assert.match(await exported.text(), /Software,20/);
      const { data: link } = await call("dashboard/linked-filters", { collectionId: collection.id, sourceId,
        parentKey: "category", childKey: "text:team", schema: "demo", table: "orders",
        parentColumn: "category", childColumn: "team" }, admin);
      const options = (await call("dashboard/linked-filters/options", { collectionId: collection.id, linkId: link.id,
        field: "child", parentValue: "Software" }, admin)).data;
      assert.deepEqual(options.values, ["Product"]);
      const { data: dashboard } = await call("simple/charts", { sourceId, collectionId: collection.id,
        schema: "demo", table: "orders", groupBy: "category", aggregation: "count", measure: "", name: "Count", chartType: "bar" }, admin);
      assert.ok(dashboard.id);
    });
  }
  if (process.env.DATAMOON_TEST_CSV) {
    const table = `qa_csv_${randomBytes(6).toString("hex")}`;
    async function upload(data, cookie, expectedStatus) {
      const response = await fetch(new URL(`csv/import?table=${table}`, url), {
        method: "POST", headers: { Cookie: cookie, "Content-Type": "text/csv" }, body: data,
      });
      const result = await response.json();
      assert.equal(response.status, expectedStatus, JSON.stringify(result));
      return result;
    }
    const csv = 'category,amount,ordered_at,description\r\nSoftware,32.50,2026-03-01,"Persian, فارسی"\r\nServices,17.25,2026-03-02,"two\nlines"';
    await upload(csv, author, 403);
    await upload("category,amount\nSoftware", admin, 400);
    const imported = await upload(csv, admin, 200);
    assert.equal(imported.rowCount, 2);
    assert.equal(imported.columnCount, 4);
    assert.equal(imported.schema, "uploads");
    await upload(csv, admin, 409);
    const csvSource = imported.sourceId;
    const preview = { sourceId: csvSource, start: null, end: null };
    const query = `SELECT category, SUM(amount) AS revenue FROM uploads."${table}" GROUP BY category ORDER BY category`;
    const result = (await call("preview", { ...preview, sql: query }, admin)).data;
    assert.deepEqual(result.rows, [{ category: "Services", revenue: "17.25" }, { category: "Software", revenue: "32.50" }]);
    const csvCollection = (await call("admin/collections", { name: "Imported CSV" }, admin)).data.id;
    const questionId = (await call("questions", { collectionId: csvCollection, sourceId: csvSource, name: "CSV revenue",
      sql: query, x: "category", y: "revenue" }, admin)).data.id;
    await call("dashboard/cards", { questionId }, admin);
    await call("admin/grants", { userId: viewerId, collectionIds: [csvCollection], sourceIds: [] }, admin);
    const dashboard = { collectionId: csvCollection, start: null, end: null };
    assert.deepEqual((await call("dashboard/run", dashboard, viewer)).data, []);
    await call("admin/grants", { userId: viewerId, collectionIds: [csvCollection], sourceIds: [csvSource] }, admin);
    assert.deepEqual((await call("dashboard/run", dashboard, viewer)).data[0].result.rows, result.rows);
  }
  if ((await call("workspace", undefined, admin)).data.queryCacheSeconds > 0) {
    const cacheCollection = (await call("admin/collections", { name: "Cache verification" }, admin)).data.id;
    const cacheId = (await call("questions", { sourceId, collectionId: cacheCollection, name: "Cache timestamp",
      sql: "SELECT statement_timestamp()::text AS observed", x: "observed", y: "observed", chartType: "table" }, admin)).data.id;
    await call("dashboard/cards", { questionId: cacheId }, admin);
    const cacheFilters = { collectionId: cacheCollection, start: null, end: null };
    const load = async (fresh = false) => (await call("dashboard/run", { ...cacheFilters, fresh }, admin)).data[0];
    const first = await load();
    const repeated = await load();
    assert.equal(repeated.result.rows[0].observed, first.result.rows[0].observed);
    assert.ok(repeated.cachedAt);
    const fresh = await load(true);
    assert.equal(fresh.cachedAt, undefined);
    assert.notEqual(fresh.result.rows[0].observed, first.result.rows[0].observed);
  }
  const modelCollection = (await call("admin/collections", { name: "Model library" }, admin)).data.id;
  const baseQuestion = (await call("questions", { sourceId, collectionId: modelCollection, name: "Order records",
    sql: "SELECT category, amount FROM public.orders;", x: "category", y: "amount" }, admin)).data.id;
  const model = (await call("models", { questionId: baseQuestion, name: "Orders dataset" }, admin)).data;
  await call("models", { questionId: baseQuestion, name: "orders dataset" }, admin, 409);
  await call("models", { questionId, name: "Parameterized model" }, admin, 400);
  const modelSql = `SELECT category, sum(amount) AS total FROM {{model: ${model.id}}} AS m GROUP BY category`;
  const previewModel = { sourceId, sql: modelSql, start: null, end: null };
  await call("admin/grants", { userId: authorId, collectionIds: [review], sourceIds: [sourceId] }, admin);
  await call("preview", previewModel, author, 403);
  await call("admin/grants", { userId: authorId, collectionIds: [review, modelCollection], sourceIds: [sourceId] }, admin);
  const modeled = (await call("preview", previewModel, author)).data;
  assert.ok(modeled.rows.some(row => row.category === "Software" && row.total === "13500.00"));
  assert.ok((await call(`models/${sourceId}`, undefined, author)).data.some(item => item.id === model.id));
  const modelCardId = (await call("questions", { sourceId, collectionId: review, name: "Modeled sales",
    sql: modelSql, x: "category", y: "total" }, admin)).data.id;
  await call("dashboard/cards", { questionId: modelCardId }, admin);
  const modelDashboard = { collectionId: review, start: null, end: null };
  await call("admin/grants", { userId: viewerId, collectionIds: [review, modelCollection], sourceIds: [sourceId] }, admin);
  assert.ok((await call("dashboard/run", modelDashboard, viewer)).data.some(card => card.id === modelCardId));
  await call("admin/grants", { userId: viewerId, collectionIds: [review], sourceIds: [sourceId] }, admin);
  assert.ok(!(await call("dashboard/run", modelDashboard, viewer)).data.some(card => card.id === modelCardId));
  if (process.env.DATAMOON_CSV_WRITER_URL && process.env.DATAMOON_CSV_READER_URL) {
    await t.test("delegated file uploads do not grant access to other tables", async () => {
      async function upload(cookie, status = 200) {
        const result = await fetch(new URL("guided/files", url), { method: "POST",
          headers: { Cookie: cookie, "Content-Type": "text/csv" }, body: "date,amount\n2026-01-02,42\n" });
        const data = await result.json();
        assert.equal(result.status, status, JSON.stringify(data));
        return data;
      }
      await upload(viewer, 403);
      await call("admin/people/upload-permission", { userId: viewerId, allowed: true }, admin);
      await call("admin/people/upload-permission", { userId: authorId, allowed: true }, admin);
      const dataset = await upload(viewer);
      const plan = { sourceId: dataset.sourceId, table: dataset.table, name: "Viewer's private file",
        date: "date", category: "", amount: "amount", calculation: "sum", grain: "month", cards: ["total"] };
      await call("guided/analysis", { ...plan, preview: true }, author, 404);
      const dashboard = (await call("guided/analysis", { ...plan, preview: false }, viewer)).data;
      const filters = { collectionId: dashboard.collectionId, start: null, end: "2026-01-31" };
      const { data: [card] } = await call("dashboard/run", filters, viewer);
      assert.equal(Number(card.result.rows[0].value), 42);
      await call("admin/grants", { userId: authorId, collectionIds: [dashboard.collectionId], sourceIds: [] }, admin, 400);
      await call("admin/grants", { userId: authorId, collectionIds: [], sourceIds: [dataset.sourceId] }, admin);
      await call("dashboard/run", filters, author, 403);
      await exportFile("dashboard/export", { ...filters, questionId: card.id, format: "csv" }, author, 403);
      const reader = new pg.Client({ connectionString: process.env.DATAMOON_CSV_READER_URL });
      await reader.connect();
      try {
        await assert.rejects(reader.query(`SELECT * FROM uploads."${dataset.table}"`), { code: "42501" });
      } finally { await reader.end(); }
      await call("admin/people/upload-permission", { userId: viewerId, allowed: false }, admin);
      await upload(viewer, 403);
      assert.equal((await call("dashboard/run", filters, viewer)).data.length, 1);
    });
  }
  await t.test("simple database charts preview, save, and enforce source and collection grants", async () => {
    const definition = { sourceId, schema: "public", table: "orders", groupBy: "category", aggregation: "sum", measure: "amount" };
    const { data: destination } = await call("admin/collections", { name: "Simple charts" }, admin);
    const chart = { ...definition, collectionId: destination.id, name: "Sales by category", chartType: "bar" };
    await call("simple/charts/preview", definition, viewer, 403);
    await call("simple/charts/preview", definition, invited.cookie, 403);
    await call("simple/charts/preview", { ...definition, measure: "category" }, admin, 400);
    await call("simple/charts", chart, author, 403);
    const { data: preview } = await call("simple/charts/preview", definition, admin);
    assert.deepEqual(preview.rows.map(row => [row.group, Number(row.value)]), [["Software", 13500], ["Services", 9100]]);
    const { data: saved } = await call("simple/charts", chart, admin);
    const { data: [card] } = await call("dashboard/run", { collectionId: destination.id, start: null, end: null }, admin);
    assert.equal(card.id, saved.id);
    assert.equal(card.name, chart.name);
    assert.deepEqual(card.result.rows, preview.rows);
  });
  await t.test("independent dashboards, rolling dates, and permissioned saved views", async () => {
    const { data: collection } = await call("admin/collections", { name: "Independent dashboards QA" }, admin);
    const destination = { collectionId: collection.id };
    const first = (await call("dashboard/create", { ...destination, name: "Revenue" }, admin)).data;
    const second = (await call("dashboard/create", { ...destination, name: "Operations" }, admin)).data;
    await call("dashboard/create", { ...destination, name: " revenue " }, admin, 409);
    await call("dashboard/create", { ...destination, name: "Viewer dashboard" }, viewer, 403);

    const target = { ...destination, dashboardId: first.id };
    const secondTarget = { ...destination, dashboardId: second.id };
    const firstTab = (await call("dashboard/tabs", { ...target, name: "Monthly" }, admin)).data;
    const secondTab = (await call("dashboard/tabs", { ...secondTarget, name: "Monthly" }, admin)).data;
    assert.deepEqual((await call(`dashboard/tabs/${collection.id}?dashboardId=${first.id}`, undefined, admin)).data, [firstTab]);
    assert.deepEqual((await call(`dashboard/tabs/${collection.id}`, undefined, admin)).data, []);

    const sql = "SELECT ($2::date - $1::date + 1) AS days";
    const { data: question } = await call("questions", { ...target, sourceId, sql, name: "Days in filter", x: "days", y: "days", addToDashboard: true }, admin);
    const filters = { ...target, relativeRange: "last30", start: "2000-01-01", end: "2000-01-01" };
    const { data: cards } = await call("dashboard/run", filters, admin);
    assert.deepEqual(cards.map(card => card.id), [question.id]);
    assert.deepEqual(cards[0].result.rows, [{ days: 30 }]);
    assert.deepEqual((await call("dashboard/run", { ...filters, ...secondTarget }, admin)).data, []);
    assert.deepEqual((await call("dashboard/run", { ...filters, dashboardId: null }, admin)).data, []);
    await call("dashboard/run", { ...filters, collectionId }, admin, 404);
    await call("dashboard/layout", { ...target, cards: [{ id: question.id, width: 6, height: 4, tabId: secondTab.id }] }, admin, 400);
    await call("dashboard/layout", { ...target, cards: [{ id: question.id, width: 6, height: 4, tabId: firstTab.id }] }, admin);
    await exportFile("dashboard/export", { ...filters, ...secondTarget, questionId: question.id, format: "csv" }, admin, 404);
    const exported = await exportFile("dashboard/export", { ...filters, questionId: question.id, format: "csv" }, admin);
    assert.equal(await exported.text(), "days\r\n30\r\n");

    const { data: view } = await call("dashboard/views/save", { ...filters, name: "Recent activity" }, admin);
    assert.deepEqual((await call("dashboard/views/list", target, admin)).data, [view]);
    assert.deepEqual((await call("dashboard/views/list", secondTarget, admin)).data, []);
    await call("dashboard/views/open", { ...secondTarget, viewId: view.id }, admin, 404);
    await call("dashboard/views/open", { ...target, viewId: view.id }, viewer, 403);
    await call("admin/grants", { userId: viewerId, collectionIds: [collection.id], sourceIds: [] }, admin);
    const { data: shared } = await call("dashboard/views/open", { ...target, viewId: view.id }, viewer);
    assert.equal(shared.filters.relativeRange, "last30");
    assert.deepEqual((await call("dashboard/views/list", target, viewer)).data, []);
    assert.deepEqual((await call("dashboard/run", { ...target, ...shared.filters }, viewer)).data, []);
    await call("admin/grants", { userId: viewerId, collectionIds: [collection.id], sourceIds: [sourceId] }, admin);
    assert.deepEqual((await call("dashboard/run", { ...target, ...shared.filters }, viewer)).data[0].result.rows, [{ days: 30 }]);

    const snapshot = (await call(`admin/collection-snapshot/${collection.id}`, undefined, admin)).data;
    const imported = (await call("admin/collection-import", { name: "Independent dashboards restored", snapshot,
      sourceMap: [{ from: sourceId, to: sourceId }], preview: false }, admin)).data;
    const restored = (await call("workspace", undefined, admin)).data.dashboards
      .filter(dashboard => dashboard.collectionId === imported.collectionId);
    assert.deepEqual(restored.map(dashboard => dashboard.name), ["Revenue", "Operations"]);
    const restoredTarget = { ...filters, collectionId: imported.collectionId, dashboardId: restored[0].id };
    assert.deepEqual((await call("dashboard/run", restoredTarget, admin)).data[0].result.rows, [{ days: 30 }]);
  });
  await t.test("viewer policies restrict queries, guest links, and signed embeds", async () => {
    const credentials = { name: "Portal viewer", email: "portal-viewer@example.test", password: randomBytes(16).toString("hex") };
    const viewerId = (await call("admin/users", { ...credentials, role: "viewer" }, admin)).data.id;
    const { cookie: portalViewer } = await call("login", credentials);
    const collection = (await call("admin/collections", { name: "Customer portal QA" }, admin)).data;
    const { id: collectionId } = collection;
    const { id: dashboardId } = (await call("dashboard/create", { collectionId, name: "Portal sales" }, admin)).data;
    const destination = { collectionId, dashboardId };
    const filters = { ...destination, start: null, end: null };
    await call("admin/grants", { userId: viewerId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
    const visual = { schema: "public", table: "orders", groupBy: "category", grain: "", aggregation: "count",
      measure: "", filters: [], dashboardDate: "", dashboardCategory: "category", sort: "group_asc", limit: 50 };
    const createVisual = async (definition, name) => (await call("visual/questions", {
      sourceId, ...destination, name, visual: definition, addToDashboard: true,
    }, admin)).data.id;
    const visibleId = await createVisual(visual, "Approved rows");
    await createVisual({ ...visual, aggregation: "sum", measure: "amount" }, "Hidden value");
    await createVisual({ ...visual, filters: [{ column: "amount", operator: "gt", value: "10" }] }, "Hidden column predicate");
    const sqlId = (await call("questions", { ...destination, sourceId, name: "SQL fallback",
      sql: "SELECT category FROM public.orders", x: "category", y: "category", addToDashboard: true }, admin)).data.id;
    assert.equal((await call("dashboard/run", filters, portalViewer)).data.length, 4);

    const policy = { viewerId, sourceId, schema: "public", table: "orders", columns: ["category"],
      rowFilter: { column: "category", value: "Services" } };
    await call("admin/data-policies/save", policy, portalViewer, 403);
    await call("admin/data-policies/save", { ...policy, columns: ["missing"] }, admin, 400);
    await call("admin/data-policies/save", policy, admin);
    const restricted = (await call("dashboard/run", filters, portalViewer)).data;
    assert.deepEqual(restricted.map(card => card.id), [visibleId]);
    assert.deepEqual(restricted[0].result.rows.map(row => row.group), ["Services"]);
    const csv = await exportFile("dashboard/export", { ...filters, questionId: visibleId, format: "csv" }, portalViewer);
    assert.match(await csv.text(), /Services/);
    await exportFile("dashboard/export", { ...filters, questionId: sqlId, format: "csv" }, portalViewer, 403);

    const guestInput = { ...destination, viewerId, kind: "guest", frameOrigin: null, hours: 2 };
    await call("admin/dashboard-shares/create", guestInput, portalViewer, 403);
    const guest = (await call("admin/dashboard-shares/create", guestInput, admin)).data;
    const open = share => ({ shareId: share.id, signature: share.path.split("#")[1] });
    const guestRequest = open(guest);
    const shared = (await call("shared-dashboard", guestRequest)).data;
    assert.equal(shared.name, "Portal sales");
    assert.deepEqual(shared.cards.map(card => card.id), [visibleId]);
    assert.deepEqual(shared.cards[0].result.rows.map(row => row.group), ["Services"]);
    const wrongSignature = (guestRequest.signature.startsWith("A") ? "B" : "A") + guestRequest.signature.slice(1);
    await call("shared-dashboard", { ...guestRequest, signature: wrongSignature }, undefined, 404);
    const page = await fetch(new URL(guest.path, url));
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("Content-Security-Policy"), "frame-ancestors 'none'");
    assert.equal(page.headers.get("Referrer-Policy"), "no-referrer");

    await call("admin/dashboard-shares/create", { ...guestInput, kind: "embed", frameOrigin: "https://portal.example.test/path" }, admin, 400);
    const embed = (await call("admin/dashboard-shares/create", {
      ...guestInput, kind: "embed", frameOrigin: "https://portal.example.test",
    }, admin)).data;
    const embedPage = await fetch(new URL(embed.path, url));
    assert.equal(embedPage.status, 200);
    assert.equal(embedPage.headers.get("Content-Security-Policy"), "frame-ancestors https://portal.example.test");
    assert.deepEqual((await call("shared-dashboard", open(embed))).data.cards.map(card => card.id), [visibleId]);
    await call("shared-dashboard", { shareId: embed.id, signature: guestRequest.signature }, undefined, 404);
    await call("admin/dashboard-shares/revoke", { shareId: guest.id }, admin);
    await call("shared-dashboard", guestRequest, undefined, 404);
    await call("admin/grants", { userId: viewerId, collectionIds: [], sourceIds: [sourceId] }, admin);
    await call("shared-dashboard", open(embed), undefined, 403);
  });
  await t.test("approved metric versions are shared by preview, dashboard, and chat", async () => {
    const collection = (await call("admin/collections", { name: "Governed metrics QA" }, admin)).data;
    const collectionId = collection.id;
    await call("admin/grants", { userId: authorId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
    const baseQuestion = (await call("questions", { sourceId, collectionId, name: "Revenue input",
      sql: "SELECT amount * 0.9 AS net FROM public.orders", x: "net", y: "net" }, author)).data.id;
    const model = (await call("models", { questionId: baseQuestion, name: "Orders revenue model" }, author)).data;
    const provenance = { repository: "https://github.com/example/analytics", commit: "a".repeat(40),
      path: "models/orders.yml", dbtId: "metric.analytics.net_revenue" };
    const metric = (await call("metrics", { modelId: model.id, name: "درآمد خالص", operation: "sum",
      measure: "net", group: "", provenance }, author)).data;
    const preview = { sourceId, sql: `SELECT * FROM {{model: ${metric.id}}} AS metric_result`, start: null, end: null };
    const chat = { sourceId, mode: "answer", message: `${metric.name} چقدر است؟`, shareRows: true };
    await call("preview", preview, author, 403);
    await call("ai/chat", chat, author, 403);
    await call("metrics/review", { metricId: metric.id, revision: 1, decision: "approved" }, author, 403);
    await call("metrics/review", { metricId: metric.id, revision: 1, decision: "approved" }, admin);
    const first = (await call("preview", preview, author)).data;
    assert.equal(first.metricSources[0].revision, 1);
    assert.equal(first.metricSources[0].modelName, "Orders revenue model");
    assert.deepEqual(first.metricSources[0].provenance, provenance);
    const saved = (await call("questions", { sourceId, sql: preview.sql, collectionId, name: metric.name, x: "value", y: "value",
      chartType: "kpi", addToDashboard: true }, author)).data;
    const dashboard = { collectionId, start: null, end: null };
    const actual = (await call("dashboard/run", dashboard, author)).data.find(card => card.id === saved.id).result;
    assert.deepEqual(actual.rows, first.rows);
    assert.deepEqual(actual.metricSources, first.metricSources);
    const answer = (await call("ai/chat", chat, author)).data;
    assert.deepEqual(answer.cards[0].result.rows, first.rows);
    assert.deepEqual(answer.metricSources, first.metricSources);
    await call("metrics/propose", { metricId: metric.id, operation: "count", group: "net" }, author, 400);
    const proposed = (await call("metrics/propose", { metricId: metric.id, operation: "count", provenance }, author)).data;
    assert.equal(proposed.revision, 2);
    await call("metrics/propose", { metricId: metric.id, operation: "avg", measure: "net" }, author, 409);
    assert.deepEqual((await call("preview", preview, author)).data.rows, first.rows);
    await call("metrics/review", { metricId: metric.id, revision: 2, decision: "approved" }, admin);
    await call("metrics/review", { metricId: metric.id, revision: 2, decision: "rejected" }, admin, 409);
    const second = (await call("dashboard/run", dashboard, author)).data.find(card => card.id === saved.id).result;
    assert.notDeepEqual(second.rows, first.rows);
    assert.equal(second.metricSources[0].revision, 2);
    assert.deepEqual((await call("ai/chat", chat, author)).data.cards[0].result.rows, second.rows);
    const { data: history } = await call("metrics/history", { metricId: metric.id }, author);
    assert.deepEqual(history.map(record => [record.revision, record.decision]), [[2, "approved"], [1, "approved"]]);
    assert.equal(history[0].proposedBy, "Test author");
    assert.ok(history[0].reviewedBy);
    const snapshot = (await call(`admin/collection-snapshot/${collectionId}`, undefined, admin)).data;
    const restored = (await call("admin/collection-import", { name: "Review restored metrics", snapshot,
      sourceMap: [{ from: sourceId, to: sourceId }], preview: false }, admin)).data;
    assert.deepEqual((await call("dashboard/run", { ...dashboard, collectionId: restored.collectionId }, admin)).data, []);
  });
  async function waitFor(read, ready, timeout = 15000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const value = await read();
      if (ready(value)) return value;
      await delay(200);
    }
    assert.fail("The scheduled job did not reach its expected state.");
  }

  await t.test("long SQL runs in the background and results remain private and subject to source access", async () => {
    await call("admin/grants", { userId: authorId, collectionIds: [], sourceIds: [sourceId] }, admin);
    const input = { sourceId, sql: "SELECT 42 AS value FROM pg_sleep(8.25)", start: null, end: null };
    const queued = (await call("background-queries", input, author, 202)).data;
    assert.equal(queued.status, "queued");
    await call(`background-queries/${queued.id}`, undefined, admin, 404);
    await call("background-queries", input, viewer, 403);
    const get = async () => (await call(`background-queries/${queued.id}`, undefined, author)).data;
    const completed = await waitFor(get, job => ["succeeded", "failed"].includes(job.status));
    assert.equal(completed.status, "succeeded", completed.error);
    assert.deepEqual(completed.result.rows, [{ value: 42 }]);
    assert.equal(completed.input.sql, input.sql);
    const cachedExport = await exportFile("background-queries/export", { jobId: queued.id, format: "csv" }, author);
    assert.equal(await cachedExport.text(), "value\r\n42\r\n");
    await call("admin/grants", { userId: authorId, collectionIds: [], sourceIds: [] }, admin);
    await call(`background-queries/${queued.id}`, undefined, author, 403);
    assert.deepEqual((await call("background-queries", undefined, author)).data, []);
  });

  if (process.env.DATAMOON_TEST_REPORT_CAPTURE) {
    await t.test("a scheduled report sends a filtered CSV from the requested named dashboard", async () => {
      const collection = (await call("admin/collections", { name: "Filtered delivery QA" }, admin)).data;
      const collectionId = collection.id;
      const { id: dashboardId } = (await call("dashboard/create", { collectionId, name: "Customer sales" }, admin)).data;
      await call("admin/grants", { userId: viewerId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
      const visual = { schema: "public", table: "orders", groupBy: "category", aggregation: "sum", measure: "amount",
        grain: "", filters: [], dashboardCategory: "category", dashboardDate: "ordered_at", sort: "group_asc", limit: 50 };
      await call("visual/questions", { collectionId, dashboardId, sourceId, name: "Filtered report chart", visual, addToDashboard: true }, admin);
      await call("visual/questions", { collectionId, sourceId, name: "Default chart only", visual, addToDashboard: true }, admin);
      const { data: schedule } = await call("email-schedules", { collectionId, dashboardId, recipientId: viewerId,
        kind: "dashboard", channel: "email", attachment: "csv", filters: { category: "Services" }, minutes: 1440 }, admin);
      await call("email-schedules/state", { scheduleId: schedule.id, action: "run" }, admin);
      const report = await waitFor(async () => (await call(`email-schedules/${collectionId}?dashboardId=${dashboardId}`, undefined, admin))
        .data.schedules.find(item => item.id === schedule.id), row => Boolean(row.lastStatus));
      assert.equal(report.lastStatus, "Sent");
      const message = await readFile(process.env.DATAMOON_TEST_REPORT_CAPTURE, "utf8");
      assert.match(message, /Content-Disposition: attachment; filename=.+Filtered report chart[.]csv/);
      assert.doesNotMatch(message, /Default chart only/);
      const body = /Content-Disposition: attachment;[^\r\n]*\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)\r?\n--/.exec(message);
      assert.ok(body, "SMTP captured the encoded CSV attachment");
      const csv = Buffer.from(body[1], "base64").toString();
      assert.match(csv, /Services,9100[.]00/);
      assert.doesNotMatch(csv, /Software/);
      if (process.env.DATAMOON_TEST_SLACK_CAPTURE) {
        const { data: slack } = await call("email-schedules", { collectionId, dashboardId, recipientId: viewerId,
          kind: "dashboard", channel: "slack", filters: { category: "Services" }, minutes: 1440 }, admin);
        await call("email-schedules/state", { scheduleId: slack.id, action: "run" }, admin);
        const delivery = await waitFor(async () => (await call(`email-schedules/${collectionId}?dashboardId=${dashboardId}`, undefined, admin))
          .data.schedules.find(item => item.id === slack.id), row => Boolean(row.lastStatus));
        assert.equal(delivery.lastStatus, "Sent");
        const captured = JSON.parse(await readFile(process.env.DATAMOON_TEST_SLACK_CAPTURE, "utf8"));
        assert.match(captured.text, /Services/);
        assert.doesNotMatch(captured.text, /Software|Default chart only/);
        assert.equal(captured.unfurl_links, false);
      }
    });
  }

  if (!smokeUrl && process.env.DATAMOON_TEST_INCREMENTAL) {
    await t.test("incremental transform upserts changes and retains unchanged destination rows", async t => {
      const table = `reporting_delta_${randomBytes(6).toString("hex")}`;
      const connection = new URL(appDatabaseUrl);
      connection.pathname = "/demo";
      const source = new pg.Client({ connectionString: connection.href });
      await source.connect();
      t.after(async () => { try { await source.query(`DROP TABLE IF EXISTS public.${table}`); } finally { await source.end(); } });
      await source.query(`CREATE TABLE public.${table}(id text PRIMARY KEY, amount int, change_id int);
        INSERT INTO public.${table} VALUES ('a',10,1),('b',20,2);
        GRANT SELECT ON public.${table} TO datamoon_reader`);
      const sql = `SELECT id, amount, change_id FROM public.${table} WHERE ({{watermark}} IS NULL OR change_id >= {{watermark}})`;
      const spec = { sourceId, sql, incrementalKey: "id", watermarkColumn: "change_id" };
      await call("admin/transforms/preview", spec, admin);
      const { data: job } = await call("admin/transforms", { ...spec, name: "Incremental ledger", intervalMinutes: null }, admin);
      const get = async () => (await call("admin/transforms", undefined, admin)).data.transforms.find(item => item.id === job.id);
      const first = await waitFor(get, item => Boolean(item.lastStatus));
      assert.equal(first.lastStatus, "Materialized");
      assert.equal(first.rowCount, 2);
      await source.query(`UPDATE public.${table} SET amount = 15, change_id = 3 WHERE id = 'a';
        INSERT INTO public.${table} VALUES ('c',25,3)`);
      await call("admin/transforms/run", { id: job.id }, admin);
      const second = await waitFor(get, item => item.rowCount === 3);
      const query = { sourceId: second.outputSourceId, sql: `SELECT * FROM uploads."${second.outputTable}" ORDER BY id`, start: null, end: null };
      const result = (await call("preview", query, admin)).data;
      assert.deepEqual(result.rows.map(row => [row.id, Number(row.amount), Number(row.change_id)]), [["a",15,3],["b",20,2],["c",25,3]]);
      await call("admin/transforms/run", { id: job.id }, admin);
      await waitFor(get, item => item.lastSuccess > second.lastSuccess);
      assert.deepEqual((await call("preview", query, admin)).data.rows, result.rows);
    });
  }
  await t.test("profile settings are personal and changing a local password revokes other sessions", async () => {
    await call("admin/settings/general", { name: "Private workspace", appearance: "dark" }, viewer, 403);
    await call("admin/settings/general", { name: "Moon Lab", appearance: "dark" }, admin);
    await call("profile", { name: "Renamed Admin", appearance: "light" }, admin);
    const personal = (await call("preferences", undefined, admin)).data;
    assert.equal(personal.appearance, "light");
    assert.equal(personal.workspaceAppearance, "dark");
    assert.equal((await call("session", undefined, admin)).data.user.name, "Renamed Admin");
    assert.equal((await call("preferences", undefined, viewer)).data.workspaceName, "Moon Lab");
    const secondSession = (await call("login", { email: seed.email, password: seed.password })).cookie;
    const password = randomBytes(16).toString("hex");
    await call("profile/password", { current: "incorrect", password }, admin, 400);
    await call("profile/password", { current: seed.password, password }, admin);
    await call("preferences", undefined, secondSession, 401);
    await call("preferences", undefined, admin);
    await call("login", { email: seed.email, password: seed.password }, undefined, 401);
    await call("login", { email: seed.email, password });
  });
  if (smokeUrl && process.env.DATAMOON_SMOKE_STATE) {
    await call("admin/grants", { userId: authorId, collectionIds: [collectionId], sourceIds: [sourceId] }, admin);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(process.env.DATAMOON_SMOKE_STATE, JSON.stringify({
      authorCredentials: { email: authorCredentials.email, password: authorCredentials.password },
      collectionId,
    }), { mode: 0o600 });
  }
  await call("logout", {}, viewer);
  await call("workspace", undefined, viewer, 401);
});
