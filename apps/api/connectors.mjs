import * as postgres from "@datamoon/postgres";
import * as mysql from "@datamoon/mysql";
import { problem } from "./access.mjs";

const connectors = { postgres, mysql, mariadb: mysql };
export const sourceEngine = { type: "string", enum: Object.keys(connectors) };

export function connectorFor(settings) {
  return connectors[settings.engine ?? "postgres"];
}

export function postgresConnector(settings) {
  const connector = connectorFor(settings);
  if (connector !== postgres) throw problem(400, "This feature requires a PostgreSQL connection. Use SQL questions for MySQL.");
  return connector;
}
