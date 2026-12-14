import { requireBlogAdmin } from "../../_lib/auth.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const slugOk = value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export async function onRequestGet({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const [categories,posts,tags,links,media] = await Promise.all([
      env.BLOG_DB.prepare("SELECT id,name,slug,is_active,sort_order FROM blog_categories ORDER BY sort_order").all(),
      env.BLOG_DB.prepare("SELECT id,title,slug,excerpt,content,category_id,cover_image_id,status,is_featured,seo_title,seo_description,published_at,author_id,created_at,updated_at FROM blog_posts ORDER BY updated_at DESC").all(),
      env.BLOG_DB.prepare("SELECT id,name,slug FROM blog_tags ORDER BY name").all(),
      env.BLOG_DB.prepare("SELECT post_id,tag_id FROM blog_post_tags").all(),
      env.BLOG_DB.prepare("SELECT id,storage_path,file_name,alt_text,status FROM blog_media WHERE status='active' ORDER BY created_at DESC").all()
    ]);
    return json({categories:categories.results||[],posts:posts.results||[],tags:tags.results||[],post_tags:links.results||[],media:media.results||[]});
  } catch { return json({error:"posts_read_failed"},503); }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const body = await request.json();
    if (!body.title?.trim() || !slugOk(body.slug) || !["draft","published","archived"].includes(body.status||"draft")) return json({error:"invalid_post"},400);
    const now = new Date().toISOString(), id = crypto.randomUUID(), status = body.status||"draft";
    const publishedAt = status === "published" ? (body.published_at || now) : (body.published_at || null);
    const post = {
      id,title:body.title.trim(),slug:body.slug,excerpt:body.excerpt||"",content:body.content||"",
      category_id:body.category_id||null,cover_image_id:body.cover_image_id||null,status,
      is_featured:body.is_featured?1:0,seo_title:body.seo_title||"",seo_description:body.seo_description||"",
      published_at:publishedAt,author_id:auth.user.id,created_at:now,updated_at:now
    };
    const statements = [env.BLOG_DB.prepare(
      "INSERT INTO blog_posts (id,category_id,title,slug,excerpt,content,cover_image_id,status,is_featured,seo_title,seo_description,published_at,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(post.id,post.category_id,post.title,post.slug,post.excerpt,post.content,post.cover_image_id,post.status,post.is_featured,post.seo_title,post.seo_description,post.published_at,post.author_id,now,now)];
    const tagNames=[...new Set((Array.isArray(body.tags)?body.tags:[]).map(x=>String(x).trim()).filter(Boolean))];
    const existing=await env.BLOG_DB.prepare("SELECT id,name FROM blog_tags").all();
    const known=new Map((existing.results||[]).map(t=>[t.name.toLowerCase(),t]));
    for (const [i,name] of tagNames.entries()) {
      let tag=known.get(name.toLowerCase());
      if(!tag){tag={id:crypto.randomUUID(),name,slug:"tag-"+crypto.randomUUID().slice(0,12)};statements.push(env.BLOG_DB.prepare("INSERT INTO blog_tags (id,name,slug,created_at) VALUES (?,?,?,?)").bind(tag.id,tag.name,tag.slug,now));known.set(name.toLowerCase(),tag);}
      statements.push(env.BLOG_DB.prepare("INSERT INTO blog_post_tags (post_id,tag_id,created_at) VALUES (?,?,?)").bind(id,tag.id,now));
    }
    statements.push(env.BLOG_DB.prepare("INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,after_data,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(auth.user.id,auth.admin.display_name||auth.admin.email,"create","post",id,post.title,JSON.stringify(post),crypto.randomUUID(),now));
    await env.BLOG_DB.batch(statements);
    return json({post},201);
  } catch(error){const m=String(error?.message||"");return json({error:m.includes("UNIQUE")?"slug_already_exists":"post_create_failed"},m.includes("UNIQUE")?409:500);}
}
