import { requireBlogAdmin } from "../../../../_lib/auth.js";

const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env, params }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  const article = await env.BLOG_DB.prepare("SELECT * FROM blog_news_articles WHERE id = ? LIMIT 1").bind(params.id).first();
  return article ? json({ article }) : json({ error: "not_found" }, 404);
}

export async function onRequestPut({ request, env, params }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const body = await request.json();
    const before = await env.BLOG_DB.prepare("SELECT * FROM blog_news_articles WHERE id = ? LIMIT 1").bind(params.id).first();
    if (!before) return json({ error: "not_found" }, 404);
    const required = ["title","slug","news_date","category","source_name","source_url","summary","content"];
    if (required.some((key) => typeof body[key] !== "string" || !body[key].trim())) return json({ error: "missing_required_fields" }, 400);
    if (!/^https:\/\//i.test(body.source_url)) return json({ error: "https_source_required" }, 400);
    const now = new Date().toISOString();
    const status = body.status === "published" ? "published" : "draft";
    const publishedAt = status === "published" ? (before.published_at || body.published_at || now) : null;
    const keywords = JSON.stringify(Array.isArray(body.keywords) ? body.keywords : []);
    const featured = body.is_featured ? 1 : 0;
    const after = {
      ...before, title: body.title.trim(), slug: body.slug.trim(), news_date: body.news_date,
      category: body.category.trim(), source_name: body.source_name.trim(), source_url: body.source_url.trim(),
      summary: body.summary.trim(), content: body.content, content_type: body.content_type || "article",
      keywords, is_featured: featured, status, published_at: publishedAt, updated_at: now
    };
    const action = before.status !== "published" && status === "published" ? "publish"
      : before.status === "published" && status !== "published" ? "unpublish" : "update";
    await env.BLOG_DB.batch([
      env.BLOG_DB.prepare(
        "UPDATE blog_news_articles SET content_type=?,title=?,slug=?,news_date=?,category=?,source_name=?,source_url=?,summary=?,content=?,keywords=?,status=?,is_featured=?,published_at=?,updated_at=? WHERE id=?"
      ).bind(after.content_type, after.title, after.slug, after.news_date, after.category, after.source_name, after.source_url, after.summary, after.content, keywords, status, featured, publishedAt, now, params.id),
      env.BLOG_DB.prepare(
        "INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,before_data,after_data,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
      ).bind(auth.user.id, auth.admin.display_name || auth.admin.email, action, "news", params.id, after.title, JSON.stringify(before), JSON.stringify(after), crypto.randomUUID(), now)
    ]);
    return json({ id: params.id, status, published_at: publishedAt });
  } catch (error) {
    const message = String(error?.message || "");
    return json({ error: message.includes("UNIQUE") ? "slug_already_exists" : "news_update_failed" }, message.includes("UNIQUE") ? 409 : 500);
  }
}
