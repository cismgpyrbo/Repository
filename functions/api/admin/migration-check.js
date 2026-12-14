import { requireBlogAdmin } from "../../_lib/auth.js";

const TABLES = [
  "blog_admins","blog_categories","blog_tags","blog_news_import_batches","blog_media",
  "blog_posts","blog_post_tags","blog_news_articles","blog_site_settings","blog_audit_logs"
];
const BOOL_FIELDS = {
  blog_categories:["is_active"],
  blog_posts:["is_featured"],
  blog_news_articles:["is_featured"],
  blog_media:[],
  blog_site_settings:["is_public"]
};
const JSON_FIELDS = {
  blog_news_articles:["keywords"],
  blog_audit_logs:["before_data","after_data"]
};
const PRIMARY_KEYS = {
  blog_admins:["user_id"], blog_post_tags:["post_id","tag_id"], blog_site_settings:["setting_key"]
};
function parseJson(value) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}
function normalize(table, row) {
  const out = {};
  for (const [key, original] of Object.entries(row)) {
    let value = original;
    if ((JSON_FIELDS[table] || []).includes(key)) value = parseJson(value);
    if ((BOOL_FIELDS[table] || []).includes(key) && value !== null) value = value === true || value === 1;
    out[key] = canonical(value);
  }
  return out;
}
function keyFor(table, row) {
  const keys = PRIMARY_KEYS[table] || ["id"];
  return keys.map(key => String(row[key] ?? "")).join("::");
}
export async function onRequestGet({ request, env }) {
  const auth = await requireBlogAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const comparisons = await Promise.all(TABLES.map(async table => {
      const url = new URL("/rest/v1/" + table, env.SUPABASE_URL);
      url.searchParams.set("select", "*");
      if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("supabase_service_role_secret_missing");
      const [sourceResponse, targetResult] = await Promise.all([
        fetch(url, {
          headers: {
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
            Accept: "application/json",
            Prefer: "count=exact"
          }
        }),
        env.BLOG_DB.prepare("SELECT * FROM " + table).all()
      ]);
      if (!sourceResponse.ok) throw new Error("supabase_read_failed:" + table + ":" + sourceResponse.status);
      const sourceRows = await sourceResponse.json();
      const targetRows = targetResult.results || [];
      const source = new Map(sourceRows.map(row => [keyFor(table,row), normalize(table,row)]));
      const target = new Map(targetRows.map(row => [keyFor(table,row), normalize(table,row)]));
      const missing = [...source.keys()].filter(key => !target.has(key));
      const extra = [...target.keys()].filter(key => !source.has(key));
      const fieldDifferences = [];
      for (const [key, sourceRow] of source) {
        const targetRow = target.get(key);
        if (!targetRow) continue;
        const fields = new Set([...Object.keys(sourceRow), ...Object.keys(targetRow)]);
        for (const field of fields) {
          if (JSON.stringify(sourceRow[field]) !== JSON.stringify(targetRow[field])) {
            fieldDifferences.push({ key, field });
            if (fieldDifferences.length >= 20) break;
          }
        }
        if (fieldDifferences.length >= 20) break;
      }
      return {
        table,
        supabase_rows: sourceRows.length,
        d1_rows: targetRows.length,
        missing_in_d1: missing.length,
        extra_in_d1: extra.length,
        field_differences: fieldDifferences.length,
        examples: [
          ...missing.slice(0,3).map(key => ({ type:"missing_in_d1", key })),
          ...extra.slice(0,3).map(key => ({ type:"extra_in_d1", key })),
          ...fieldDifferences.slice(0,5).map(item => ({ type:"field_difference", ...item }))
        ]
      };
    }));
    const passed = comparisons.every(row =>
      row.supabase_rows === row.d1_rows &&
      row.missing_in_d1 === 0 &&
      row.extra_in_d1 === 0 &&
      row.field_differences === 0
    );
    return Response.json({
      status: passed ? "match" : "mismatch",
      checked_at: new Date().toISOString(),
      checked_by: auth.admin.display_name || auth.admin.email,
      read_only: true,
      source: "Supabase",
      target: "Cloudflare D1 preview",
      comparisons
    }, { headers: { "Cache-Control":"no-store" } });
  } catch (error) {
    return Response.json({
      error: "migration_check_failed",
      detail: String(error?.message || "unknown_error").slice(0,300)
    }, { status: 503, headers: { "Cache-Control":"no-store" } });
  }
}
