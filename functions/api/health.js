export async function onRequestGet({ env }) {
  try {
    await env.BLOG_DB.prepare("SELECT 1 AS ok").first();
    return Response.json(
      { ok: true, service: "shiguangzhi-api", database: "connected" },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json(
      { ok: false, service: "shiguangzhi-api", database: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
