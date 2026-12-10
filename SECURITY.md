# Security policy

For a security issue, use the repository's private vulnerability reporting form under **Security → Report a vulnerability** once it is enabled. Include the affected version, a minimal reproduction, and the expected and observed behavior. Keep credentials, private datasets, and vulnerability details out of public issues.

The first release targets a single self-hosted workspace. Complete first-admin setup before exposing an instance through HTTPS. Use separate, least-privilege PostgreSQL roles for analytics sources and back up the application database and its encryption key separately. See [operator notes](docs/operations.md).
