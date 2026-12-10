import { problem, requireAccess, requireRole, transaction } from "./access.mjs";

export const defaultAiModel = "openrouter/auto";
export const aiModelId = /^[\w.-]+\/[\w.:-]+$/;

const utcDay = "(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date";

export async function instanceAiPolicy(db, lock = false) {
  const { rows: [policy] } = await db.query(
    `SELECT enabled, share_rows AS "shareRows", default_model AS "defaultModel",
      allow_personal_models AS "allowPersonalModels", execute_queries AS "executeQueries",
      suggestions_collection_id AS "suggestionsCollectionId" FROM ai_instance_policy WHERE singleton` + (lock ? " FOR SHARE" : ""),
  );
  return policy;
}

export async function requireAiEnabled(db, userId, lock = false) {
  const instance = await instanceAiPolicy(db, lock);
  if (!instance.enabled) throw problem(403, "AI is disabled for this workspace.");
  const { rows: [policy] } = await db.query(
    "SELECT ai_enabled, ai_daily_limit FROM users WHERE id = $1" + (lock ? " FOR NO KEY UPDATE" : ""),
    [userId],
  );
  if (!policy?.ai_enabled) throw problem(403, "AI chat is disabled for this account.");
  return { ...policy, ...instance };
}

export function reserveAiCall(db, userId, sharesRows) {
  return transaction(db, async client => {
    const policy = await requireAiEnabled(client, userId, true);
    if (sharesRows && !policy.shareRows) throw problem(403, "Workspace policy blocks sharing query results with OpenRouter.");
    const result = await client.query(`INSERT INTO ai_daily_usage (user_id, day)
      VALUES ($1, ${utcDay})
      ON CONFLICT (user_id, day) DO UPDATE SET calls = ai_daily_usage.calls + 1
      WHERE $2::integer IS NULL OR ai_daily_usage.calls < $2`, [userId, policy.ai_daily_limit]);
    if (!result.rowCount) throw problem(429, "Your daily OpenRouter call limit has been reached. It resets at midnight UTC.");
    return policy;
  });
}

export function registerAiGovernance(app, db, post) {
  app.get("/api/ai/instance-policy", async req => {
    requireRole(req, "admin");
    return instanceAiPolicy(db);
  });

  app.post("/api/ai/instance-policy", { schema: { body: { type: "object", additionalProperties: false,
    required: ["enabled", "shareRows"], properties: {
    enabled: { type: "boolean" }, shareRows: { type: "boolean" },
    defaultModel: { type: "string", maxLength: 150 },
    allowPersonalModels: { type: "boolean" }, executeQueries: { type: "boolean" },
    suggestionsCollectionId: { type: ["integer", "null"], minimum: 1, maximum: 2147483647 },
  } } } }, async req => {
    requireRole(req, "admin");
    const { enabled, shareRows, defaultModel, allowPersonalModels, executeQueries, suggestionsCollectionId } = req.body;
    if (defaultModel !== undefined && !aiModelId.test(defaultModel)) throw problem(400, "Enter a valid OpenRouter model ID.");
    if (suggestionsCollectionId != null) await requireAccess(db, req.user, "collection", suggestionsCollectionId);
    await db.query(`UPDATE ai_instance_policy SET enabled = $1, share_rows = $2,
      default_model = COALESCE($3, default_model), allow_personal_models = COALESCE($4, allow_personal_models),
      execute_queries = COALESCE($5, execute_queries),
      suggestions_collection_id = CASE WHEN $6 THEN $7 ELSE suggestions_collection_id END WHERE singleton`,
    [enabled, shareRows, defaultModel, allowPersonalModels, executeQueries, suggestionsCollectionId !== undefined, suggestionsCollectionId]);
    return instanceAiPolicy(db);
  });

  app.get("/api/ai/governance", async req => {
    requireRole(req, "admin");
    const result = await db.query(`SELECT u.id, u.display_name AS name, u.email, u.role,
      u.ai_enabled AS enabled, u.ai_daily_limit AS "dailyLimit", COALESCE(usage.calls, 0) AS "usedToday"
      FROM users u LEFT JOIN ai_daily_usage usage ON usage.user_id = u.id AND usage.day = ${utcDay}
      WHERE u.role IN ('author', 'admin') ORDER BY u.display_name, u.id`);
    return result.rows;
  });
  post("/api/ai/governance", {
    userId: { type: "integer", minimum: 1, maximum: 2147483647 },
    enabled: { type: "boolean" },
    dailyLimit: { type: ["integer", "null"], minimum: 1, maximum: 100000 },
  }, async req => {
    requireRole(req, "admin");
    const { userId, enabled, dailyLimit } = req.body;
    const result = await db.query(`UPDATE users SET ai_enabled = $2, ai_daily_limit = $3
      WHERE id = $1 AND role IN ('author', 'admin')`, [userId, enabled, dailyLimit]);
    if (!result.rowCount) throw problem(404, "AI chat account not found.");
    return { enabled, dailyLimit };
  });
}
