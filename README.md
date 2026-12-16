# DataMoon

DataMoon is an open-source, self-hosted analytics workspace. Connect PostgreSQL, MySQL, or MariaDB, import a file, and build dashboards with SQL or a visual editor. The self-hosted features in this release are available without a DataMoon subscription. External providers may charge for services such as OpenRouter model usage.

## Dashboard previews

### Simple mode

![DataMoon Simple mode with a sales dashboard built from a sample CSV and the side chat panel open](docs/dashboard-simple.png)

### Advanced mode

![DataMoon Advanced mode with SQL and visual query charts, dashboard tabs, and filters](docs/dashboard-demo.png)

## Run with Docker Compose

Create a local encryption key once and keep it with your workspace database backup.

```sh
umask 077
if [ ! -e .env ]; then
  printf 'DATAMOON_KEY=%s\n' "$(openssl rand -hex 32)" > .env
fi
docker compose up --build -d
```

Open [DataMoon](http://127.0.0.1:4173). The Compose stack includes separate databases for the workspace and synthetic orders. Compose publishes the web port on loopback. Create the first administrator in the setup screen before sharing the workspace.

## Deploy on Vercel

Import the repository root as a Vite project. The Vercel configuration builds the website and routes the existing Fastify API through a Node.js function. Connect an empty PostgreSQL database to the Production environment. DataMoon accepts `APP_DATABASE_URL` or the database integration's `DATABASE_URL` and initializes the schema on the first API request.

Set `DATAMOON_KEY`, `DATAMOON_SETUP_TOKEN`, and `CRON_SECRET` to separate random values from `openssl rand -hex 32`. Keep the encryption key with your workspace database backup. Enter the setup token on the first administrator form. The token can be removed after setup. Vercel's production domain is used by default. Set `DATAMOON_PUBLIC_ORIGIN` to your chosen HTTPS origin when using a different domain.

For file uploads and SQL transforms on a dedicated Neon project, set `DATAMOON_NEON_UPLOADS=1` in Production. The build uses the integration's direct PostgreSQL connection to provision a separate upload database with a writer and a read-only login. For other PostgreSQL providers, use `db/csv-init.sql` as the privilege template, with unique passwords, and set `DATAMOON_CSV_WRITER_URL` and `DATAMOON_CSV_READER_URL`. Configure SMTP, Slack, and sign-in integrations with the environment variables in their respective sections. The local Compose demo databases are separate from the Vercel deployment.

Authenticated API traffic can trigger due jobs. Vercel Hobby also runs the scheduled job endpoint once daily, so time-sensitive jobs in an idle workspace require a more frequent scheduler. Vercel Functions enforce their own request and response size limits.

## Share a dashboard

1. Create your administrator account on the first-run screen. Existing saved questions and dashboard cards appear in the **General** collection.
2. Open **Access → Create an account**, select a role, and create your teammate's account. Provide the initial credentials privately.
3. Under **Account permissions**, select the account and grant both the collection and the data sources used by its dashboard. Click **Save permissions**.
4. Open **Dashboard**, select the collection, and click **Copy dashboard link**. The link opens that collection after sign-in.

Each collection has a dashboard. In the SQL editor or Visual builder, select the collection before saving a question. Moving between collections changes the available saved questions.

| Role | Capabilities |
| --- | --- |
| Admin | Manage accounts, permissions, collections, and source connections. Author and view analytics across the workspace. |
| Author | Browse and query granted sources, and save questions or add cards to dashboards in granted collections. |
| Viewer | Open and filter granted dashboards. Each card also requires its underlying source grant. |

An author with a source grant can run native SQL within the privileges of that source's PostgreSQL account. Provision a source account that can read only the data the author should access.

### Access from another machine

The default URL is local to the computer hosting DataMoon. For sharing over a network, complete first-admin setup locally, then configure an HTTPS reverse proxy that preserves the public Host header and forwards to DataMoon. Set `DATAMOON_PUBLIC_ORIGIN` to the exact HTTPS origin, with no path or trailing slash, and restart the app. In this mode DataMoon accepts that origin and uses secure session cookies. Open the dashboard through the HTTPS address before copying its link.

## Try the sample orders

1. Open **Data sources** and click **Use demo PostgreSQL**.
2. Click **Test and connect**. DataMoon opens the SQL editor.
3. Click **Run query**, then **Save as chart**.
4. In **Saved questions**, click **Add to dashboard**.
5. Filter from **2026-03-01** through **2026-04-30**. The chart should show March and April.

The editor starts with the sample query. Custom SQL can use PostgreSQL parameters `$1::date` for the start and `$2::date` for the end. DataMoon binds empty inputs as NULL. Handle NULL as an open bound in your query. Dashboards rerun their saved questions when filters are applied.

## Use named SQL parameters

In **SQL questions → SQL parameters**, add a parameter for each name in the query. Use lowercase names and place references outside SQL quotes.

```sql
SELECT category, sum(amount) AS revenue
FROM public.orders
WHERE ({{order_category}} IS NULL OR category = {{order_category}})
  AND ({{since}} IS NULL OR ordered_at >= {{since}})
GROUP BY category;
```

Set `order_category` to **Text** and link it to **Category**. Set `since` to **Date** and link it to **Start date** or **End date**, depending on how the query uses it. Choose **Named dashboard filter** to expose a filter for any parameter type, including **Number** and **Boolean**. Cards in the same dashboard share a named filter when the parameter name and type match. Blank defaults are SQL NULL. If the linked dashboard filter is populated, it overrides the saved default. Built-in positional bindings remain available for queries using `$1`, `$2`, and `$3`.

## Reuse SQL snippets

In **SQL questions → SQL snippets**, choose **New snippet** and save a fragment such as `category = 'Software'` under the name `software_orders`. You can also select existing SQL in the editor before opening the snippet dialog. Use **Insert snippet** at the cursor, or type the reference directly.

```sql
SELECT sum(amount) AS revenue
FROM public.orders
WHERE {{snippet: software_orders}};
```

All workspace authors and admins can reuse saved snippets. Saved charts keep their references and resolve them at run time, with the same collection and source permissions as other charts. Snippets can use dashboard parameters. Snippets are immutable and can be reused in queries as standalone SQL fragments. Save a new name when you need a variation.

## Review and reuse shared metrics

1. In **Metrics**, choose a saved PostgreSQL base model and submit a calculation for review. An administrator can open **Revision history** to see the calculation, generated SQL, Git provenance, and author, then approve or reject it. A proposed revision leaves existing charts on the last usable definition until approval.
2. Open **Use a saved metric** in Visual Builder to preview an approved metric or add it to the selected dashboard. In AI chat, select the data source and ask for the metric by its exact name, or choose it from the suggestions configured by an administrator. The metric query executes inside DataMoon and shows its source, model, and revision.
3. Use **dbt and Git provenance** to upload a dbt manifest or load one from a public GitHub repository at a full commit SHA. Choose a supported simple metric and map it to a saved base model before submitting it. The repository, commit, and definition path stay attached to the revision. Derived, filtered, and expression-based dbt metrics require an explicit DataMoon base model and calculation.

GitHub imports are initiated from the panel. Private repositories can supply a local manifest export. Collection snapshots carry the metric definition and provenance, and imported governed metrics need review in the destination collection. See the [dbt manifest reference](https://docs.getdbt.com/reference/artifacts/manifest-json).

## Connect MySQL

1. Open **Data sources** and select **MySQL** under **Database engine**. Enter the host, port, database, and read-only MySQL credentials. Use certificate verification for remote connections.
2. Select **Test and connect**, then open **SQL questions** to run a MySQL `SELECT`. Save the result as a chart and choose **Add to dashboard**.
3. For filterable MySQL cards, use the same named parameters as other SQL cards. MySQL queries can use `{{category}}` with a **Text** parameter bound to the dashboard's Category filter.

The optional local sample starts with `docker compose --profile mysql up -d mysql-demo`. For an app running on the host, connect to `127.0.0.1:53306`. For the Compose app on the same project network, connect to `mysql-demo:3306`. Use database `demo`, username `datamoon_reader`, and password `datamoon_demo`. Disable TLS verification for this local sample. Try:

```sql
SELECT category, SUM(amount) AS revenue
FROM orders
WHERE ({{category}} IS NULL OR category = {{category}})
GROUP BY category
ORDER BY category;
```

## Connect ClickHouse

Select **ClickHouse** under **Data sources → Database engine**. Enter the ClickHouse HTTP port (typically 8123 for local HTTP or 8443 for HTTPS), database, and read-only credentials. Use HTTPS for remote connections. DataMoon connects over HTTP(S) and uses native ClickHouse query parameters. The connection uses the server account’s query limits and join settings. See the [ClickHouse HTTP interface](https://clickhouse.com/docs/concepts/features/connect-to-clickhouse/protocols/http).

| Capability | PostgreSQL | MySQL and MariaDB | ClickHouse |
| --- | --- | --- | --- |
| Native SQL, dashboard bindings, and CSV/Excel export | Yes | Yes | Yes |
| Visual grouping, joins, dates, and category filters | Yes | Yes | Yes |
| Linked filter lookup tables | Yes | Yes | Yes |
| Query stages and drill-through | Yes | — | — |
| DataMoon viewer policies and governed guest charts | Yes | — | — |

DataMoon's internal application database uses PostgreSQL.

## Schedule dashboard reports and query alerts

Administrators can open **Scheduled reports** on a dashboard. Choose a recipient with a DataMoon account, the recurrence in minutes, and optionally a first run date and time. To give the schedule its own filters, apply them on the dashboard first, then select **Use the dashboard’s currently applied filters** when saving the schedule. Alternatively enter a report-specific date range and category in the schedule form. The schedule stores a copy. Relative dates are evaluated each run. **Run now** queues work for the scheduler. **Pause** and **Resume** control recurring delivery.

A dashboard email includes a link and a short text summary of accessible cards across all tabs. Choose CSV or Excel to attach up to 2,000 rows per chart, with an 8 MiB total attachment limit. Scheduled reports cover up to 20 charts. Set `DATAMOON_SLACK_WEBHOOK_URL` to an [incoming Slack webhook](https://api.slack.com/messaging/webhooks) to send summaries and links to its channel. Slack output uses the selected DataMoon account’s collection and data-source access. Choose an account whose data may be shared with that channel. Attachments are delivered by email. A query alert names a saved question, a numerical result column, a comparison, and a threshold. It checks up to 500 returned rows and sends when any meets the condition, stays quiet while it remains true, and re-arms after a check returns false. Scheduled runs query fresh data with saved defaults and check the recipient's permissions each time. Failed deliveries are retried, and an interrupted SMTP delivery can be retried after the mail server accepted it.

Set `DATAMOON_SMTP_URL`, `DATAMOON_MAIL_FROM`, and `DATAMOON_EMAIL_BASE_URL` for delivery and dashboard links. For local Compose testing, run `docker compose --profile mail up -d mailpit`, set SMTP to `smtp://mailpit:1025`, and open the Mailpit inbox at `http://127.0.0.1:8025`. Use `smtp://127.0.0.1:1025` for a DataMoon process running directly on the host.

## Run SQL in the background

In **SQL questions**, select **Run in background**. The job stays queued while you use other pages. Reopen **Background queries** in the SQL editor to load the result. Each user can have five pending jobs. Runs allow up to 90 seconds and results up to 1,000 rows and 5 MiB, subject to the source’s own limits. Results expire after 24 hours and remain subject to source and model permissions.

## Invite teammates and manage groups

Administrators can create a group in **Groups**, select its members, and grant access to collections and data sources. In **People**, create an invitation for a viewer or author and select their initial groups. With SMTP configured, select **Send invitation** to email the link. You can also copy the link and share it securely. The invitation list tracks SMTP acceptance or failure separately from account acceptance. Resending issues a new link and invalidates the previous one. The link expires after three days, is single-use, and can be replaced or revoked. Recipients choose their own passwords.

Users inherit access from all their groups and keep any direct permissions. Removing a group grant removes access only when no other group or direct grant still provides it. To run a dashboard card, the user needs access to both its collection and its data source.

## Run SQL transforms and refresh model snapshots

In **Admin → Data transforms**, choose a source and a SQL query or saved model. Preview its output, then select **Save and run**. Leave the interval empty for manual runs, or set a refresh interval in minutes. Inspect recent attempts in **Jobs**. Select **Query output** to open the materialized table in the regular SQL editor and build a dashboard card from it.

The destination is the managed PostgreSQL database used by **CSV uploads**. Access to that source includes its transform output tables, so review its source grants before saving. Refreshes replace the full output atomically and retain the previous table if the query or write fails. Each snapshot is bounded to 10,000 rows and the connector's export byte limit. A truncated result is rejected. SQL runs with the original source's read-only credentials. Transform snapshots are separate tables, and existing model references keep querying live data.

For an incremental transform, choose **Incremental refresh** in a new SQL transform. The query must return a stable unique key and a nonnegative integer watermark that increases when a row changes. Use the named parameter with an inclusive comparison:

```sql
SELECT order_id, amount, change_id
FROM public.order_updates
WHERE ({{watermark}} IS NULL OR change_id >= {{watermark}})
```

DataMoon starts with a NULL checkpoint and then reads the checkpoint from the destination table. It inserts new keys and updates changed keys in one transaction. Repeating the checkpoint includes changes that share the latest watermark. An oversized or invalid batch leaves the destination as it was. Use a full refresh when you need to remove rows deleted at the source.

The connections form also supports **MariaDB** using the MySQL-compatible SQL editor, named parameters, catalog and dashboard execution.

## Roadmap

See the [DataMoon roadmap](docs/roadmap.md) for the competitive capability matrix and delivery phases.

## OpenRouter analytics chat

In **AI chat**, authors and admins can save their own OpenRouter API key and select a model that supports JSON responses. DataMoon encrypts the key using its existing instance encryption key. Select a source with synced metadata and choose **Answer from data**, **Draft a SQL query**, or **Build a dashboard**.

AI chat sends the prompt, recent conversation context for the selected source, and a limited catalog of its table and column names to OpenRouter. **Answer from data** runs a read-only query and shows its results in the chat. Enable the result-sharing checkbox to get a written answer based on a limited sample sent to OpenRouter. **Build a chart** runs a read-only query and lets you save its chart directly. The Outputs pane supports CSV and Excel downloads for executed queries. **Draft a SQL query** opens the generated SQL in the regular editor for review and execution. **Build a dashboard** previews up to three charts. Saving creates a dashboard tab in the collection you choose.

Admins can set individual access and per-user daily call quotas in **AI governance** and view today’s usage. Calls are counted before sending, including attempts that fail. A written answer can consume an additional call. Limits reset at midnight UTC. Existing accounts start with AI access and no configured quota.

## Reuse a saved query as a model

In **Saved questions**, select **Create model** on a parameter-free SQL question. The model saves its SQL in the same collection and on the same source. In the SQL editor, choose **Models** to insert a reference after `FROM` or `JOIN`, such as `{{model: 1}} AS model_1`. Filter and aggregate the model in SQL and save the result as a dashboard chart.

Consumers need access to the model collection and its source, including when a dashboard chart runs. Models read fresh data each time. The first version supports native SQL on PostgreSQL and MySQL.

## Monitor scheduled jobs

Administrators can open **Jobs** to see upcoming metadata syncs, dashboard emails, and query alerts and their most recent outcomes. **Recent runs** shows up to 100 completed attempts from the past 30 days with the trigger, outcome, finish time, and duration. History starts when this feature is installed. Schedule changes and email retries remain in **Email and alerts**.

## Dashboard query cache

Dashboard results are reused for 60 seconds per signed-in user and set of applied filters. Cards show when they use a cached result. **Refresh data** reruns the dashboard with the last applied filters, including any cross-filter. Query previews, downloads and Drill-through run directly against the database.

Set `DATAMOON_QUERY_CACHE_SECONDS` in the app environment or Compose `.env` to change the lifetime, or use `0` to disable the in-memory cache.

## Import a CSV as a table

In **Data sources → Upload CSV**, select a UTF-8 comma-separated file, choose a table name, and click **Import table**. The first row must contain unique column names. DataMoon infers numeric, date, and boolean columns from consistent values, keeps other columns as text, and imports empty fields as SQL NULL. Limits are 5 MiB, 50,000 rows, and 100 columns per file. Use a new name for a new import.

DataMoon opens **SQL questions** with a query against the imported table in the `uploads` schema. Run the query, use **Save as chart**, and choose **Add to dashboard**. Administrators can import files. Apply the normal source and collection grants when sharing a CSV dashboard. A grant to **CSV uploads** allows queries against the imported tables in that source.

Docker Compose provisions a separate PostgreSQL database for uploads. Outside Compose, provision a dedicated database and an `uploads` schema with separate writer and read-only logins. See [the Compose initialization SQL](db/csv-init.sql) for the required grants. Set `DATAMOON_CSV_WRITER_URL` and `DATAMOON_CSV_READER_URL` for the app process.

## Sync database metadata

DataMoon refreshes the table and column catalog for PostgreSQL and MySQL every 15 minutes by default. In **Data sources**, use **Sync now** for an immediate scan and **Catalog** to inspect the synchronized tables and columns. The connection card shows the last successful sync, last catalog change, and next scheduled attempt. A failed scan keeps the previous catalog.

Set `DATAMOON_METADATA_SYNC_SECONDS` to an integer from 5 through 86400 to change the interval. For Docker Compose, set it in `.env` and recreate the app service.

## Manage database connections

Open **Data sources** as an administrator. **Retest** checks the saved credentials and catalog. **Edit → Test and save** checks the new settings before applying them. Select **Replace saved password** when rotating credentials. Existing questions and access grants stay attached to the connection.

**Remove** opens a review that lists dependent SQL and visual charts by collection, including saved charts outside dashboards. DataMoon blocks removal while any saved chart still uses the connection. For an unused connection, the confirmation removes its workspace entry and source grants. The PostgreSQL database stays intact.

## Build a visual question

1. Open **Visual builder**. Choose **Sample orders** and **public.orders**.
2. Set **Group by** to `ordered_at` and **Date grouping** to **Month**.
3. Set **Aggregation** to **Sum** and **Numeric column** to `amount`.
4. Add a filter for `category` **Equals** `Software`. Keep **Dashboard date column** set to `ordered_at`.
5. Run the visual query, choose a chart type, name it, save it, and select **Add to dashboard**.
6. Apply **2026-03-01** through **2026-04-30**. The visual question should show **2,350** in March and **1,960** in April. The original SQL card should still show **3,800** and **3,580**.

The builder combines its row filters with AND. Use **Join a table** to add one table from the same PostgreSQL source, then choose matching columns and a left or inner join. Dashboard date filters apply only to visual questions with a date column binding and SQL questions that use date parameters. KPI cards display a value when the query returns a single row.

To try a join with the demo, select `public.orders` and join `public.order_categories` on `category`. Group by **Joined table · team** and sum **Base table · amount**. If your demo volume predates this feature, load the additional lookup table once with:

```sh
docker compose exec -T demo-db psql -v ON_ERROR_STOP=1 -U postgres -d demo < db/demo-joins.sql
```

For your own data, provision a read-only PostgreSQL user with access to the intended schemas and objects. Keep TLS verification enabled for remote sources. When using Docker, enter a hostname reachable from the app container.

## Build a visual question in multiple stages

1. Group `public.orders` by `ordered_at` (Month) and sum `amount`.
2. Select **Add stage** and keep **Filter output**. Set **Value** to **Greater than** `4000`.
3. Add another stage, select **Group and summarize**, group by **Group** (Year), and sum **Value**.
4. Preview each stage to inspect its rows. With unfiltered demo orders, the second stage keeps May and June 2026, and the final stage returns **10,220**. Run the full query, save its chart, and add it to the dashboard.

Each new stage receives the previous stage’s **Group** and **Value** columns. The first stage’s sort and row limit apply before the later stages run. Dashboard date and category bindings filter source rows before grouping. Drill-through on a staged chart shows matching rows from the preceding stage.

To derive a numeric column, add a **Custom expression** stage. Give the column a name such as `revenue_thousands` and divide **Value** by **Number** `1000`. In the next stage, select that column to filter, group, or summarize it. Expressions support addition, subtraction, multiplication, and division of numeric outputs and constants. Division by zero returns an empty value.

## Download query and dashboard results

Use **Download CSV** or **Download Excel** below a SQL or visual query preview, alongside a saved question, or inside a dashboard card. Exports rerun the query using the filters last applied to the displayed results, including any active cross-filter. The download includes every result column in query order. It retains query-defined limits and is capped at 10,000 rows or 20 MiB of row data, whichever comes first. DataMoon displays a message if the file is truncated. Viewers can export accessible dashboard cards.

## Cross-filter dashboard cards

1. Open **Edit dashboard**. On a bar or line chart, choose a target under **Cross-filter for …**. The chart's X-axis values must match the target filter's values.
2. Exit editing and select a bar or point. DataMoon applies its value to other cards bound to that filter, including cards on other tabs. The originating chart keeps its current results.
3. Select the same point again or use **Clear cross-filter** to return to the dashboard's other active filters. For a visual chart with Drill-through, **Inspect underlying rows** switches its points to row inspection.

## Link dashboard filters

1. Save a SQL card with a named **Text** parameter bound to **Named dashboard filter**, then add it to the dashboard. For example, use `({{subcategory}} IS NULL OR subcategory = {{subcategory}})`.
2. Open **Linked filters**, choose **Category** (or another named text filter) as the parent, and choose your named text filter as the dependent.
3. Pick a PostgreSQL lookup source and table with two text columns. Map the parent and dependent columns and click **Save link**.
4. Choose a parent value. The dashboard lists only matching dependent values and clears the previous dependent selection when the parent changes. Click **Apply filters** to run the cards.

The demo lookup `public.order_categories` maps `category` to `team` and can be used to try the same workflow. A parent can control more than one dependent filter. Viewers need access to the lookup source and the dashboard collection.

## Arrange and filter a dashboard

- Use **Add tab** to create a section within a dashboard. Existing cards open in **Overview**.
- To move a card, open **Edit dashboard**, pick its destination in **Tab for …**, and click **Save layout**. You can switch tabs before saving to review the draft. Dashboard filters and permissions apply across its tabs.

- As an admin or author, open **Edit dashboard**. Drag a card by its top handle to reorder it, or use its move arrows. Drag its bottom-right corner to resize it, or use the width and height controls. Click **Save layout** to make the arrangement available to everyone with access.
- To bind an existing card, open **Category binding** while editing. For a visual question, choose a text column such as `category`. For a SQL question, add a predicate such as `AND ($3::text IS NULL OR category = $3::text)` before `GROUP BY`, then click **Save category binding**. SQL uses `$1` for the start date, `$2` for the end date, and `$3` for the category.
- Enter an exact value such as **Software** in the dashboard's **Category** field and click **Apply filters**. An empty field clears the category filter. Cards without a binding still run with their existing filters.

## Choose a visualization

Run a SQL or visual question, then choose a chart in **Chart type**. Use **More charts** for the extended gallery. The selected type and its field settings stay with the saved question.

| Chart | Result fields |
| --- | --- |
| Line, Area, Bar, Trend, Row, Waterfall, Pie, Treemap, Funnel | Category and numeric value |
| Combo | Category, bar value, and line value |
| Scatter | Numeric X and Y |
| Map | Longitude and latitude in degrees |
| Box Plot | Group and numeric observations |
| Number, Gauge, Progress | One result row with a numeric value. Gauge and Progress also have a target. |
| Pivot Table | Row group, column group, and numeric value. Matching cells are summed. |
| Sankey | Source node, destination node, and positive flow weight. |
| Table, Detail | Any result fields. Detail shows one row at a time. |

Use the SQL editor when a chart requires three result fields. SQL questions control the display sequence with `ORDER BY`, including for Trend, Waterfall, and Funnel.

## See the rows behind a chart point

On a saved visual bar or line chart, select a bar or dot to view the rows that contributed to that value. The detail uses the card's applied dashboard filters, its question filters, and its joins. It shows up to 500 rows. Admins and authors with the required collection and source access can open details. Native SQL cards and viewer accounts display chart results without opening underlying rows.

## Develop without Docker

Use Node.js 24 and PostgreSQL. Create a workspace database, set `APP_DATABASE_URL` to its connection URL, and set `DATAMOON_KEY` to a persistent 64-character hexadecimal key. To enable the demo, load `db/demo.sql` and then `db/demo-joins.sql` once into a separate database named `demo` as a role with permission to create roles and tables. Set `DEMO_DB_HOST` and `DEMO_DB_PORT` when the demo lives outside localhost:5432.

```sh
npm ci
npm test
npm run build
npm start
```

The API serves the built Vite app. Workspace records live in the application database, and charts run against the connected source through a read-only transaction. Each result preview or chart is limited to 500 rows.


## Development and release

Run `scripts/compose-smoke.sh` after installing the Node dependencies to verify a fresh Compose workspace, dashboard persistence, and workspace backup restoration. See the [architecture overview](docs/architecture.md), [operator guide](docs/operations.md), [release procedure](docs/releasing.md), and [v0.1.0 verification record](docs/verification-v0.1.0.md).

DataMoon is licensed under [Apache-2.0](LICENSE). See the [BoardUI MIT notice](LICENSES/BoardUI-MIT.txt) for vendored components.

Run `npm run test:integration` after building, with `APP_DATABASE_URL` set and the demo database accessible at localhost on `DEMO_DB_PORT`. The test uses an isolated PostgreSQL schema and removes it when finished.
