import { requireBlogAdmin } from "../../../_lib/auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const slugOk=value=>typeof value==="string"&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export async function onRequestPut({request,env,params}){
  const auth=await requireBlogAdmin(request,env);if(auth.response)return auth.response;
  try{
    const body=await request.json(),before=await env.BLOG_DB.prepare("SELECT * FROM blog_posts WHERE id=?").bind(params.id).first();
    if(!before)return json({error:"not_found"},404);
    if(!body.title?.trim()||!slugOk(body.slug)||!["draft","published","archived"].includes(body.status||"draft"))return json({error:"invalid_post"},400);
    const now=new Date().toISOString(),status=body.status||"draft",publishedAt=status==="published"?(before.published_at||body.published_at||now):(before.published_at||null);
    const after={...before,title:body.title.trim(),slug:body.slug,excerpt:body.excerpt||"",content:body.content||"",category_id:body.category_id||null,cover_image_id:body.cover_image_id||null,status,is_featured:body.is_featured?1:0,seo_title:body.seo_title||"",seo_description:body.seo_description||"",published_at:publishedAt,updated_at:now};
    const statements=[env.BLOG_DB.prepare("UPDATE blog_posts SET category_id=?,title=?,slug=?,excerpt=?,content=?,cover_image_id=?,status=?,is_featured=?,seo_title=?,seo_description=?,published_at=?,updated_at=? WHERE id=?").bind(after.category_id,after.title,after.slug,after.excerpt,after.content,after.cover_image_id,after.status,after.is_featured,after.seo_title,after.seo_description,after.published_at,now,params.id)];
    const tagNames=[...new Set((Array.isArray(body.tags)?body.tags:[]).map(x=>String(x).trim()).filter(Boolean))],existing=await env.BLOG_DB.prepare("SELECT id,name FROM blog_tags").all(),known=new Map((existing.results||[]).map(t=>[t.name.toLowerCase(),t]));
    statements.push(env.BLOG_DB.prepare("DELETE FROM blog_post_tags WHERE post_id=?").bind(params.id));
    for(const name of tagNames){let tag=known.get(name.toLowerCase());if(!tag){tag={id:crypto.randomUUID(),name,slug:"tag-"+crypto.randomUUID().slice(0,12)};statements.push(env.BLOG_DB.prepare("INSERT INTO blog_tags (id,name,slug,created_at) VALUES (?,?,?,?)").bind(tag.id,tag.name,tag.slug,now));known.set(name.toLowerCase(),tag);}statements.push(env.BLOG_DB.prepare("INSERT INTO blog_post_tags (post_id,tag_id,created_at) VALUES (?,?,?)").bind(params.id,tag.id,now));}
    const action=before.status!=="published"&&status==="published"?"publish":before.status==="published"&&status!=="published"?"unpublish":"update";
    statements.push(env.BLOG_DB.prepare("INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,before_data,after_data,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(auth.user.id,auth.admin.display_name||auth.admin.email,action,"post",params.id,after.title,JSON.stringify(before),JSON.stringify(after),crypto.randomUUID(),now));
    await env.BLOG_DB.batch(statements);return json({post:after});
  }catch(error){const m=String(error?.message||"");return json({error:m.includes("UNIQUE")?"slug_already_exists":"post_update_failed"},m.includes("UNIQUE")?409:500);}
}

export async function onRequestDelete({request,env,params}){
  const auth=await requireBlogAdmin(request,env);if(auth.response)return auth.response;
  try{
    const before=await env.BLOG_DB.prepare("SELECT * FROM blog_posts WHERE id=?").bind(params.id).first();if(!before)return json({error:"not_found"},404);
    const now=new Date().toISOString();
    await env.BLOG_DB.batch([
      env.BLOG_DB.prepare("DELETE FROM blog_post_tags WHERE post_id=?").bind(params.id),
      env.BLOG_DB.prepare("DELETE FROM blog_posts WHERE id=?").bind(params.id),
      env.BLOG_DB.prepare("INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,before_data,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(auth.user.id,auth.admin.display_name||auth.admin.email,"delete","post",params.id,before.title,JSON.stringify(before),crypto.randomUUID(),now)
    ]);
    return json({deleted:true,id:params.id});
  }catch{return json({error:"post_delete_failed"},500);}
}
