# Release procedure

1. Review the [release notes](release-v0.1.0.md), Apache-2.0 license, BoardUI notice, and README. Enable private vulnerability reporting on the public GitHub repository.
2. Run `npm ci`, `npm test`, and `scripts/compose-smoke.sh`. The smoke test uses fresh Compose volumes, tests PostgreSQL through saved dashboards and viewer permissions, restarts the app, and restores a workspace backup into a second database.
3. Push the reviewed commit to the target repository and push the matching version tag. The tag workflow verifies Compose, builds and pushes amd64 and arm64 images, smoke-tests the image pulled from GHCR on the runner, and creates a draft GitHub release.
4. Set the versioned GHCR package to public and test an anonymous pull from a clean Docker environment. Review the draft, confirm the image tag and source commit match, then publish the release.

Install a versioned image with `DATAMOON_IMAGE=ghcr.io/<owner>/<repo>:v0.1.0 docker compose up --pull always --no-build -d` from the tagged checkout after creating the encryption key.
