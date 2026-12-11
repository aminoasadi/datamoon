import { problem } from "./access.mjs";

export const namePattern = "[a-z][a-z0-9_]{0,62}";
const templates = String.raw`\{\{\s*model\s*:\s*([1-9][0-9]{0,9})\s*\}\}|\{\{\s*snippet\s*:\s*(${namePattern})\s*\}\}|\{\{\s*(${namePattern})\s*\}\}`;
const word = String.raw`[a-zA-Z_\u0080-\uFFFF][a-zA-Z_0-9$\u0080-\uFFFF]*`;
const postgresTokens = String.raw`--[^\r\n]*|/\*|[eE]'(?:''|\\[\s\S]|[^'\\])*'|'(?:''|[^'])*'|"(?:""|[^"])*"|\$(?:[a-zA-Z_\u0080-\uFFFF][a-zA-Z_0-9\u0080-\uFFFF]*)?\$|${word}|${templates}|(\$[0-9]+)|['"]`;
const mysqlTokens = String.raw`--(?=\s|$)[^\r\n]*|#[^\r\n]*|/\*|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|\\[\s\S]|[^"\\])*"|` +
  "`(?:``|[^`])*`|" + String.raw`${word}|${templates}|(\?)|['"]` + "|`";

const clickhouseTokens = String.raw`--[^\r\n]*|#[^\r\n]*|/\*|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|\\[\s\S]|[^"\\])*"|` +
  "`(?:``|\\\\[\\s\\S]|[^`\\\\])*`|" + String.raw`${word}|${templates}|(\$[0-9]+|\?)|['"]` + "|`";

export const mysqlDialect = engine => engine === "mysql" || engine === "mariadb";

export function sqlReferences(sql, dialect = "postgres") {
  const tokens = new RegExp(mysqlDialect(dialect) ? mysqlTokens : dialect === "clickhouse" ? clickhouseTokens : postgresTokens, "g");
  const references = [];
  for (let match = tokens.exec(sql); match; match = tokens.exec(sql)) {
    const token = match[0];
    const end = match.index + token.length;
    if (token === "'" || token === '"' || token === "`") throw problem(400, "Close the quoted SQL text before continuing.");
    if (token === "/*") {
      if (mysqlDialect(dialect)) {
        if (sql[end] === "!" || sql.slice(end, end + 2).toUpperCase() === "M!") throw problem(400, "MySQL executable comments are unavailable in saved queries.");
        const close = sql.indexOf("*/", end);
        if (close === -1) throw problem(400, "Close the SQL block comment before continuing.");
        tokens.lastIndex = close + 2;
        continue;
      }
      const delimiters = /\/\*|\*\//g;
      delimiters.lastIndex = end;
      let depth = 1;
      while (depth) {
        const delimiter = delimiters.exec(sql);
        if (!delimiter) throw problem(400, "Close the SQL block comment before continuing.");
        depth += delimiter[0] === "/*" ? 1 : -1;
      }
      tokens.lastIndex = delimiters.lastIndex;
    } else if (token.startsWith("$") && !match[4]) {
      const close = sql.indexOf(token, end);
      if (close === -1) throw problem(400, "Close the dollar-quoted SQL text before continuing.");
      tokens.lastIndex = close + token.length;
    } else if (match[1] || match[2] || match[3] || match[4]) {
      const kind = match[1] ? "model" : match[2] ? "snippet" : match[3] ? "named" : "positional";
      references.push({ kind, name: match[1] ?? match[2] ?? match[3] ?? match[4], start: match.index, end });
    }
  }
  return references;
}
