import { createPasswordRecord, createSession, hashToken, jsonResponse, setSessionCookie, csrfFailure } from "../../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  let phase = "csrf";
  const csrf = csrfFailure(request);
  if (csrf) return csrf;

  try {
    phase = "parse_request";
    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        password.length < 12 || password.length > 1024) {
      return jsonResponse({ error: "invalid_setup_data" }, 400);
    }

    // First setup is limited by the existing administrator allowlist, one-time
    // D1 insertion, and per-IP throttling. No bootstrap secret is required.
    phase = "read_rate_limit";
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const attemptKey = await hashToken("first-setup|" + ip);
    const now = Date.now();
    const attempt = await env.BLOG_DB.prepare(
      "SELECT window_started_at,failed_attempts,blocked_until FROM blog_auth_attempts WHERE attempt_key=?"
    ).bind(attemptKey).first();

    if (attempt?.blocked_until && Date.parse(attempt.blocked_until) > now) {
      return jsonResponse({ error: "too_many_attempts" }, 429, {
        "Retry-After": String(Math.max(1, Math.ceil((Date.parse(attempt.blocked_until) - now) / 1000)))
      });
    }

    phase = "hash_password";
    const record = await createPasswordRecord(password);
    const timestamp = new Date(now).toISOString();
    phase = "insert_credential";
    const inserted = await env.BLOG_DB.prepare(
      "INSERT INTO blog_admin_credentials (user_id,email,password_hash,password_salt,password_iterations,password_algorithm,created_at,updated_at) " +
      "SELECT a.user_id,a.email,?,?,?,'PBKDF2-SHA256',?,? FROM blog_admins a " +
      "WHERE lower(a.email)=? AND NOT EXISTS (SELECT 1 FROM blog_admin_credentials)"
    ).bind(record.password_hash, record.password_salt, record.password_iterations, timestamp, timestamp, email).run();

    if (!inserted.meta?.changes) {
      phase = "check_existing_credential";
      const configured = await env.BLOG_DB.prepare(
        "SELECT 1 AS configured FROM blog_admin_credentials LIMIT 1"
      ).first();

      if (configured) return jsonResponse({ error: "setup_already_completed" }, 409);

      phase = "record_failed_attempt";
      const start = attempt?.window_started_at && now - Date.parse(attempt.window_started_at) < 900000
        ? attempt.window_started_at
        : timestamp;
      const count = start === attempt?.window_started_at ? Number(attempt.failed_attempts || 0) + 1 : 1;
      const blockedUntil = count >= 5 ? new Date(now + 900000).toISOString() : null;

      await env.BLOG_DB.prepare(
        "INSERT INTO blog_auth_attempts (attempt_key,window_started_at,failed_attempts,blocked_until,updated_at) VALUES (?,?,?,?,?) " +
        "ON CONFLICT(attempt_key) DO UPDATE SET window_started_at=excluded.window_started_at,failed_attempts=excluded.failed_attempts,blocked_until=excluded.blocked_until,updated_at=excluded.updated_at"
      ).bind(attemptKey, start, count, blockedUntil, timestamp).run();

      return jsonResponse({ error: blockedUntil ? "too_many_attempts" : "setup_not_authorized" }, blockedUntil ? 429 : 403,
        blockedUntil ? { "Retry-After": "900" } : {});
    }

    phase = "clear_rate_limit";
    await env.BLOG_DB.prepare("DELETE FROM blog_auth_attempts WHERE attempt_key=?").bind(attemptKey).run();
    phase = "load_admin";
    const admin = await env.BLOG_DB.prepare(
      "SELECT user_id FROM blog_admin_credentials WHERE email=? LIMIT 1"
    ).bind(email).first();
    phase = "create_session";
    const session = await createSession(env, admin.user_id);
    return jsonResponse({ authenticated: true }, 201, { "Set-Cookie": setSessionCookie(session) });
  } catch (error) {
    const failedPhase = error?.phase || phase;
    const errorType = error?.causeName || error?.name || "UnknownError";
    console.error("[admin-setup] failed", { phase: failedPhase, errorType });
    return jsonResponse({ error: "setup_failed", phase: failedPhase, reason: ["OperationError", "NotSupportedError", "InvalidAccessError", "TypeError", "QuotaExceededError"].includes(errorType) ? errorType : "CryptoError" }, 503);
  }
}
