import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), token=req.headers.get("Authorization"), aiKey=Deno.env.get("ANUBIS_AI_API_KEY"), model=Deno.env.get("ANUBIS_AI_MODEL");
 if(!url||!anon||!token) return json({error:"Authentication is required."},401);
 const supabase=createClient(url,anon,{global:{headers:{Authorization:token}}});
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user) return json({error:"Your session is invalid or expired."},401);
 if(!aiKey) return json({error:"ANUBIS AI provider is not configured yet. Add ANUBIS_AI_API_KEY and ANUBIS_AI_MODEL to Edge Function secrets."},503);
 let body:{message?:string;history?:Array<{role:string;text:string}>};
 try{body=await req.json();}catch{return json({error:"Invalid JSON request."},400);}
 const message=String(body.message??"").trim();
 if(!message||message.length>8000) return json({error:"Message must contain 1–8000 characters."},400);
 const history=(Array.isArray(body.history)?body.history:[]).slice(-8).map(m=>({role:m.role==="user"?"user":"assistant",content:String(m.text??"").slice(0,4000)}));
 const instructions=["You are ANUBIS, a capable, warm, concise personal AI operator.","Autonomy policy: balanced. You may explain, analyze, summarize, plan, and prepare work. Never claim to have accessed a project, changed a file, executed a command, or completed an action unless a connected tool actually did it.","No project connectors or execution tools are enabled in this foundation release. Be transparent about this limitation. Do not request or expose passwords, access tokens, or secrets.","For destructive, production, permission, deployment, credential, or irreversible actions, require explicit confirmation after explaining the exact target and impact.","When project context is missing, ask for the relevant authorized connection or information.","Keep answers natural and helpful. You may respond as a spoken assistant."] .join(" ");
 try{
  const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{"Authorization":"Bearer "+aiKey,"Content-Type":"application/json"},body:JSON.stringify({model:model||"gpt-4.1-mini",instructions,input:[...history,{role:"user",content:message}],store:false})});
  const data=await response.json();
  if(!response.ok) return json({error:data?.error?.message||"AI provider request failed."},502);
  let reply=typeof data.output_text==="string"?data.output_text:"";
  if(!reply&&Array.isArray(data.output)) reply=data.output.flatMap((item:any)=>Array.isArray(item.content)?item.content:[]).filter((part:any)=>part.type==="output_text").map((part:any)=>part.text).join("\n");
  return json({reply:reply||"I received that, but the AI service returned an empty response."});
 }catch(_){return json({error:"Could not reach the AI provider. Please try again."},502);}
});
