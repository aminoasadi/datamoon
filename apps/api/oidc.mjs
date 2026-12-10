import * as oidc from "openid-client";
import { problem, requireRole, transaction } from "./access.mjs";

export function registerOidc(app, db, post, { secure, origin, signIn }) {
  const issuer = process.env.DATAMOON_OIDC_ISSUER ? new URL(process.env.DATAMOON_OIDC_ISSUER) : null;
  const clientId = process.env.DATAMOON_OIDC_CLIENT_ID;
  const secret = process.env.DATAMOON_OIDC_CLIENT_SECRET;
  if (!issuer || !clientId || !secret) return false;

  const insecure = issuer.protocol === "http:" && !secure && ["localhost", "127.0.0.1", "[::1]"].includes(issuer.hostname);
  if ((!insecure && issuer.protocol !== "https:") || issuer.username || issuer.password || issuer.search || issuer.hash) {
    throw new Error("Configure an HTTPS OIDC issuer, or use loopback HTTP for local tests.");
  }
  const callback = new URL("/api/auth/oidc/callback", origin);
  const stateCookie = (state, age) => `datamoon_oidc=${state}; Path=/api/auth/oidc/callback; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`;
  let configPromise;
  function config() {
    if (!configPromise) {
      configPromise = oidc.discovery(issuer, clientId, secret, oidc.ClientSecretBasic(secret), {
        execute: [...(insecure ? [oidc.allowInsecureRequests] : []), oidc.enableNonRepudiationChecks],
      }).catch(error => { configPromise = null; throw error; });
    }
    return configPromise;
  }

  app.get("/api/admin/oidc", async req => {
    requireRole(req, "admin");
    const { rows } = await db.query(`SELECT u.id, u.display_name AS name, u.email, u.role, i.subject
      FROM users u LEFT JOIN oidc_identities i ON i.user_id = u.id AND i.issuer = $1
      WHERE u.role <> 'admin' ORDER BY lower(u.display_name), u.id`, [issuer.href]);
    return { issuer: issuer.href, callback: callback.href, users: rows };
  });
  post("/api/admin/oidc", {
    userId: { type: "integer", minimum: 1, maximum: 2147483647 },
    subject: { type: "string", maxLength: 255 },
  }, async req => {
    requireRole(req, "admin");
    const { userId } = req.body;
    const subject = req.body.subject.trim();
    await transaction(db, async client => {
      if (!(await client.query("SELECT 1 FROM users WHERE id = $1 AND role <> 'admin' FOR UPDATE", [userId])).rowCount) {
        throw problem(404, "Choose a non-admin account.");
      }
      if (!subject) {
        await client.query("DELETE FROM oidc_identities WHERE user_id = $1 AND issuer = $2", [userId, issuer.href]);
      } else {
        try {
          await client.query(`INSERT INTO oidc_identities(user_id, issuer, subject) VALUES ($1, $2, $3)
            ON CONFLICT(user_id, issuer) DO UPDATE SET subject = EXCLUDED.subject`, [userId, issuer.href, subject]);
        } catch (error) {
          if (error.code === "23505") throw problem(409, "That provider identity is already assigned.");
          throw error;
        }
      }
      await client.query("DELETE FROM sessions WHERE user_id = $1 AND method = 'oidc'", [userId]);
    });
    return { subject };
  });

  app.get("/api/auth/oidc/start", async (req, reply) => {
    if (req.headers.host !== callback.host) return reply.redirect(new URL("/api/auth/oidc/start", callback).href);
    try {
      const provider = await config();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      const location = oidc.buildAuthorizationUrl(provider, {
        redirect_uri: callback.href, scope: "openid email", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
      });
      await db.query("DELETE FROM oidc_login_attempts WHERE expires_at <= now()");
      await db.query(`INSERT INTO oidc_login_attempts VALUES ($1, $2, $3, now() + interval '10 minutes')`, [state, nonce, verifier]);
      return reply.header("Set-Cookie", stateCookie(state, 600)).redirect(location.href);
    } catch {
      return reply.redirect("/?sso=failed");
    }
  });

  app.get("/api/auth/oidc/callback", async (req, reply) => {
    reply.header("Set-Cookie", stateCookie("", 0));
    const state = req.headers.cookie?.match(/(?:^|;\s*)datamoon_oidc=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
    if (req.headers.host !== callback.host || !state || req.query.state !== state) return reply.redirect("/?sso=failed");
    try {
      const { rows: [attempt] } = await db.query(`DELETE FROM oidc_login_attempts WHERE state = $1 AND expires_at > now()
        RETURNING nonce, verifier`, [state]);
      if (!attempt) return reply.redirect("/?sso=failed");
      const current = new URL(callback);
      current.search = new URL(req.url, callback).search;
      const tokens = await oidc.authorizationCodeGrant(await config(), current, {
        expectedState: state, expectedNonce: attempt.nonce, pkceCodeVerifier: attempt.verifier,
      });
      const claims = tokens.claims();
      if (claims?.email_verified !== true || typeof claims.email !== "string") return reply.redirect("/?sso=failed");
      const authenticated = await transaction(db, async client => {
        const { rows: [account] } = await client.query(`SELECT id, display_name AS name, email, role
          FROM users WHERE email = $1 AND role <> 'admin' FOR UPDATE`, [claims.email.toLowerCase()]);
        if (!account || !(await client.query(`SELECT 1 FROM oidc_identities
          WHERE user_id = $1 AND issuer = $2 AND subject = $3`, [account.id, issuer.href, claims.sub])).rowCount) return false;
        await signIn(reply, account, "oidc", client);
        return true;
      });
      if (!authenticated) return reply.redirect("/?sso=failed");
      return reply.redirect("/");
    } catch {
      return reply.redirect("/?sso=failed");
    }
  });
  return true;
}
