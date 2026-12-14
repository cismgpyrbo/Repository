import { requireBlogAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const result = await env.BLOG_DB.prepare(
      "SELECT id,actor_id,actor_label,action,entity_type,entity_id,summary,before_data,after_data,request_id,created_at FROM blog_audit_logs ORDER BY created_at DESC LIMIT 1000"
    ).all();
    const logs = result.results || [];
    return Response.json({ logs, total: logs.length }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json({ error: "audit_read_failed" }, { status: 503 });
  }
}
