import { requireBlogAdmin, jsonResponse } from "../../_lib/auth.js";
export async function onRequestGet({request,env}){const auth=await requireBlogAdmin(request,env);if(auth.response)return auth.response;return jsonResponse({authenticated:true,admin:{email:auth.admin.email,display_name:auth.admin.display_name}});}
