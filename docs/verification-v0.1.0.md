# v0.1.0 release verification

The initial release candidate was verified on December 8, 2026 with Docker Engine 29.5.2 on Linux arm64, Docker Compose 5.7.0, Node 24, and PostgreSQL 17 in Compose. The scratch project used fresh app and demo volumes. Docker Hub's blob CDN rejected the download, so images were fetched through public mirrors and their manifests matched Docker Hub before running the default Compose configuration.

The automated flow verified first-admin setup, PostgreSQL connection and catalog access, author creation of SQL and visual charts, a shared date and category filter, layout persistence, and enforcement of viewer and author grants. It also checked connection edits, dependency-aware removal, app restart, and a workspace backup restored into a separate database. A clean Compose run in Chrome also verified first-admin setup, demo connection, saving SQL and visual charts, and filtering both to 2,350 in March and 1,960 in April. Native PostgreSQL 15 integration tests and the release lockfile npm advisory audit also passed.

GitHub Actions, the amd64 release image, and anonymous GHCR pulls are checked during the GitHub release procedure. See [releasing DataMoon](releasing.md).

## Public source candidate

Verified on December 10, 2026 from fresh Compose volumes with Docker Engine 29.5.2, Compose 5.7.0, and PostgreSQL 17.12. The application image built from the release lockfile. The smoke test exercised PostgreSQL, saved charts, dashboard filters, access permissions, and profile settings. Dashboard configuration and results persisted across an application restart, and the workspace backup restored successfully. The unit suite passed all 37 tests. A separate local PostgreSQL integration run verified private uploads and session revocation.

Gitleaks reported no findings in the candidate source or publication commit. Local environment files, database state, and working artwork are outside the public tree. The production dependency audit reported no high or critical findings and five moderate entries in the Excel export dependency chain.
