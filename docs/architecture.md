# DataMoon architecture

The React and BoardUI frontend builds with Vite. One Fastify process serves the UI and API. The application database holds accounts, source credentials, grants, questions, and dashboard state. The PostgreSQL connector opens a separate read-only transaction for analytics queries against each configured source.

```text
Browser → Fastify → application PostgreSQL
                  → PostgreSQL connector → analytics PostgreSQL
```

`apps/web` contains UI and BoardUI sources. `apps/api` owns sessions, authorization, migrations, and workspace routes. `packages/postgres` contains catalog discovery, SQL validation, visual-query compilation, and bounded result execution. `tests` covers query compilation and role-aware PostgreSQL workflows.

Saved visual questions store structured definitions. Native and visual execution share the server's source authorization and result contract. Dashboard reads apply both collection and source grants. Viewers receive chart results without the SQL text or connection settings.
