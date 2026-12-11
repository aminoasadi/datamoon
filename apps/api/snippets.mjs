import { problem, requireRole } from "./access.mjs";

import { namePattern, sqlReferences } from "./sql-references.mjs";

export function snippetReferences(sql, dialect) {
  return sqlReferences(sql, dialect).filter(({ kind }) => kind === "snippet");
}

function publicSnippet({ name, sql, description }) {
  return description ? { name, sql, description } : { name, sql };
}

export function registerSnippets(app, db, post) {
  app.get("/api/snippets", async req => {
    requireRole(req, "author");
    const { rows } = await db.query("SELECT name, sql, description FROM sql_snippets ORDER BY name");
    return rows.map(publicSnippet);
  });

  post("/api/snippets", {
    name: { type: "string", pattern: `^${namePattern}$` },
    sql: { type: "string", minLength: 1, maxLength: 10000 },
    description: { type: "string", maxLength: 500, default: "" },
    dialect: { type: "string", enum: ["postgres", "mysql", "clickhouse"], default: "postgres" },
  }, async req => {
    requireRole(req, "author");
    const { name, sql } = req.body;
    const fragment = sql.trim();
    if (!fragment) throw problem(400, "Enter SQL for the snippet.");
    if (sqlReferences(fragment, req.body.dialect).some(reference => reference.kind === "model")) {
      throw problem(400, "Insert model references directly into the SQL question.");
    }
    if (snippetReferences(fragment, req.body.dialect).length) throw problem(400, "Use snippets in queries. A snippet cannot reference another snippet.");
    const { rows } = await db.query(`INSERT INTO sql_snippets(name, sql, description) VALUES ($1, $2, $3)
      ON CONFLICT (name) DO NOTHING RETURNING name, sql, description`, [name, fragment, req.body.description.trim()]);
    if (!rows.length) throw problem(409, "A snippet with that name already exists.");
    return publicSnippet(rows[0]);
  });

  return async (sql, dialect) => {
    if (!sql.includes("{{")) return sql;
    const references = snippetReferences(sql, dialect);
    if (!references.length) return sql;
    if (references.length > 50) throw problem(400, "Use at most 50 snippet references in a query.");
    const { rows } = await db.query("SELECT name, sql FROM sql_snippets WHERE name = ANY($1)",
      [[...new Set(references.map(reference => reference.name))]]);
    const fragments = new Map(rows.map(row => [row.name, row.sql]));
    let expanded = "";
    let offset = 0;
    for (const { name, start, end } of references) {
      if (!fragments.has(name)) throw problem(400, `SQL snippet "${name}" was not found.`);
      expanded += sql.slice(offset, start) + "\n" + fragments.get(name) + "\n";
      offset = end;
    }
    expanded += sql.slice(offset);
    if (expanded.length > 50000) throw problem(400, "The expanded SQL query exceeds 50,000 characters.");
    return expanded;
  };
}
