# Contributing to DataMoon

Open an issue for a bug or feature proposal. Include the DataMoon version, PostgreSQL version, expected result, and steps using synthetic data when possible. Keep connection credentials, private URLs, and real datasets out of issues and patches.

Use Node.js 24 and run `npm ci`, `npm test`, and `npm run build`. With Docker Compose available, run `scripts/compose-smoke.sh` to exercise a clean install against the synthetic orders database. The test uses its own Compose project and volumes.

Keep query changes covered by the PostgreSQL tests and reuse the BoardUI components for UI work. Changes that affect permissions should include both allowed and denied cases. Contributions to DataMoon are distributed under Apache-2.0. BoardUI-derived files retain their upstream MIT notice.
