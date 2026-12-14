import { createSession, hashToken, jsonResponse, setSessionCookie, verifyPassword, csrfFailure } from "../../_lib/auth.js";
export async function onRequestPost({request,env}) {
 const csrf=csrfFailure(request);if(csrf)return csrf;
 try {
  const body=await request.json(),email=String(body.email||"").trim().toLowerCase(),password=typeof body.password==="string"?body.password:"";
  if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!password||password.length>1024)return jsonResponse({error:"invalid_credentials"},400);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown",key=await hashToken(email+"|"+ip),now=Date.now();
  const attempt=await env.BLOG_DB.prepare("SELECT window_started_at,failed_attempts,blocked_until FROM blog_auth_attempts WHERE attempt_key=?").bind(key).first();
  if(attempt?.blocked_until&&Date.parse(attempt.blocked_until)>now)return jsonResponse({error:"too_many_attempts"},429,{"Retry-After":String(Math.max(1,Math.ceil((Date.parse(attempt.blocked_until)-now)/1000)))});
  const admin=await env.BLOG_DB.prepare("SELECT a.user_id,a.email,c.password_hash,c.password_salt,c.password_iterations FROM blog_admins a JOIN blog_admin_credentials c ON c.user_id=a.user_id WHERE lower(a.email)=? LIMIT 1").bind(email).first();
  const valid=admin&&await verifyPassword(password,admin);
  if(!valid){const start=attempt?.window_started_at&&now-Date.parse(attempt.window_started_at)<900000?attempt.window_started_at:new Date(now).toISOString();const count=start===attempt?.window_started_at?Number(attempt.failed_attempts||0)+1:1;const blocked=count>=5?new Date(now+900000).toISOString():null;await env.BLOG_DB.prepare("INSERT INTO blog_auth_attempts (attempt_key,window_started_at,failed_attempts,blocked_until,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(attempt_key) DO UPDATE SET window_started_at=excluded.window_started_at,failed_attempts=excluded.failed_attempts,blocked_until=excluded.blocked_until,updated_at=excluded.updated_at").bind(key,start,count,blocked,new Date(now).toISOString()).run();return jsonResponse({error:blocked?"too_many_attempts":"invalid_credentials"},blocked?429:401,blocked?{"Retry-After":"900"}:{});}
  await env.BLOG_DB.prepare("DELETE FROM blog_auth_attempts WHERE attempt_key=?").bind(key).run();
  const token=await createSession(env,admin.user_id);return jsonResponse({authenticated:true},200,{"Set-Cookie":setSessionCookie(token)});
 }catch{return jsonResponse({error:"login_unavailable"},503);}
}
