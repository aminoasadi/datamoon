import { problem, requireAccess, requireRole } from "./access.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };

export function registerGlossary(app, db, post) {
  app.get("/api/glossary/:collectionId", { schema: { params: { type: "object", required: ["collectionId"],
    properties: { collectionId: id } } } }, async req => {
    const { collectionId } = req.params;
    await requireAccess(db, req.user, "collection", collectionId);
    const { rows } = await db.query(`SELECT t.id, t.name, t.definition, t.synonyms, u.display_name AS owner,
      ($2::boolean OR COALESCE(t.owner_id = $3, false)) AS editable
      FROM glossary_terms t LEFT JOIN users u ON u.id = t.owner_id WHERE t.collection_id = $1
      ORDER BY lower(t.name), t.id`, [collectionId, req.user.role === "admin", req.user.id]);
    return rows;
  });

  post("/api/glossary/save", {
    collectionId: id, termId: { ...id, nullable: true, default: null },
    name: { type: "string", maxLength: 100 }, definition: { type: "string", maxLength: 3000 },
    synonyms: { type: "array", maxItems: 20, items: { type: "string", maxLength: 100 }, default: [] },
  }, async req => {
    requireRole(req, "author");
    const { collectionId, termId } = req.body;
    await requireAccess(db, req.user, "collection", collectionId);
    const name = req.body.name.trim();
    const definition = req.body.definition.trim();
    const aliases = new Map();
    for (const part of req.body.synonyms) {
      const word = part.trim();
      if (word && word.toLowerCase() !== name.toLowerCase()) aliases.set(word.toLowerCase(), word);
    }
    const synonyms = [...aliases.values()];
    if (!name || !definition) throw problem(400, "Enter a term and a definition.");
    try {
      const { rows: [term] } = termId
        ? await db.query(`UPDATE glossary_terms SET name = $1, definition = $2, synonyms = $3
          WHERE id = $4 AND collection_id = $5 AND ($6::boolean OR owner_id = $7) RETURNING id`,
        [name, definition, synonyms, termId, collectionId, req.user.role === "admin", req.user.id])
        : await db.query(`INSERT INTO glossary_terms(collection_id, owner_id, name, definition, synonyms)
          VALUES ($1, $2, $3, $4, $5) RETURNING id`, [collectionId, req.user.id, name, definition, synonyms]);
      if (!term) throw problem(404, "Editable term not found.");
      return term;
    } catch (error) {
      if (error.code === "23505") throw problem(409, "This collection already has a term with that name.");
      throw error;
    }
  });

  post("/api/glossary/remove", { collectionId: id, termId: id }, async req => {
    requireRole(req, "author");
    const { collectionId, termId } = req.body;
    await requireAccess(db, req.user, "collection", collectionId);
    const result = await db.query(`DELETE FROM glossary_terms WHERE id = $1 AND collection_id = $2
      AND ($3::boolean OR owner_id = $4)`, [termId, collectionId, req.user.role === "admin", req.user.id]);
    if (!result.rowCount) throw problem(404, "Editable term not found.");
    return { ok: true };
  });
}
