import { requireBlogAdmin } from "../../_lib/auth.js";

const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { "Cache-Control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const body = await request.json();
    const raw = typeof body.raw_content === "string" ? body.raw_content.trim() : "";
    const items = Array.isArray(body.items) ? body.items : [];
    const rejected = Number.isInteger(body.rejected_count) ? body.rejected_count : 0;
    if (!raw) return json({ error: "raw_content_required" }, 400);
    if (!items.length || items.length > 50) return json({ error: "items_must_be_between_1_and_50" }, 400);
    if (rejected < 0) return json({ error: "invalid_rejected_count" }, 400);
    const seen = new Set();
    for (const item of items) {
      if (!item || ["title","date","category","source","url","summary","detail","slug"].some(k => typeof item[k] !== "string" || !item[k].trim())) {
        return json({ error: "invalid_news_item" }, 400);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date) || !/^https:\/\//i.test(item.url)) {
        return json({ error: "invalid_date_or_source_url" }, 400);
      }
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)) return json({ error: "invalid_slug" }, 400);
      if (!["article","daily_briefing"].includes(item.content_type || "article")) return json({ error: "invalid_content_type" }, 400);
      if (seen.has(item.slug)) return json({ error: "duplicate_slug_in_batch" }, 400);
      seen.add(item.slug);
    }
    const batchId = crypto.randomUUID(), now = new Date().toISOString();
    const batchDate = items.map(x => x.date).sort()[0];
    const total = items.length + rejected;
    const statements = [
      env.BLOG_DB.prepare(
        "INSERT INTO blog_news_import_batches (id,batch_date,raw_content,total_count,accepted_count,duplicate_count,rejected_count,status,imported_by,created_at,updated_at) VALUES (?,?,?,?,0,0,?,'draft',?,?,?)"
      ).bind(batchId, batchDate, raw, total, rejected, auth.user.id, now, now)
    ];
    for (const item of items) {
      statements.push(env.BLOG_DB.prepare(
        "INSERT OR IGNORE INTO blog_news_articles (id,batch_id,content_type,title,slug,news_date,category,source_name,source_url,summary,content,keywords,status,is_featured,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'draft',0,?,?,?)"
      ).bind(
        crypto.randomUUID(), batchId, item.content_type || "article", item.title.trim(), item.slug,
        item.date, item.category.trim(), item.source.trim(), item.url.trim(), item.summary.trim(),
        item.detail.trim(), JSON.stringify(Array.isArray(item.keywords) ? item.keywords : []),
        auth.user.id, now, now
      ));
    }
    statements.push(env.BLOG_DB.prepare(
      "UPDATE blog_news_import_batches SET accepted_count=(SELECT COUNT(*) FROM blog_news_articles WHERE batch_id=?), duplicate_count=?-(SELECT COUNT(*) FROM blog_news_articles WHERE batch_id=?), status='completed', updated_at=? WHERE id=?"
    ).bind(batchId, items.length, batchId, now, batchId));
    statements.push(env.BLOG_DB.prepare(
      "INSERT INTO blog_audit_logs (actor_id,actor_label,action,entity_type,entity_id,summary,after_data,request_id,created_at) VALUES (?,?,?,?,?,?,json_object('batch_id',?,'total_count',?,'accepted_count',(SELECT accepted_count FROM blog_news_import_batches WHERE id=?),'duplicate_count',(SELECT duplicate_count FROM blog_news_import_batches WHERE id=?),'rejected_count',?,'status','completed'),?,?)"
    ).bind(auth.user.id, auth.admin.display_name || auth.admin.email, "create", "news_import_batch", batchId, "匯入新聞批次（" + items.length + " 則候選）", batchId, total, batchId, batchId, rejected, crypto.randomUUID(), now));
    statements.push(env.BLOG_DB.prepare(
      "SELECT id,total_count,accepted_count,duplicate_count,rejected_count,status FROM blog_news_import_batches WHERE id=?"
    ).bind(batchId));
    const result = await env.BLOG_DB.batch(statements);
    const summary = result[result.length - 1]?.results?.[0];
    if (!summary) throw new Error("batch_result_missing");
    return json({
      batch_id: summary.id,
      total_count: summary.total_count,
      inserted_count: summary.accepted_count,
      duplicate_count: summary.duplicate_count,
      rejected_count: summary.rejected_count,
      status: summary.status
    }, 201);
  } catch (error) {
    return json({ error: String(error?.message || "").includes("UNIQUE") ? "duplicate_data" : "news_import_failed" }, 500);
  }
}
