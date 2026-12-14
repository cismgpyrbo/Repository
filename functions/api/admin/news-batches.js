import { requireBlogAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const result = await env.BLOG_DB.prepare(
      "SELECT id,batch_date,total_count,accepted_count,duplicate_count,rejected_count,status,created_at FROM blog_news_import_batches ORDER BY created_at DESC LIMIT 20"
    ).all();
    return Response.json({ batches: result.results || [] }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json({ error: "batch_read_failed" }, { status: 503 });
  }
}
