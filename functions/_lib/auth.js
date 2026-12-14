const COOKIE = "__Host-blog_admin_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const ITERATIONS = 310000;
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const encoder = new TextEncoder();
function b64url(bytes) { let s=""; for (const b of bytes) s+=String.fromCharCode(b); return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
function fromB64url(value) { const s=value.replace(/-/g,"+").replace(/_/g,"/"); const b=atob(s+"=".repeat((4-s.length%4)%4)); return Uint8Array.from(b,c=>c.charCodeAt(0)); }
async function digest(value) { return new Uint8Array(await crypto.subtle.digest("SHA-256", typeof value==="string"?encoder.encode(value):value)); }
function hex(bytes) { return [...bytes].map(x=>x.toString(16).padStart(2,"0")).join(""); }
export function safeEqual(a,b) { if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0; }
export function randomToken(size=32) { return b64url(crypto.getRandomValues(new Uint8Array(size))); }
export async function hashToken(token) { return hex(await digest(token)); }
async function derive(password,salt,iterations) { const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);return new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},key,256)); }
export async function createPasswordRecord(password) {
  let phase = "generate_salt";
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    phase = "import_password_key";
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    phase = "derive_password_bits";
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
      key,
      256
    ));
    phase = "encode_password_hash";
    return {
      password_hash: b64url(bits),
      password_salt: b64url(salt),
      password_iterations: ITERATIONS
    };
  } catch (error) {
    const wrapped = new Error("password_hash_failed");
    wrapped.phase = phase;
    wrapped.causeName = error?.name || "UnknownError";
    throw wrapped;
  }
}
export async function verifyPassword(password,record) { try{return safeEqual(b64url(await derive(password,fromB64url(record.password_salt),Number(record.password_iterations))),record.password_hash);}catch{return false;} }
function cookieToken(request) { const item=(request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="));if(!item)return "";try{return decodeURIComponent(item.slice(COOKIE.length+1));}catch{return "";} }
export function setSessionCookie(token) { return COOKIE+"="+encodeURIComponent(token)+"; Path=/; Max-Age="+SESSION_SECONDS+"; HttpOnly; Secure; SameSite=Lax"; }
export function clearSessionCookie() { return COOKIE+"=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"; }
export function jsonResponse(data,status=200,headers={}) { return json(data,status,headers); }
function csrfOk(request) { if(["GET","HEAD","OPTIONS"].includes(request.method.toUpperCase()))return true;const origin=request.headers.get("Origin");if(!origin)return false;try{return new URL(origin).origin===new URL(request.url).origin;}catch{return false;} }
export function csrfFailure(request) { return csrfOk(request)?null:json({error:"csrf_rejected"},403); }
export async function createSession(env,userId) { const token=randomToken(),hash=await hashToken(token),now=new Date(),expires=new Date(now.getTime()+SESSION_SECONDS*1000).toISOString();await env.BLOG_DB.prepare("INSERT INTO blog_admin_sessions (session_hash,user_id,expires_at,created_at,last_seen_at) VALUES (?,?,?,?,?)").bind(hash,userId,expires,now.toISOString(),now.toISOString()).run();return token; }
export async function requireBlogAdmin(request,env) { const token=cookieToken(request);if(!token)return {response:json({error:"unauthorized"},401)};try{const hash=await hashToken(token);const row=await env.BLOG_DB.prepare("SELECT a.user_id,a.email,a.display_name,s.expires_at FROM blog_admin_sessions s JOIN blog_admins a ON a.user_id=s.user_id WHERE s.session_hash=? LIMIT 1").bind(hash).first();if(!row||!row.expires_at||Date.parse(row.expires_at)<=Date.now()){if(row)await env.BLOG_DB.prepare("DELETE FROM blog_admin_sessions WHERE session_hash=?").bind(hash).run();return {response:json({error:"unauthorized"},401,{"Set-Cookie":clearSessionCookie()})};}if(!csrfOk(request))return {response:json({error:"csrf_rejected"},403)};return {user:{id:row.user_id,email:row.email},admin:row};}catch{return {response:json({error:"authentication_unavailable"},503)};} }
