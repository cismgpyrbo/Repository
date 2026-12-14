export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get("slug");
    if (slug) {
      const post = await env.BLOG_DB.prepare(
        "SELECT id,title,slug,excerpt,content,category_id,cover_image_id,published_at FROM blog_posts WHERE slug = ? AND status = 'published' AND published_at IS NOT NULL LIMIT 1"
      ).bind(slug).first();
      if (!post) return Response.json({ error: "not_found" }, { status: 404 });
      const [category, media, tags] = await Promise.all([
        post.category_id
          ? env.BLOG_DB.prepare("SELECT name FROM blog_categories WHERE id = ? AND is_active = 1").bind(post.category_id).first()
          : null,
        post.cover_image_id
          ? env.BLOG_DB.prepare("SELECT storage_path,alt_text FROM blog_media WHERE id = ? AND status = 'active'").bind(post.cover_image_id).first()
          : null,
        env.BLOG_DB.prepare(
          "SELECT t.id,t.name FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = ? ORDER BY t.name"
        ).bind(post.id).all()
      ]);
      return Response.json({ post, category, media, tags: tags?.results || [] }, {
        headers: { "Cache-Control": "public, max-age=60, s-maxage=300" }
      });
    }
    const [posts, categories, media] = await Promise.all([
      env.BLOG_DB.prepare(
        "SELECT id,title,slug,excerpt,category_id,cover_image_id,published_at,is_featured FROM blog_posts WHERE status = 'published' AND published_at IS NOT NULL ORDER BY published_at DESC"
      ).all(),
      env.BLOG_DB.prepare(
        "SELECT id,name,slug,description,sort_order FROM blog_categories WHERE is_active = 1 ORDER BY sort_order ASC"
      ).all(),
      env.BLOG_DB.prepare(
        "SELECT id,storage_path,file_name,mime_type,alt_text,caption FROM blog_media WHERE status = 'active'"
      ).all()
    ]);
    return Response.json({
      posts: posts.results || [],
      categories: categories.results || [],
      media: media.results || []
    }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch {
    return Response.json({ error: "public_posts_unavailable" }, { status: 503 });
  }
}
