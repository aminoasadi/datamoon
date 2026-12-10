# Operating DataMoon

## Configuration

- `DATAMOON_KEY` is a persistent 32-byte encryption key encoded as 64 hex characters. Back it up separately and keep the original value across upgrades and restores.
- `APP_DATABASE_URL` configures the PostgreSQL application database for native installs. The Compose quickstart uses an internal workspace database.
- `DATAMOON_PORT` changes the loopback host port in Compose. `DATAMOON_IMAGE` selects a published image. `DATAMOON_PUBLIC_ORIGIN` selects the exact HTTPS origin behind a reverse proxy after local administrator setup.
- `DATAMOON_NODE_IMAGE` and `DATAMOON_POSTGRES_IMAGE` allow verified mirrors or pinned image references for the Compose base images. Defaults are the official Node 24 and PostgreSQL 17 images.
- `DEMO_DB_HOST` and `DEMO_DB_PORT` configure the optional synthetic data source.

Workspace state includes users, grants, questions, layouts, and encrypted connection settings. Your analytics data stays in PostgreSQL sources. Give DataMoon a dedicated PostgreSQL account with access to the intended objects, and enable certificate verification on remote connections.

## Back up and restore

Run this from the Compose checkout and keep the backup private.

```sh
umask 077
docker compose exec -T workspace-db pg_dump -U datamoon -d datamoon -Fc > workspace.dump
```

Keep your encryption key separately. To rehearse restoration into a separate database on the same workspace server:

```sh
docker compose exec -T workspace-db createdb -U datamoon datamoon_restore_check
docker compose exec -T workspace-db pg_restore -U datamoon -d datamoon_restore_check --exit-on-error < workspace.dump
```

For recovery, point a DataMoon instance at the restored database with the original encryption key, then confirm sign-in, one source retest, and a saved dashboard. Business-data backups are handled at the sources.

## Upgrade and troubleshoot

Back up first, stop the app, switch to the new tagged source or image, and start with the same workspace volume and key. Startup applies application schema changes. To roll back a schema change, restore the corresponding pre-upgrade backup before starting the older image.

Use `docker compose ps`, `docker compose logs app`, and `curl --fail http://127.0.0.1:4173/healthz` to check the local stack. If setup is unavailable, check the loopback port and public-origin settings. If a database connection fails, retest the credentials from **Data sources** and check that its host is reachable from the app container.

## Organizational sign-in and session management

Configure `DATAMOON_OIDC_ISSUER`, `DATAMOON_OIDC_CLIENT_ID`, and
`DATAMOON_OIDC_CLIENT_SECRET` for a confidential OpenID Connect client with
authorization code, PKCE (S256), and `client_secret_basic`. Register the exact
callback shown in **Admin → Authentication**. Its path is
`/api/auth/oidc/callback`. The issuer must use HTTPS outside loopback development.

In **Admin → Authentication**, bind the provider's stable subject to an existing
author or viewer. The provider must send the account's verified email in the ID
token. Users retain their existing DataMoon roles and group memberships. Removing
or changing the binding revokes that account's existing organizational sessions.
Admins use local sign-in. In **Admin → Sessions**, admins can revoke an individual
session or all other sessions for an account.

## PostgreSQL row and column access

Create a dedicated PostgreSQL login with the minimum grants. Use row-level
security policies for row visibility and column-level SELECT grants for visible
columns. Create a DataMoon connection with **Use a scoped PostgreSQL role for row
and column access** enabled and grant the connection to the appropriate
groups. Use separate login roles and connection profiles for different access
policies. An account with access to several profiles can use each profile's
granted permissions. Scoped connections require a non-owner role without
privileged access or an RLS bypass. Their metadata and query results are read
under the source login's current database grants.

## Workspace AI controls

In **Admin → AI governance**, set the default OpenRouter model, allow or
disable personal model choices, and control query execution separately from
sharing result rows. Users can inherit the workspace model or choose their own
when permitted. When execution is disabled, the assistant can draft SQL.
Opening or running a draft in the regular SQL editor follows the workspace's
ordinary author permissions.

Select a collection to suggest prompts based on saved models. Suggestions
are limited to models in the selected data source and require permission to
both the source and collection. An attached reference model's SQL definition
is sent to OpenRouter only when the user submits the prompt with it attached.

## Collection snapshots

Admins can preview and download a version 1 JSON snapshot from **Admin →
Collection snapshots**. The file contains a single collection's definitions
and source identifiers for later mapping. Connection settings, user accounts,
and query results are excluded. Review SQL, parameter defaults and glossary
text before storing or sharing the file. Use the snapshot for review and
version control. Use **Import a collection** to upload a version 1 file, map each source to an
existing connection of the same engine, and validate before importing. The
import creates a new collection in one transaction. It remaps internal IDs
and reuses a same-name snippet only when the SQL matches. Validation checks
the bundle and its references. Query results depend on the mapped database
and are evaluated when the content is opened.

## Private Google Sheets in Simple mode

Create a Google OAuth web application, enable the Drive API, and set
`DATAMOON_GOOGLE_CLIENT_ID` and `DATAMOON_GOOGLE_CLIENT_SECRET` on the server.
Register `http://127.0.0.1:4173/api/guided/google-account/callback` for the
default local address. For deployments, register the configured HTTPS origin
with the same path. Add authorized test users in Google Cloud if the OAuth
consent screen is in testing.

In **Add dashboard → Google Sheets**, choose **Connect Google account**.
DataMoon requests the Drive read-only scope to list spreadsheets and export
the selected workbook. The access token stays in server memory for the active
session for at most an hour. Disconnecting removes that local connection.
Choose a spreadsheet and worksheet to import a copy into DataMoon.

Dashboards created through Google Sheets retain the workbook, worksheet, and
header-row selection. In Simple mode, **Refresh Google Sheets** reloads that
worksheet into the existing table and re-runs the dashboard with its applied
filters. Refresh requires the original column names and compatible values.
If they change, the previous data remains available. Private workbooks may
require reconnecting the Google account. Dashboards created before refresh
support need to be imported again to establish the connection.

Expand **Automatic refresh** on a Google Sheets dashboard to choose a
schedule. Private spreadsheets require separate Google OAuth consent for
offline refresh. The server encrypts the refresh credential per collection.
Pausing a schedule removes that credential from DataMoon. Use the dashboard's
schedule controls to see the next run and any failure. A failed refresh keeps
the last successful data.

For a dashboard built from an uploaded file in Simple mode, **Replace file**
accepts CSV, Excel, or tabular JSON. Preview the file before confirming.
Column order can change, but header names and the values used by the existing
column types must remain compatible. Replacement updates rows in place and
keeps the chart definitions and currently applied filters. Older guided
dashboards are eligible when their original upload can be identified uniquely.
