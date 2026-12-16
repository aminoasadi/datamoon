import pg from "pg";
import {
  hostedUploadsEnabled, hostedUploadStorage, readerRole, uploadDatabase, writerRole,
} from "../apps/api/hosted-upload-storage.mjs";

if (hostedUploadsEnabled) {
  const { owner, provision, writer, reader } = hostedUploadStorage();
  const clientFor = url => new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
  const ownerClient = clientFor(owner);
  const uploadClient = clientFor(provision);
  try {
    await ownerClient.connect();
    await ownerClient.query("SELECT pg_advisory_lock(700413751)");
    const { rows: databases } = await ownerClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [uploadDatabase]);
    if (!databases.length) await ownerClient.query(`CREATE DATABASE ${uploadDatabase}`);
    for (const login of [writer, reader]) {
      const { rows } = await ownerClient.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [login.username]);
      if (!rows.length) {
        // Login names are constants and passwords are generated as lowercase hex.
        await ownerClient.query(`CREATE ROLE ${login.username} LOGIN PASSWORD '${login.password}'`);
      }
    }

    await uploadClient.connect();
    await uploadClient.query(`
      REVOKE ALL ON DATABASE ${uploadDatabase} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${uploadDatabase} TO ${writerRole}, ${readerRole};
      CREATE SCHEMA IF NOT EXISTS uploads;
      REVOKE ALL ON SCHEMA uploads FROM PUBLIC;
      GRANT USAGE, CREATE ON SCHEMA uploads TO ${writerRole};
      GRANT USAGE ON SCHEMA uploads TO ${readerRole};
    `);
    for (const login of [writer, reader]) {
      const client = clientFor(login);
      try {
        await client.connect();
        await client.query("SELECT 1");
      } finally {
        await client.end();
      }
    }
    console.log("Managed DataMoon upload storage is ready.");
  } catch (error) {
    console.error("Could not provision DataMoon upload storage.", error.code ?? error.name);
    process.exitCode = 1;
  } finally {
    await Promise.allSettled([ownerClient.end(), uploadClient.end()]);
  }
}
