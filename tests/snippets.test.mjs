import assert from "node:assert/strict";
import { test } from "node:test";
import { snippetReferences } from "../apps/api/snippets.mjs";

test("picks SQL snippet references outside strings, identifiers, and comments", () => {
  const sql = String.raw`SELECT '{{snippet: literal}}', E'\'{{snippet: escaped}}',
    "{{snippet: identifier}}", $tag$ {{snippet: dollar}} $tag$, {{ snippet : amount }}
    -- {{snippet: comment}}
    /* outer /* nested */ {{snippet: block}} */
    FROM {{snippet: source}}`;
  const references = snippetReferences(sql);
  assert.deepEqual(references.map(reference => reference.name), ["amount", "source"]);
  assert.deepEqual(references.map(({ start, end }) => sql.slice(start, end)),
    ["{{ snippet : amount }}", "{{snippet: source}}"]);
});
