import { jsonResponse } from "../../_lib/auth.js";
export async function onRequestGet({env}) {
  const row=await env.BLOG_DB.prepare("SELECT 1 AS configured FROM blog_admin_credentials LIMIT 1").first();
  return jsonResponse({setup_required:!row});
}
