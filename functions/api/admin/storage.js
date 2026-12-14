import { requireBlogAdmin, jsonResponse } from "../../_lib/auth.js";
const BUCKET = "blog-media";
const MAX_BYTES = 10 * 1024 * 1024;
function safePath(value) {
  if (typeof value !== "string" || !value || value.length > 500 || value.startsWith("/") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return false;
  const parts=value.split("/");
  return parts.every(part=>part && part!=="." && part!==".." && /^[\p{L}\p{N}._ -]+$/u.test(part));
}
function storageUrl(env,path) {
  const encoded=path.split("/").map(encodeURIComponent).join("/");
  return env.SUPABASE_URL.replace(/\/$/,"")+"/storage/v1/object/"+BUCKET+"/"+encoded;
}
function headers(env,extra={}) {
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey:key, Authorization:"Bearer "+key, ...extra };
}
export async function onRequestPost({request,env}) {
  const auth=await requireBlogAdmin(request,env);
  if(auth.response)return auth.response;
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return jsonResponse({error:"storage_service_not_configured"},503);
  try {
    const type=request.headers.get("Content-Type")||"";
    if(type.includes("multipart/form-data")) {
      const form=await request.formData(),action=String(form.get("action")||""),path=String(form.get("path")||""),file=form.get("file");
      if(action!=="upload"||!safePath(path)||!(file instanceof File)||!file.size||file.size>MAX_BYTES||!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type))return jsonResponse({error:"invalid_upload"},400);
      const response=await fetch(storageUrl(env,path),{method:"POST",headers:headers(env,{"Content-Type":file.type,"Cache-Control":"max-age=3600","x-upsert":"false"}),body:file});
      if(!response.ok)return jsonResponse({error:"storage_upload_failed",status:response.status},502);
      return jsonResponse({uploaded:true,path},201);
    }
    const body=await request.json(),action=String(body.action||"");
    if(action==="move") {
      const source=String(body.source_path||""),destination=String(body.destination_path||"");
      if(!safePath(source)||!safePath(destination)||source===destination)return jsonResponse({error:"invalid_storage_path"},400);
      const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/storage/v1/object/move",{method:"POST",headers:headers(env,{"Content-Type":"application/json"}),body:JSON.stringify({bucketId:BUCKET,sourceKey:source,destinationKey:destination})});
      if(!response.ok)return jsonResponse({error:"storage_move_failed",status:response.status},502);
      return jsonResponse({moved:true});
    }
    if(action==="delete") {
      const path=String(body.path||"");
      if(!safePath(path))return jsonResponse({error:"invalid_storage_path"},400);
      const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/storage/v1/object/"+BUCKET,{method:"DELETE",headers:headers(env,{"Content-Type":"application/json"}),body:JSON.stringify({prefixes:[path]})});
      if(!response.ok)return jsonResponse({error:"storage_delete_failed",status:response.status},502);
      return jsonResponse({deleted:true});
    }
    return jsonResponse({error:"invalid_storage_action"},400);
  } catch { return jsonResponse({error:"storage_operation_failed"},502); }
}
