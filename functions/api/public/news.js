export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get("slug");
    if (slug) {
      const article = await env.BLOG_DB.prepare(
        "SELECT title,slug,news_date,category,source_name,source_url,summary,content,published_at FROM blog_news_articles WHERE slug = ? AND status = 'published' LIMIT 1"
      ).bind(slug).first();
      if (!article) return Response.json({ error: "not_found" }, { status: 404 });
      return Response.json({ article }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
    }
    const result = await env.BLOG_DB.prepare(
      "SELECT title,slug,news_date,category,source_name,summary,content_type,published_at FROM blog_news_articles WHERE status = 'published' ORDER BY news_date DESC, published_at DESC"
    ).all();
    return Response.json({ articles: result.results || [] }, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" }
    });
  } catch {
    return Response.json({ error: "public_news_unavailable" }, { status: 503 });
  }
}
