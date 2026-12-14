export async function requireBlogAdmin(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return { response: Response.json({ error: "unauthorized" }, { status: 401 }) };
  }
  try {
    const userResponse = await fetch(env.SUPABASE_URL + "/auth/v1/user", {
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        Authorization: authorization
      }
    });
    if (!userResponse.ok) {
      return { response: Response.json({ error: "unauthorized" }, { status: 401 }) };
    }
    const user = await userResponse.json();
    const admin = await env.BLOG_DB.prepare(
      "SELECT user_id,email,display_name FROM blog_admins WHERE user_id = ? LIMIT 1"
    ).bind(user.id).first();
    if (!admin) {
      return { response: Response.json({ error: "forbidden" }, { status: 403 }) };
    }
    return { user, admin };
  } catch {
    return { response: Response.json({ error: "authentication_unavailable" }, { status: 503 }) };
  }
}
