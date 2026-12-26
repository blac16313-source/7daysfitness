const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8",...headers}});
const TABLES=new Set(["members","staff","plans","settings","profiles","payments","attendance","classes","class_bookings","leads","notices","tasks","membership_events","notifications","staff_attendance","salary_payments","branches","diet_plans","workout_plans","body_measurements","progress_photos","biometric_devices"]);
const VIEWS=new Set(["staff_directory","public_trainers","public_settings","public_plans","public_classes","public_notices"]);
const PUBLIC_VIEWS=new Set(["public_trainers","public_settings","public_plans","public_classes","public_notices"]);
const PERM={members:"members",payments:"payments",attendance:"attendance",classes:"classes",class_bookings:"classes",leads:"leads",notices:"notices",notifications:"notifications",tasks:"tasks",plans:"plans",membership_events:"reports",staff_attendance:"attendance"};
const enc=new TextEncoder();
const b64=x=>btoa(String.fromCharCode(...new Uint8Array(x)));
const unb64=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
const hex=x=>Array.from(new Uint8Array(x)).map(v=>v.toString(16).padStart(2,"0")).join("");
const rid=()=>crypto.randomUUID();
const clean=x=>String(x||"").trim().toLowerCase().replace(/\s+/g,"");
const emailOf=x=>{const u=clean(x);if(!u)return "";if(!u.includes("@"))return u+"@7daysfitness.local";if(u.endsWith("@7daysfitness"))return u+".local";return u;};
async function sha(x){return hex(await crypto.subtle.digest("SHA-256",enc.encode(x)));}
async function derive(p,s){const k=await crypto.subtle.importKey("raw",enc.encode(p),"PBKDF2",false,["deriveBits"]);return b64(await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(s),iterations:210000,hash:"SHA-256"},k,256));}
async function newPassword(p){const s=b64(crypto.getRandomValues(new Uint8Array(16)));return {salt:s,hash:await derive(p,s)};}
function cookie(req,n){const x=(req.headers.get("Cookie")||"").split(";").map(v=>v.trim()).find(v=>v.startsWith(n+"="));return x?decodeURIComponent(x.slice(n.length+1)):"";}
function setCookie(t,a){return "7df_session="+encodeURIComponent(t)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+a;}
async function auth(req,env){const t=cookie(req,"7df_session");if(!t)return null;return await env.DB.prepare("SELECT u.id,u.email,p.role,p.username,p.full_name,p.phone FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id LEFT JOIN profiles p ON p.id=u.id WHERE s.token_hash=? AND s.revoked_at IS NULL AND julianday(s.expires_at)>julianday('now')").bind(await sha(t)).first();}
async function staff(env,u){return u?env.DB.prepare("SELECT * FROM staff WHERE user_id=? LIMIT 1").bind(u.id).first():null;}
async function perm(env,u,k){if(u?.role==="owner")return true;if(u?.role!=="staff")return false;const s=await staff(env,u);let p={};try{p=JSON.parse(s?.permissions||"{}");}catch{}return p[k]===true;}
async function cols(env,t){const r=await env.DB.prepare('PRAGMA table_info("'+t+'")').all();return new Set((r.results||[]).map(x=>x.name));}
function parseRows(rows){return (rows||[]).map(r=>{if(typeof r.permissions==="string"){try{r.permissions=JSON.parse(r.permissions);}catch{r.permissions={};}}return r;});}
async function scope(env,u,t){
 if(u.role==="owner")return {sql:"",args:[]};
 if(u.role==="member"){
  const sub="SELECT id FROM members WHERE user_id=?";
  const m={members:["user_id=?",[u.id]],payments:["member_id IN ("+sub+")",[u.id]],attendance:["member_id IN ("+sub+")",[u.id]],class_bookings:["member_id IN ("+sub+")",[u.id]],membership_events:["member_id IN ("+sub+")",[u.id]],notifications:["member_id IN ("+sub+")",[u.id]],profiles:["id=?",[u.id]],plans:["is_public=1 AND is_active=1",[]],classes:["is_public=1 AND is_active=1",[]],notices:["published=1 AND (is_public=1 OR audience IN ('all','member'))",[]],settings:["1=1",[]]};
  return m[t]?{sql:" WHERE "+m[t][0],args:m[t][1]}:null;
 }
 if(u.role==="staff"){
  if(t==="staff")return {sql:" WHERE user_id=?",args:[u.id]};
  if(t==="staff_attendance"||t==="salary_payments")return {sql:" WHERE staff_id IN (SELECT id FROM staff WHERE user_id=?)",args:[u.id]};
  if(t==="tasks"&&!(await perm(env,u,"tasks")))return {sql:" WHERE assigned_to IN (SELECT id FROM staff WHERE user_id=?)",args:[u.id]};
  if(t==="profiles")return null;
  if(t==="settings"||t==="staff_directory")return {sql:"",args:[]};
  if(PERM[t]&&await perm(env,u,PERM[t]))return {sql:"",args:[]};
  if(t==="membership_events"&&(await perm(env,u,"members")||await perm(env,u,"payments")||await perm(env,u,"reports")))return {sql:"",args:[]};
  if(["plans","classes","notices"].includes(t)&&await perm(env,u,"website"))return {sql:"",args:[]};
 }
 return null;
}
async function readAllowed(env,u,t){if(PUBLIC_VIEWS.has(t))return true;if(!u)return false;if(t==="staff_directory")return ["owner","staff","member"].includes(u.role);return !!(await scope(env,u,t));}
async function writeAllowed(env,u,t,a){
 if(!u)return t==="leads"&&a==="insert";
 if(u.role==="owner")return true;if(u.role!=="staff")return false;
 if(t==="members")return ["insert","update"].includes(a)&&await perm(env,u,"members");
 if(t==="payments")return ["insert","update"].includes(a)&&await perm(env,u,"payments");
 if(t==="attendance")return await perm(env,u,"attendance");
 if(t==="plans"||t==="classes"||t==="notices")return ["insert","update"].includes(a)&&(await perm(env,u,PERM[t])||await perm(env,u,"website"));
 if(t==="leads")return ["insert","update"].includes(a)&&await perm(env,u,"leads");
 if(t==="notifications")return ["insert","update"].includes(a)&&await perm(env,u,"notifications");
 if(t==="tasks")return ["insert","update"].includes(a)&&await perm(env,u,"tasks");
 if(t==="staff_attendance")return ["insert","update"].includes(a);
 if(t==="membership_events")return a==="insert"&&(await perm(env,u,"members")||await perm(env,u,"payments"));
 if(t==="settings")return ["insert","update"].includes(a)&&await perm(env,u,"website");
 return false;
}
async function db(req,env,u,t){
 if(!TABLES.has(t)&&!VIEWS.has(t))return json({error:"Unknown data collection."},404);
 const url=new URL(req.url),method=req.method,publicView=PUBLIC_VIEWS.has(t);
 if(method==="GET"){
  if(!await readAllowed(env,u,t))return json({error:"You do not have permission to view this data."},403);
  const c=await cols(env,t),conds=[],args=[];
  const s=publicView?{sql:"",args:[]}:await scope(env,u,t);
  if(s?.sql){conds.push(s.sql.replace(/^ WHERE /,""));args.push(...s.args);}
  for(const [k,v] of url.searchParams){if(!k.startsWith("eq_"))continue;const f=k.slice(3);if(!c.has(f))return json({error:"Invalid filter."},400);conds.push('"'+f+'"=?');args.push(v);}
  const order=url.searchParams.get("order")||"";if(order&&!c.has(order))return json({error:"Invalid sort field."},400);
  let q='SELECT * FROM "'+t+'"';if(conds.length)q+=" WHERE "+conds.join(" AND ");if(order)q+=' ORDER BY "'+order+'" '+(url.searchParams.get("ascending")==="false"?"DESC":"ASC");const requestedLimit=Number(url.searchParams.get("limit")||500);const safeLimit=Number.isFinite(requestedLimit)?Math.max(1,Math.min(500,Math.floor(requestedLimit))):500;q+=" LIMIT "+safeLimit;
  const r=await env.DB.prepare(q).bind(...args).all();return json({data:parseRows(r.results),error:null});
 }
 if(publicView)return json({error:"This view is read-only."},405);
 const b=method==="DELETE"?{filters:Object.fromEntries(Array.from(url.searchParams.entries()).filter(([k])=>k.startsWith("eq_")).map(([k,v])=>[k.slice(3),v]))}:await req.json().catch(()=>({}));
 const a=method==="POST"?(b.upsert?"upsert":"insert"):method==="PATCH"?"update":method==="DELETE"?"delete":"";
 if(!a)return json({error:"Method not allowed."},405);if(!await writeAllowed(env,u,t,a))return json({error:"You do not have permission to change this data."},403);
 const c=await cols(env,t),v=b.values||{},keys=Object.keys(v),f=b.filters||{},fk=Object.keys(f);
 if(a!=="delete"&&!keys.length)return json({error:"No values supplied."},400);
 if(keys.some(k=>!c.has(k)||(k==="user_id"||k==="id")&&u?.role!=="owner"))return json({error:"Invalid field."},400);
 if(["update","delete"].includes(a)&&!fk.length)return json({error:"A record filter is required."},400);
 if(fk.some(k=>!c.has(k)))return json({error:"Invalid record filter."},400);
 const w=fk.map(k=>'"'+k+'"=?'),wa=fk.map(k=>f[k]);
 if(u?.role==="staff"&&t==="staff_attendance"){
  w.push("staff_id IN (SELECT id FROM staff WHERE user_id=?)");wa.push(u.id);
  if(a==="insert"){const own=await staff(env,u);if(!own)return json({error:"Staff record not found."},403);v.staff_id=own.id;if(!keys.includes("staff_id"))keys.push("staff_id");}
 }
 if(a==="insert"||a==="upsert"){
  const names=keys.map(k=>'"'+k+'"').join(","),marks=keys.map(()=>"?").join(",");
  let q='INSERT INTO "'+t+'" ('+names+") VALUES ("+marks+")";
  if(a==="upsert"){const upd=keys.filter(k=>k!=="id");if(!upd.length)return json({error:"Nothing to update."},400);q+=" ON CONFLICT(id) DO UPDATE SET "+upd.map(k=>'"'+k+'"=excluded."'+k+'"').join(",");}
  q+=" RETURNING *";const vals=keys.map(k=>v[k]!==null&&typeof v[k]==="object"?JSON.stringify(v[k]):v[k]);
  const r=await env.DB.prepare(q).bind(...vals).all();return json({data:parseRows(r.results),error:null});
 }
 const where=w.length?" WHERE "+w.join(" AND "):"";
 if(a==="update"){const set=keys.map(k=>'"'+k+'"=?').join(","),vals=keys.map(k=>v[k]!==null&&typeof v[k]==="object"?JSON.stringify(v[k]):v[k]);const r=await env.DB.prepare('UPDATE "'+t+'" SET '+set+where+" RETURNING *").bind(...vals,...wa).all();return json({data:parseRows(r.results),error:null});}
 const r=await env.DB.prepare('DELETE FROM "'+t+'"'+where+" RETURNING id").bind(...wa).all();return json({data:r.results||[],error:null});
}
async function login(req,env){
 const b=await req.json().catch(()=>({})),email=emailOf(b.username);if(!email||!b.password)return json({error:"Enter your username and password."},400);
 const u=await env.DB.prepare("SELECT id,email,password_hash,password_salt FROM auth_users WHERE lower(email)=lower(?)").bind(email).first();
 if(!u||await derive(String(b.password),u.password_salt)!==u.password_hash)return json({error:"Invalid username or password."},401);
 const p=await env.DB.prepare("SELECT role,username,full_name FROM profiles WHERE id=?").bind(u.id).first();if(!p)return json({error:"Gym profile is missing. Ask the owner to create this login."},403);
 const token=b64(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+2592000000).toISOString();
 await env.DB.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(rid(),u.id,await sha(token),expires).run();
 return json({data:{session:{user:{id:u.id,email:u.email,user_metadata:{username:p.username,full_name:p.full_name,role:p.role}}}},error:null},200,{"set-cookie":setCookie(token,2592000)});
}
async function rpc(req,env,u,name){
 const b=await req.json().catch(()=>({}));
 if(name==="book_class"){
  if(u?.role!=="member")return json({error:"Only members can book classes."},403);
  const m=await env.DB.prepare("SELECT id FROM members WHERE user_id=?").bind(u.id).first();if(!m)return json({error:"No member record linked to this login."},400);
  const c=await env.DB.prepare("SELECT capacity FROM classes WHERE id=? AND is_active=1").bind(b.p_class_id).first();if(!c)return json({error:"Class not found."},404);
  const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM class_bookings WHERE class_id=? AND booking_date=? AND status='Booked'").bind(b.p_class_id,b.p_date).first();
  if(c.capacity!==null&&Number(n.n)>=Number(c.capacity))return json({error:"Class is full."},409);
  const r=await env.DB.prepare("INSERT INTO class_bookings(class_id,member_id,booking_date,status) VALUES(?,?,?,'Booked') ON CONFLICT(class_id,member_id,booking_date) DO UPDATE SET status='Booked' RETURNING id").bind(b.p_class_id,m.id,b.p_date).first();return json({data:r?.id||null,error:null});
 }
 if(name==="update_my_member_profile_v2")return json({error:"Member details are managed by the gym owner or authorised staff."},403);
 if(name==="list_website_trainers"){
  if(!await perm(env,u,"website"))return json({error:"Website permission required."},403);
  const r=await env.DB.prepare("SELECT id,name,role,specialty,bio,photo_url,is_public,status,website_sort FROM staff WHERE is_trainer=1 ORDER BY website_sort IS NULL,website_sort,name").all();return json({data:r.results||[],error:null});
 }
 if(name==="save_website_trainer"){
  if(!await perm(env,u,"website"))return json({error:"Website permission required."},403);
  const v={name:b.p_name,role:b.p_role||"Trainer",specialty:b.p_specialty||null,bio:b.p_bio||null,photo_url:b.p_photo_url||null,is_trainer:1,is_public:b.p_is_public?1:0,status:b.p_status||"Active",website_sort:b.p_website_sort??null},ks=Object.keys(v);
  if(b.p_id){const r=await env.DB.prepare("UPDATE staff SET "+ks.map(k=>'"'+k+'"=?').join(",")+" WHERE id=? RETURNING id").bind(...ks.map(k=>v[k]),b.p_id).first();if(!r)return json({error:"Trainer not found."},404);return json({data:r.id,error:null});}
  const r=await env.DB.prepare("INSERT INTO staff(name,phone,"+ks.map(k=>'"'+k+'"').join(",")+") VALUES(?,'',"+ks.map(()=>"?").join(",")+") RETURNING id").bind(v.name,...ks.map(k=>v[k])).first();return json({data:r.id,error:null});
 }
 return json({error:"Unknown RPC."},404);
}
async function createUser(req,env,u){
 if(u?.role!=="owner")return json({error:"Only the gym owner can create or reset logins."},403);
 const b=await req.json().catch(()=>({})),kind=b.kind==="staff"?"staff":"member",username=displayUsername(b.username),email=emailOf(b.username),password=String(b.password||"");
 if(!username||!email.includes("@"))return json({error:"Enter a username like z@7daysfitness."},400);
 if(password.length<8)return json({error:"Password must be at least 8 characters."},400);
 if(!String(b.name||"").trim()||!String(b.phone||"").trim())return json({error:"Name and mobile number are required."},400);
 const table=kind==="staff"?"staff":"members";let rec=b.record_id?await env.DB.prepare("SELECT * FROM "+table+" WHERE id=?").bind(b.record_id).first():null;
 if(b.record_id&&!rec)return json({error:"Record not found."},404);
 let id=rec?.user_id||null;const existing=await env.DB.prepare("SELECT id FROM auth_users WHERE lower(email)=lower(?)").bind(email).first();if(!id&&existing)id=existing.id;
 const pw=await newPassword(password);
 if(id){await env.DB.prepare("UPDATE auth_users SET email=?,password_hash=?,password_salt=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(email,pw.hash,pw.salt,id).run();await env.DB.prepare("UPDATE auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL").bind(id).run();}
 else{id=rid();await env.DB.prepare("INSERT INTO auth_users(id,email,password_hash,password_salt) VALUES(?,?,?,?)").bind(id,email,pw.hash,pw.salt).run();}
 await env.DB.prepare("INSERT INTO profiles(id,email,username,full_name,phone,role) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,username=excluded.username,full_name=excluded.full_name,phone=excluded.phone,role=excluded.role").bind(id,email,username,b.name,b.phone,kind).run();
 const v={name:b.name,phone:b.phone,username:username,email:email,user_id:id,status:"Active"};
 if(kind==="staff"){v.role=b.staff_role||"Front Desk";v.salary=b.salary??null;v.permissions=JSON.stringify(b.permissions||{});v.is_trainer=v.role==="Trainer"?1:0;}
 else if(!rec){v.join_date=new Date().toISOString().slice(0,10);v.start_date=v.join_date;}
 const ks=Object.keys(v),vs=ks.map(k=>v[k]);
 let saved;if(rec)saved=await env.DB.prepare("UPDATE "+table+" SET "+ks.map(k=>'"'+k+'"=?').join(",")+" WHERE id=? RETURNING *").bind(...vs,rec.id).first();
 else saved=await env.DB.prepare("INSERT INTO "+table+" ("+ks.map(k=>'"'+k+'"').join(",")+") VALUES ("+ks.map(()=>"?").join(",")+") RETURNING *").bind(...vs).first();
 return json({ok:true,username,email,role:kind,record:saved});
}
export async function onRequest(ctx){
 const req=ctx.request,env=ctx.env,url=new URL(req.url),path=url.pathname.replace(/^\/api\/?/,"").split("/").filter(Boolean);
 if(req.method==="OPTIONS")return new Response(null,{status:204});
 if(path[0]==="health"){try{const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE '_cf_%'").first();return json({ok:true,d1_tables:r.n});}catch(e){return json({ok:false,error:String(e.message||e)},500);}}
 const u=await auth(req,env);
 if(path[0]==="auth"&&path[1]==="login"&&req.method==="POST")return login(req,env);
 if(path[0]==="auth"&&path[1]==="session"&&req.method==="GET"){if(!u)return json({data:{session:null},error:null});return json({data:{session:{user:{id:u.id,email:u.email,user_metadata:{username:u.username,full_name:u.full_name,role:u.role}}}},error:null});}
 if(path[0]==="auth"&&path[1]==="logout"&&req.method==="POST"){const t=cookie(req,"7df_session");if(t)await env.DB.prepare("UPDATE auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?").bind(await sha(t)).run();return json({data:true,error:null},200,{"set-cookie":setCookie("",0)});}
 if(path[0]==="functions"&&path[1]==="create-gym-user"&&req.method==="POST")return createUser(req,env,u);
 if(path[0]==="rpc"&&path[1]&&req.method==="POST")return rpc(req,env,u,path[1]);
 if(path[0]==="storage")return json({error:"R2 is not enabled or bound yet. Enable R2 in Cloudflare to activate image uploads."},503);
 if(path[0]==="db"&&path[1])return db(req,env,u,path[1]);
 return json({error:"API route not found."},404);
}
