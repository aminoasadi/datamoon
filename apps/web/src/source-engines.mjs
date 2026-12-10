export const engines = [["postgres", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"]];
const labels = new Map(engines);
export const engineLabel = engine => labels.get(engine) ?? "PostgreSQL";
export const isPostgres = engine => !engine || engine === "postgres";
