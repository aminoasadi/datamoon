import { problem, requireRole } from "./access.mjs";

export function questionErrorReason(error) {
  if (["57014", "ER_QUERY_TIMEOUT", "ETIMEDOUT"].includes(error.code)) return "Query timed out";
  if (["42P01", "42703", "ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR"].includes(error.code)) return "Table or column unavailable";
  if (["28P01", "ER_ACCESS_DENIED_ERROR", "42501", "ER_TABLEACCESS_DENIED_ERROR"].includes(error.code)) return "Database access denied";
  if (["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "PROTOCOL_CONNECTION_LOST"].includes(error.code)) return "Source connection unavailable";
  if (["42601", "ER_PARSE_ERROR"].includes(error.code)) return "SQL syntax error";
  return "Query could not be executed";
}

export async function recordQuestionHealth(db, questionId, checkedAt, error = null) {
  try {
    if (error && error.statusCode !== 403) {
      await db.query(`INSERT INTO question_health(question_id, checked_at, error_reason)
        SELECT id, $2, $3 FROM questions WHERE id = $1
        ON CONFLICT(question_id) DO UPDATE SET
          failure_count = question_health.failure_count + 1,
          error_reason = CASE WHEN EXCLUDED.checked_at >= question_health.checked_at THEN EXCLUDED.error_reason ELSE question_health.error_reason END,
          checked_at = GREATEST(EXCLUDED.checked_at, question_health.checked_at)`,
      [questionId, checkedAt, questionErrorReason(error)]);
    } else if (!error) {
      await db.query(`UPDATE question_health SET checked_at = $2, error_reason = NULL
        WHERE question_id = $1 AND checked_at <= $2`, [questionId, checkedAt]);
    }
  } catch {
    // Diagnostics should not affect the result returned by a saved question.
  }
}

export function registerQuestionHealth(app, db, post, run) {
  app.get("/api/admin/erroring-questions", async req => {
    requireRole(req, "admin");
    const { rows } = await db.query(`SELECT q.id, q.name, c.name AS collection, s.name AS source,
      h.checked_at AS "checkedAt", h.failure_count AS "failureCount", h.error_reason AS reason
      FROM question_health h JOIN questions q ON q.id = h.question_id
      JOIN collections c ON c.id = q.collection_id JOIN sources s ON s.id = q.source_id
      ORDER BY h.error_reason IS NULL, h.checked_at DESC, q.id`);
    return rows;
  });

  post("/api/admin/erroring-questions/retry", { questionId: { type: "integer", minimum: 1, maximum: 2147483647 } }, async req => {
    requireRole(req, "admin");
    const { questionId } = req.body;
    const { rows: [card] } = await db.query(`SELECT q.source_id AS "sourceId", q.sql, q.visual_query AS visual,
      q.sql_parameters AS parameters FROM questions q JOIN question_health h ON h.question_id = q.id WHERE q.id = $1`, [questionId]);
    if (!card) throw problem(404, "Tracked question not found.");
    try {
      await run(req.user, card.sourceId, card, null, null);
    } catch (error) {
      if (error.statusCode === 403) throw error;
      const reason = questionErrorReason(error);
      await recordQuestionHealth(db, questionId, new Date(), error);
      return { reason };
    }
    await recordQuestionHealth(db, questionId, new Date());
    return { reason: null };
  });
}
