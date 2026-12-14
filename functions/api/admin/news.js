import { requireBlogAdmin } from "../../../_lib/auth.js";

const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const result = await env.BLOG_DB.prepare(
      "SELECT * FROM blog_news_articles ORDER BY news_date DESC, created_at DESC"
    ).all();
    return json({ articles: result.results || [] });
  } catch {
    return json({ error: "news_read_failed" }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const body = await request.json();
    const required = ["title","slug","news_date","category","source_name","source_url","summary","content"];
    if (required.some((key) => typeof body[key] !== "string" || !body[key].trim())) {
      return json({ error: "missing_required_fields" }, 400);
    }
    if (!/^https:\/\//i.test(body.source_url)) return json({ error: "https_source_required" }, 400);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const status = body.status === "published" ? "published" : "draft";
    const publishedAt = status === "published" ? (body.published_at || now) : null;
    const keywords = JSON.stringify(Array.isArray(body.keywords) ? body.keywords : []);
    const featured = body.is_featured ? 1 : 0;
    const after = {
      id, title: body.title.trim(), slug: body.slug.trim(), news_date: body.news_date,
      category: body.category.trim(), source_name: body.source_name.trim(), source_url: body.source_url.trim(),
      summary: body.summary.trim(), content: body.content, content_type: body.content_type || "article",
      keywords, is_featured: featured, status, published_at: publishedAt
    };
    await env.BLOG_DB.batch([
      env.BLOG_DB.prepare(
        "INSERT INTO blog_news_articles (id,content_type,title,slug,news_date,category,source_name,source_url,summary,content,keywords,status,is_featured,published_at,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(id, after.content_type, after.title, after.slug, after.news_date, after.category, after.source_name, after.source_url, after.summary, after.content, keywords, status, featured, publishedAt, auth.user.id, now, now),
      env.BLOG_DB.prepare(
        "INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,after_data,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)"
      ).bind(auth.user.id, auth.admin.display_name || auth.admin.email, status === "published" ? "publish" : "create", "news", id, after.title, JSON.stringify(after), crypto.randomUUID(), now)
    ]);
    return json({ id, status, published_at: publishedAt }, 201);
  } catch (error) {
    const message = String(error?.message || "");
    return json({ error: message.includes("UNIQUE") ? "slug_already_exists" : "news_create_failed" }, message.includes("UNIQUE") ? 409 : 500);
  }
}
