export async function onRequestGet({ env }) {
  try {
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
