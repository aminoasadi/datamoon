export const engines = [["postgres", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"], ["clickhouse", "ClickHouse"]];
const labels = new Map(engines);
export const engineLabel = engine => labels.get(engine) ?? "PostgreSQL";
export const isPostgres = engine => !engine || engine === "postgres";

export const sqlDialect = engine => engine === "clickhouse" ? "clickhouse" : isPostgres(engine) ? "postgres" : "mysql";
