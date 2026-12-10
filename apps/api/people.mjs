import { mailEnabled, sendMail } from "./mail.mjs";
import { randomBytes } from "node:crypto";
import { lockPermissionChanges, permissionReviewFields, reviewPermissionChanges } from "./permissions.mjs";
import { problem, requireRole, transaction, shareableCollection, requireShareableCollections } from "./access.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const tokenSchema = { type: "string", pattern: "^[a-f0-9]{64}$" };

async function validateIds(client, table, ids, label) {
  if (!ids.length) return;
  const rows = await client.query(`SELECT id FROM ${table} WHERE id = ANY($1)`, [ids]);
  if (rows.rowCount !== ids.length) throw problem(400, `One or more selected ${label} no longer exist.`);
}

export function registerPeople(app, db, post, { emailSchema, passwordSchema, nameSchema, idList, digest,
  createUser, authenticate, signIn }) {
  const lookup = async (client, token, lock = false) => {
    const { rows: [invite] } = await client.query(`SELECT id, email, role FROM user_invitations
      WHERE token_hash = $1 AND expires_at > clock_timestamp() AND accepted_at IS NULL AND revoked_at IS NULL
      ${lock ? "FOR UPDATE" : ""}`, [digest(token)]);
    if (!invite) throw problem(410, "This invitation is no longer available. Ask your administrator for a new link.");
    return invite;
  };

  app.get("/api/admin/people", async req => {
    requireRole(req, "admin");
    const [users, invites, groups, collections, sources] = await Promise.all([
      db.query(`SELECT id, display_name AS name, email, role, can_upload_files AS "canUploadFiles", last_login_at AS "lastLogin",
        ARRAY(SELECT group_id FROM group_members WHERE user_id = users.id ORDER BY group_id) AS "groupIds"
        FROM users ORDER BY lower(display_name), id`),
      db.query(`SELECT id, email, role, expires_at AS "expiresAt",
        CASE WHEN accepted_at IS NOT NULL THEN 'Accepted' WHEN revoked_at IS NOT NULL THEN 'Revoked'
          WHEN expires_at <= now() THEN 'Expired' ELSE 'Pending' END AS status,
        accepted_at AS "acceptedAt", email_sent_at AS "emailSentAt", email_attempted_at AS "emailAttemptedAt",
        CASE WHEN email_status = 'Sending' AND email_attempted_at < now() - interval '2 minutes'
          THEN 'Unconfirmed' ELSE email_status END AS "emailStatus",
        ARRAY(SELECT group_id FROM invitation_groups WHERE invitation_id = user_invitations.id ORDER BY group_id) AS "groupIds"
        FROM user_invitations ORDER BY id DESC`),
      db.query(`SELECT g.id, g.name, g.revision,
        ARRAY(SELECT user_id FROM group_members WHERE group_id = g.id ORDER BY user_id) AS "userIds",
        ARRAY(SELECT collection_id FROM group_collection_access WHERE group_id = g.id ORDER BY collection_id) AS "collectionIds",
        ARRAY(SELECT source_id FROM group_source_access WHERE group_id = g.id ORDER BY source_id) AS "sourceIds"
        FROM access_groups g ORDER BY lower(g.name), g.id`),
      db.query(`SELECT id, name FROM collections c WHERE ${shareableCollection("c")} ORDER BY name, id`),
      db.query("SELECT id, name FROM sources ORDER BY name, id"),
    ]);
    return { invitationEmailEnabled: mailEnabled, users: users.rows, invites: invites.rows, groups: groups.rows, collections: collections.rows, sources: sources.rows };
  });

  post("/api/admin/people/upload-permission", { userId: id, allowed: { type: "boolean" } }, async req => {
    requireRole(req, "admin");
    const { userId, allowed } = req.body;
    const { rowCount } = await db.query("UPDATE users SET can_upload_files = $2 WHERE id = $1 AND role <> 'admin'", [userId, allowed]);
    if (!rowCount) throw problem(404, "Choose a non-admin account.");
    return { allowed };
  });

  post("/api/admin/groups", { groupId: { ...id, nullable: true, default: null }, revision: { ...id, nullable: true, default: null }, name: nameSchema,
    userIds: idList, collectionIds: idList, sourceIds: idList, ...permissionReviewFields }, async req => {
    requireRole(req, "admin");
    const { groupId, revision, userIds, collectionIds, sourceIds } = req.body;
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a group name.");
    return transaction(db, async client => {
      await lockPermissionChanges(client);
      await validateIds(client, "users", userIds, "users");
      await validateIds(client, "collections", collectionIds, "collections");
      await requireShareableCollections(client, collectionIds);
      await validateIds(client, "sources", sourceIds, "sources");
      if (groupId && !(await client.query("SELECT 1 FROM access_groups WHERE id = $1 AND revision = $2", [groupId, revision])).rowCount) {
        throw problem(409, "The group changed. Reload the Groups page before saving.");
      }
      const review = await reviewPermissionChanges(client, "group", req.body);
      if (review) return review;

      let savedId;
      if (groupId) {
        try {
          const updated = await client.query("UPDATE access_groups SET name = $2, revision = revision + 1 WHERE id = $1 AND revision = $3 RETURNING id", [groupId, name, revision]);
          savedId = updated.rows[0]?.id;
        } catch (error) {
          if (error.code === "23505") throw problem(409, "That group name is already in use.");
          throw error;
        }
        if (!savedId) throw problem(409, "The group changed. Reload the Groups page before saving.");
      } else {
        const created = await client.query("INSERT INTO access_groups(name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [name]);
        savedId = created.rows[0]?.id;
        if (!savedId) throw problem(409, "That group name is already in use.");
      }

      for (const [table, column, ids] of [
        ["group_members", "user_id", userIds], ["group_collection_access", "collection_id", collectionIds],
        ["group_source_access", "source_id", sourceIds],
      ]) {
        await client.query(`DELETE FROM ${table} WHERE group_id = $1`, [savedId]);
        await client.query(`INSERT INTO ${table}(group_id, ${column}) SELECT $1, unnest($2::integer[])`, [savedId, ids]);
      }
      return { id: savedId };
    });
  });

  post("/api/admin/invitations", { email: emailSchema, role: { enum: ["author", "viewer"] }, groupIds: idList,
    sendEmail: { type: "boolean", default: false } }, async req => {
    requireRole(req, "admin");
    const { role, groupIds, sendEmail } = req.body;
    const email = req.body.email.toLowerCase();
    if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(email)) {
      throw problem(400, "Enter a single email address.");
    }
    let emailLink;
    if (sendEmail) {
      if (!mailEnabled) throw problem(400, "Invitation email is unavailable until SMTP is configured.");
      emailLink = new URL("/", process.env.DATAMOON_EMAIL_BASE_URL || process.env.DATAMOON_PUBLIC_ORIGIN ||
        `http://127.0.0.1:${process.env.PORT ?? 4173}`);
      if (!["http:", "https:"].includes(emailLink.protocol) || emailLink.username || emailLink.password) {
        throw problem(400, "Configure a valid HTTP or HTTPS address for invitation emails.");
      }
    }
    const token = randomBytes(32).toString("hex");
    const tokenHash = digest(token);
    const invite = await transaction(db, async client => {
      await validateIds(client, "access_groups", groupIds, "groups");
      if ((await client.query("SELECT 1 FROM users WHERE email = $1", [email])).rowCount) {
        throw problem(409, "An account already uses that email.");
      }
      const { rows: [result] } = await client.query(`INSERT INTO user_invitations(email, role, token_hash, expires_at, email_status, email_attempted_at)
        VALUES ($1, $2, $3, now() + interval '3 days', CASE WHEN $4 THEN 'Sending' ELSE 'Not sent' END,
          CASE WHEN $4 THEN now() END)
        ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, token_hash = EXCLUDED.token_hash,
          expires_at = EXCLUDED.expires_at, revoked_at = NULL, email_status = EXCLUDED.email_status,
          email_attempted_at = EXCLUDED.email_attempted_at, email_sent_at = NULL
        WHERE user_invitations.accepted_at IS NULL
          AND (user_invitations.email_status <> 'Sending' OR user_invitations.email_attempted_at < now() - interval '2 minutes')
        RETURNING id, expires_at AS "expiresAt"`, [email, role, tokenHash, sendEmail]);
      if (!result) throw problem(409, "This invitation was accepted or an email is still being sent.");
      await client.query("DELETE FROM invitation_groups WHERE invitation_id = $1", [result.id]);
      await client.query("INSERT INTO invitation_groups SELECT $1, unnest($2::integer[])", [result.id, groupIds]);
      return result;
    });
    if (!emailLink) return { ...invite, token, emailStatus: "Not sent" };

    emailLink.hash = `invite=${token}`;
    let emailStatus = "Failed";
    try {
      const result = await sendMail({ to: email, subject: "You’re invited to DataMoon",
        text: ["You’ve been invited to join a DataMoon workspace.", "Open the link to choose your password:",
          emailLink.href, "This single-use link expires in 3 days. If you weren’t expecting this invitation, you can ignore this email."].join("\n\n") });
      if (result.accepted?.length) emailStatus = "SMTP accepted";
    } catch {
      // The invitation remains available for a manual link or another attempt.
    }
    await db.query(`UPDATE user_invitations SET email_status = $2,
      email_sent_at = CASE WHEN $2 = 'SMTP accepted' THEN now() END
      WHERE id = $1 AND token_hash = $3`, [invite.id, emailStatus, tokenHash]);
    return { ...invite, token, emailStatus };
  });

  post("/api/admin/invitations/revoke", { invitationId: id }, async req => {
    requireRole(req, "admin");
    const result = await db.query(`UPDATE user_invitations SET revoked_at = now()
      WHERE id = $1 AND accepted_at IS NULL`, [req.body.invitationId]);
    if (!result.rowCount) throw problem(404, "Pending invitation not found.");
    return { ok: true };
  });

  post("/api/invitations/info", { token: tokenSchema }, async req => {
    const { email, role } = await lookup(db, req.body.token);
    return { email, role };
  });

  post("/api/invitations/accept", { token: tokenSchema, name: nameSchema, password: passwordSchema }, async (req, reply) => {
    if (req.user) throw problem(409, "Sign out of your current account to accept an invitation.");
    const { token, name, password } = req.body;
    const user = await authenticate(() => transaction(db, async client => {
      const invite = await lookup(client, token, true);
      const account = await createUser(client, { name, email: invite.email, role: invite.role }, password);
      await lockPermissionChanges(client);
      await client.query(`SELECT g.id FROM access_groups g JOIN invitation_groups i ON i.group_id = g.id
        WHERE i.invitation_id = $1 ORDER BY g.id FOR UPDATE OF g`, [invite.id]);
      await client.query(`UPDATE access_groups SET revision = revision + 1
        WHERE id IN (SELECT group_id FROM invitation_groups WHERE invitation_id = $1)`, [invite.id]);
      await client.query(`INSERT INTO group_members(group_id, user_id) SELECT group_id, $2
        FROM invitation_groups WHERE invitation_id = $1`, [invite.id, account.id]);
      await client.query("UPDATE user_invitations SET accepted_at = now() WHERE id = $1", [invite.id]);
      return account;
    }));
    return signIn(reply, user);
  });
}
