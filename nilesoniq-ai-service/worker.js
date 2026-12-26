const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const MAX_AUDIO = 25 * 1024 * 1024;
const MAX_ARTWORK = 12 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID = () => crypto.randomUUID();
const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const hex = (bytes) => [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sha256(value){return hex(await crypto.subtle.digest("SHA-256",enc.encode(value)));}
function json(data,status=200,headers={}){return new Response(JSON.stringify(data),{status,headers:{...JSON_HEADERS,...headers}});}
function fail(message,status=400){return json({error:message},status);}
function cookie(req,name){const all=req.headers.get("cookie")||"";for(const part of all.split(";")){const [k,...v]=part.trim().split("=");if(k===name)return v.join("=");}return "";}
function cors(req,env){const origin=req.headers.get("origin")||"";const allowed=(env.ALLOWED_ORIGINS||"https://nilesoniq-ai-preview.pages.dev").split(",").map(x=>x.trim());let permitted=!origin||allowed.includes(origin);if(origin){try{const u=new URL(origin);if(u.protocol==="https:"&&(u.hostname==="nilesoniq-ai-preview.pages.dev"||u.hostname.endsWith(".nilesoniq-ai-preview.pages.dev")))permitted=true;}catch{}}if(permitted)return {"access-control-allow-origin":origin||"*","access-control-allow-credentials":"true","vary":"Origin"};return {};}
async function body(req){try{return await req.json();}catch{return null;}}
async function passwordHash(password,salt){const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:Uint8Array.from(atob(salt),c=>c.charCodeAt(0)),iterations:100000,hash:"SHA-256"},material,256);return b64url(bits);}
async function hashNewPassword(password){const salt=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));return {salt,hash:await passwordHash(password,salt)};}
async function sendVerification(env,email,token){if(!env.EMAIL||typeof env.EMAIL.send!=="function")throw new Error("Cloudflare Email Service binding is not configured.");const url=(env.PUBLIC_APP_URL||"https://nilesoniq-ai-preview.pages.dev")+"/verify-email?token="+encodeURIComponent(token);const html=`<div style="font-family:Arial;background:#111;color:#fff;padding:28px"><h2>NileSoniQ AI</h2><p>Confirm your email address to activate your account.</p><p><a style="background:#f59e0b;color:#111;padding:12px 18px;text-decoration:none" href="${url}">Verify email</a></p><p>If you did not create this account, ignore this message.</p></div>`;const result=await env.EMAIL.send({from:"NileSoniQ AI <verify@mail.nilesoniq.com>",to:email,subject:"Verify your NileSoniQ AI account",html,text:"Confirm your email address to activate your NileSoniQ AI account: "+url+"\n\nIf you did not create this account, ignore this message."});if(!result||result.success===false)throw new Error("Verification email could not be sent.");}
async function session(req,env){const raw=cookie(req,"nsa_session");if(!raw)return null;const tokenHash=await sha256(raw);const row=await env.DB.prepare("SELECT s.id AS session_id,c.id,c.email,c.display_name,c.status FROM ai_customer_sessions s JOIN ai_customers c ON c.id=s.customer_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND datetime(s.expires_at)>datetime('now') LIMIT 1").bind(tokenHash).first();return row&&row.status==="active"?row:null;}
async function ensureWorkspace(env,customer){let w=await env.DB.prepare("SELECT id FROM ai_workspaces WHERE owner_customer_id=? AND status='active' LIMIT 1").bind(customer.id).first();if(!w){const id=ID();await env.DB.prepare("INSERT INTO ai_workspaces(id,name,owner_customer_id) VALUES(?,?,?)").bind(id,(customer.display_name||customer.email.split("@")[0])+"'s workspace",customer.id).run();await env.DB.prepare("INSERT INTO ai_workspace_members(workspace_id,customer_id,role) VALUES(?,?,'owner')").bind(id,customer.id).run();w={id};}return w.id;}
export default { async fetch(req,env){
 const url=new URL(req.url),path=url.pathname,originHeaders=cors(req,env);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...originHeaders,"access-control-allow-methods":"GET,POST,PUT,DELETE,OPTIONS","access-control-allow-headers":"content-type,x-media-type,x-file-name","access-control-max-age":"86400"}});
 if(path==="/health")return json({ok:true,service:"nilesoniq-ai-customer-api",environment:"staging",payments_enabled:false,detector_enabled:false});
 const reply=(data,status=200,headers={})=>json(data,status,{...originHeaders,...headers});
 if(!path.startsWith("/api/ai/v1/"))return reply({error:"Not found"},404);
 if(!originHeaders["access-control-allow-origin"]&&req.headers.get("origin"))return reply({error:"Origin not allowed"},403);
 if(path==="/api/ai/v1/register"&&req.method==="POST"){
  const b=await body(req);if(!b||typeof b.email!=="string"||!EMAIL_RE.test(b.email)||b.email.length>320||typeof b.password!=="string"||b.password.length<12||b.password.length>128)return reply({error:"Enter a valid email and a password of at least 12 characters."},422);
  const email=b.email.trim().toLowerCase(),display=String(b.display_name||"").trim().slice(0,80)||null,country=String(b.country_code||"").trim().toUpperCase().slice(0,2)||null;
  const exists=await env.DB.prepare("SELECT id,status FROM ai_customers WHERE email=? LIMIT 1").bind(email).first();if(exists)return reply({error:"An account with this email already exists. Sign in or request account recovery."},409);
  const pw=await hashNewPassword(b.password),id=ID(),verify=ID()+ID(),verifyHash=await sha256(verify);
  await env.DB.prepare("INSERT INTO ai_customers(id,email,password_hash,display_name,country_code,status,verification_token_hash,verification_expires_at) VALUES(?,?,?,?,?,'pending_verification',?,datetime('now','+24 hours'))").bind(id,email,pw.salt+":"+pw.hash,display,country,verifyHash).run();
  try{await sendVerification(env,email,verify);}catch(e){await env.DB.prepare("DELETE FROM ai_customers WHERE id=?").bind(id).run();return reply({error:"Account email could not be sent. Registration is temporarily unavailable."},503);}
  return reply({ok:true,message:"Check your email to verify your account before signing in."},202);
 }
 if(path==="/api/ai/v1/verify-email"&&req.method==="POST"){
  const b=await body(req);if(!b||typeof b.token!=="string"||b.token.length>200)return reply({error:"Invalid verification link."},422);
  const tokenHash=await sha256(b.token);const row=await env.DB.prepare("SELECT id FROM ai_customers WHERE verification_token_hash=? AND datetime(verification_expires_at)>datetime('now') AND status='pending_verification' LIMIT 1").bind(tokenHash).first();if(!row)return reply({error:"This verification link is invalid or expired."},400);
  await env.DB.prepare("UPDATE ai_customers SET status='active',email_verified_at=datetime('now'),verification_token_hash=NULL,verification_expires_at=NULL,updated_at=datetime('now') WHERE id=?").bind(row.id).run();return reply({ok:true,message:"Email verified. You can now sign in."});
 }
 if(path==="/api/ai/v1/login"&&req.method==="POST"){
  const b=await body(req);if(!b||typeof b.email!=="string"||typeof b.password!=="string")return reply({error:"Email and password are required."},422);
  const row=await env.DB.prepare("SELECT id,email,password_hash,status,display_name FROM ai_customers WHERE email=? LIMIT 1").bind(b.email.trim().toLowerCase()).first();if(!row||row.status!=="active")return reply({error:"Account not found, not verified, or unavailable."},401);
  const [salt,stored]=row.password_hash.split(":");const candidate=await passwordHash(b.password,salt);if(candidate!==stored)return reply({error:"Email or password is incorrect."},401);
  const token=b64url(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await sha256(token),sid=ID();await env.DB.prepare("INSERT INTO ai_customer_sessions(id,customer_id,token_hash,expires_at) VALUES(?,?,?,datetime('now','+7 days'))").bind(sid,row.id,tokenHash).run();await ensureWorkspace(env,row);
  return reply({ok:true,customer:{id:row.id,email:row.email,display_name:row.display_name},message:"Signed in."},200,{"set-cookie":"nsa_session="+token+"; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=604800"});
 }
 if(path==="/api/ai/v1/logout"&&req.method==="POST"){const raw=cookie(req,"nsa_session");if(raw)await env.DB.prepare("UPDATE ai_customer_sessions SET revoked_at=datetime('now') WHERE token_hash=?").bind(await sha256(raw)).run();return reply({ok:true},200,{"set-cookie":"nsa_session=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0"});}
 const customer=await session(req,env);if(!customer)return reply({error:"Sign in required."},401);
 if(path==="/api/ai/v1/me"&&req.method==="GET"){const workspace=await ensureWorkspace(env,customer);return reply({customer:{id:customer.id,email:customer.email,display_name:customer.display_name},workspace:{id:workspace},payments_enabled:false,detector_enabled:false});}
 if(path==="/api/ai/v1/uploads"&&req.method==="POST"){
  const media=req.headers.get("x-media-type"),type=req.headers.get("content-type")||"",name=(req.headers.get("x-file-name")||"upload").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,100);
  const limit=media==="audio"?MAX_AUDIO:media==="artwork"?MAX_ARTWORK:0;
  const allowed=media==="audio"?["audio/mpeg","audio/wav","audio/x-wav","audio/mp4","audio/flac","audio/x-flac"]:media==="artwork"?["image/jpeg","image/png","image/webp"]:[];
  const size=Number(req.headers.get("content-length")||0);if(!limit||!allowed.includes(type.toLowerCase())||!size||size>limit)return reply({error:"Unsupported media type or file size. Audio max 25 MB; artwork max 12 MB."},422);
  const workspace=await ensureWorkspace(env,customer),id=ID(),key="customer-uploads/"+customer.id+"/"+id+"/"+name,bytes=await req.arrayBuffer();if(bytes.byteLength!==size||bytes.byteLength>limit)return reply({error:"Upload size did not match the request."},422);
  await env.MEDIA_BUCKET.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{customerId:customer.id,uploadId:id,mediaType:media}});
  await env.DB.prepare("INSERT INTO ai_uploads(id,workspace_id,customer_id,object_key,media_type,content_type,byte_size,status) VALUES(?,?,?,?,?,?,?,'uploaded')").bind(id,workspace,customer.id,key,media,type,bytes.byteLength).run();
  return reply({ok:true,upload:{id,media_type:media,filename:name,byte_size:bytes.byteLength,status:"uploaded"},message:"Private upload stored. AI analysis is not enabled yet."},201);
 }
 if(path==="/api/ai/v1/analyses"&&req.method==="POST")return reply({error:"The detector is not connected to the customer service yet. Your uploaded file is safe; no analysis has been charged or started."},503);
 if(path==="/api/ai/v1/analyses"&&req.method==="GET"){const rows=await env.DB.prepare("SELECT id,media_type,status,assessment,score,confidence,model_version,created_at,completed_at FROM ai_analyses WHERE customer_id=? ORDER BY created_at DESC LIMIT 100").bind(customer.id).all();return reply({analyses:rows.results||[]});}
 return reply({error:"Not found"},404);
}};
