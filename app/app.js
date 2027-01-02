const $=id=>document.getElementById(id);
const sb=window.supabase?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}):null;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* Show/hide eye toggle on EVERY password field (login, first-login,
   change/create/reset password, member/staff/owner forms). A
   MutationObserver enhances fields as they are rendered, so new
   forms get the eye automatically. Button is type=button: it never
   submits the form. */
const EYE_SVG='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.24A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/></svg>';
function enhancePasswordFields(root){
 (root||document).querySelectorAll('input[type="password"]:not([data-eye])').forEach(inp=>{
  inp.dataset.eye="1";
  const wrap=document.createElement("span");wrap.className="pw-wrap";
  inp.parentNode.insertBefore(wrap,inp);wrap.appendChild(inp);
  const btn=document.createElement("button");
  btn.type="button";btn.className="pw-eye";btn.innerHTML=EYE_SVG;
  btn.setAttribute("aria-label","Show password");btn.setAttribute("aria-pressed","false");
  btn.title="Show password";
  btn.addEventListener("click",()=>{
   const show=inp.type==="password";
   inp.type=show?"text":"password";
   btn.innerHTML=show?EYE_OFF_SVG:EYE_SVG;
   btn.setAttribute("aria-label",show?"Hide password":"Show password");
   btn.setAttribute("aria-pressed",show?"true":"false");
   btn.title=show?"Hide password":"Show password";
   inp.focus({preventScroll:true});
  });
  wrap.appendChild(btn);
 });
}
enhancePasswordFields(document);
new MutationObserver(()=>enhancePasswordFields(document))
 .observe(document.documentElement,{childList:true,subtree:true});
const money=v=>"₹"+Number(v||0).toLocaleString("en-IN");
const today=()=>new Date().toISOString().slice(0,10);
const addDays=(d,n)=>{const x=new Date(d+"T00:00:00");x.setDate(x.getDate()+n);return x.toISOString().slice(0,10)};
const daysLeft=d=>d?Math.ceil((new Date(d+"T00:00:00")-new Date(today()+"T00:00:00"))/864e5):null;
const fmtD=d=>d?new Date(d+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}):"—";
const DAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
let S={user:null,profile:null,role:"member",gym:null,username:null,mustChangePassword:false,accounts:[],accountsError:"",memberCreds:null,memberCredsError:"",memberCredsLoading:false,revealedCreds:{},staffCreds:null,staffCredsError:"",staffCredsLoading:false,gyms:[],gymsError:"",page:"overview",search:"",prefill:{},mustCompleteProfile:false,detailsFormOpen:false,
 data:{members:[],staff:[],people:[],directory:[],plans:[],payments:[],attendance:[],classes:[],bookings:[],leads:[],notices:[],tasks:[],events:[],notifications:[],staffAttendance:[],salaryPayments:[],expenses:[],inventoryItems:[],posSales:[],posSaleItems:[],workoutPlans:[],dietPlans:[],bodyMeasurements:[],progressPhotos:[],freezeRequests:[],dietTemplates:[],workoutTemplates:[],gymEvents:[],offersGallery:[],feedback:[],inventoryPurchases:[],communicationLog:[],classCategories:[],waTemplates:[],waRules:[],waMessages:[],waStatus:null,settings:{gym_name:"7DaysFitness",show_management_menu:true},websiteTrainers:[]}};
const isSuper=()=>S.role==="super_admin", isOwner=()=>["owner","super_admin"].includes(S.role), isStaff=()=>["owner","staff","super_admin"].includes(S.role);
const roleText=r=>String(r||"member").replace(/_/g," ").toUpperCase();
const gymIdOf=g=>g?.id||g?.gym_id||null, gymCodeOf=g=>g?.code||g?.gym_code||"", gymNameOf=g=>g?.name||g?.gym_name||"";
const gymIsActive=g=>g?.is_active!==undefined?!!g.is_active:g?.active!==undefined?!!g.active:!/(inactive|disabled|suspended)/i.test(String(g?.status||"active"));
const accountIdOf=a=>a?.id||a?.account_id||a?.user_id||null;
const accountIsActive=a=>a?.is_active!==undefined?!!a.is_active:a?.active!==undefined?!!a.active:!/(inactive|disabled|suspended)/i.test(String(a?.status||"active"));
async function sessionExpired(){
 clearLoginContext();
 try{await sb.auth.signOut()}catch(_){}
 S.user=null;S.profile=null;S.gym=null;S.username=null;
 showLogin("Your session expired. Please log in again, then retry.");
 const err=new Error("Your session expired. Please log in again, then retry.");
 err.sessionExpired=true;
 return err;
}
async function invokeFn(name,body,retried=false){
 const {data,error}=await sb.functions.invoke(name,{body});
 if(error){let detail=data?.error||"";try{if(!detail&&error.context?.json){const b=await error.context.json();detail=b?.error||b?.message||""}}catch(_){}
  // A password change revokes the session server-side; the stored JWT
  // then fails auth as "Not signed in" while the UI still looks logged
  // in. Refresh once, retry once, otherwise go cleanly to login.
  if(name!=="gym-login"&&/not signed in/i.test(detail||"")){
   if(!retried){const r=await sb.auth.refreshSession().catch(()=>null);
    if(r?.data?.session)return invokeFn(name,body,true)}
   throw await sessionExpired();
  }
  throw new Error(detail||error.message||"Request failed. Please try again.")}
 if(data?.error)throw new Error(data.error);
 return data;
}
function reportErr(err){if(err?.sessionExpired)return;toast(err?.message||"Something went wrong. Please try again.")}
const listFrom=(data,...keys)=>{if(Array.isArray(data))return data;for(const k of keys)if(Array.isArray(data?.[k]))return data[k];if(Array.isArray(data?.data))return data.data;return[]};
async function fetchAccounts(){if(!isOwner())return;try{const data=await invokeFn("account-admin",{action:"list_accounts"});S.accounts=listFrom(data,"accounts");S.accountsError=""}catch(err){S.accountsError=err.message||"Could not load accounts."}}
/* design5: member username/password on the member card (owner/super only).
   Backend: account-admin list_member_credentials / reveal_credentials.
   Revealed passwords live only in memory (S.revealedCreds) — never stored. */
const clearMemberCreds=()=>{S.memberCreds=null;S.memberCredsError="";S.staffCreds=null;S.staffCredsError="";S.revealedCreds={}};
async function fetchStaffCredentials(onDone){
 if(!isOwner())return;
 if(S.staffCredsLoading)return;
 if(S.staffCreds!==null){if(onDone)onDone();return}
 S.staffCredsLoading=true;
 try{
  const data=await invokeFn("account-admin",{action:"list_staff_credentials"});
  const map={};
  listFrom(data,"credentials").forEach(c=>{const id=c.staff_id||c.id;if(id)map[id]=c});
  S.staffCreds=map;S.staffCredsError="";
 }catch(err){S.staffCreds={};S.staffCredsError=err.message||"Login details unavailable."}
 S.staffCredsLoading=false;
 if(onDone)onDone();
}
async function fetchMemberCredentials(onDone){
 if(!isOwner())return;
 if(S.memberCredsLoading)return;
 if(S.memberCreds!==null){if(onDone)onDone();return}
 S.memberCredsLoading=true;
 try{
  const data=await invokeFn("account-admin",{action:"list_member_credentials"});
  const map={};
  listFrom(data,"credentials").forEach(c=>{const id=c.member_id||c.memberId||c.id;if(id)map[id]=c});
  S.memberCreds=map;S.memberCredsError="";
 }catch(err){S.memberCreds={};S.memberCredsError=err.message||"Login details unavailable."}
 S.memberCredsLoading=false;
 if(S.page==="members")render();
 if(onDone)onDone();
}
async function revealCredentials(id,type="member"){
 const data=await invokeFn("account-admin",{action:"reveal_credentials",[type==="staff"?"staff_id":"member_id"]:id});
 const key=type==="staff"?"staff:"+id:id;
 S.revealedCreds[key]={username:data?.username||"",password:data?.password||"",
  password_state:data?.password_state||"visible",has_login:data?.has_login,
  account_id:data?.account_id||null,must_change_password:data?.must_change_password};
 const map=type==="staff"?S.staffCreds:S.memberCreds;
 if(map&&map[id])map[id]={...map[id],
  username:data?.username||map[id].username,has_login:data?.has_login,
  password_state:data?.password_state||map[id].password_state,
  must_change_password:data?.must_change_password??map[id].must_change_password,
  account_id:data?.account_id||map[id].account_id};
 return S.revealedCreds[key];
}
function refreshCredViews(id,type="member"){
 render();
 if($("modal").classList.contains("hidden"))return;
 const title=$("modalTitle").textContent;
 if(type==="member"&&title.includes("Member profile"))memberDetail(id);
 if(type==="staff"&&(title.includes("Staff profile")||title.includes("Trainer profile")))staffDetail(id);
}
async function afterCredChange(type,id,reveal=false){
 clearMemberCreds();
 await fetchAccounts();
 if(type==="member")await fetchMemberCredentials();
 if(type==="staff")await fetchStaffCredentials();
 if(reveal&&id){try{await revealCredentials(id,type)}catch(_){}}
 render();
 const ret=S._credReturn;S._credReturn=null;
 if(ret?.fromDetail&&ret.id){
  if(ret.type==="staff")staffDetail(ret.id);else memberDetail(ret.id);
 }
}
async function copyText(t,msg){
 try{await navigator.clipboard.writeText(t)}
 catch(_){const ta=document.createElement("textarea");ta.value=t;ta.style.position="fixed";ta.style.opacity="0";
  document.body.appendChild(ta);ta.select();try{document.execCommand("copy")}catch(__){}ta.remove()}
 toast(msg);
}
function credentialAccountId(m,entry,revealed){
 if(entry?.account_id)return entry.account_id;
 if(revealed?.account_id)return revealed.account_id;
 const a=(S.accounts||[]).find(x=>x.record_id===m.id||x.member_id===m.id||
  (m.user_id&&(x.user_id===m.user_id||accountIdOf(x)===m.user_id)));
 return a?accountIdOf(a):null;
}
function credManageRow(type,rec,entry,revealed,username,hasLogin){
 // Owner/super manual controls: edit username, set password,
 // regenerate default, force-change toggle. Server enforces access.
 const acctId=entry?.account_id||revealed?.account_id||"";
 const mustChange=revealed?.must_change_password??entry?.must_change_password;
 if(!hasLogin)
  return `<div class="cred-row cred-manage">
   <button type="button" class="btn small primary cred-btn" data-cred-regen="${type}:${rec.id}">Create default login</button>
   <button type="button" class="btn small cred-btn" data-cred-create="${rec.id}">Create manually</button></div>
   <div class="cred-note">Default: username = name@last-4-phone · password = name+first-4-phone. They set their own on first login.</div>`;
 return `<div class="cred-row cred-manage">
  <button type="button" class="btn small cred-btn" data-cred-username="${type}:${rec.id}" data-account-id="${esc(acctId)}" data-current-username="${esc(username)}">✎ Username</button>
  <button type="button" class="btn small cred-btn" data-cred-setpw="${type}:${rec.id}" data-account-id="${esc(acctId)}">Set password</button>
  <button type="button" class="btn small cred-btn" data-cred-regen="${type}:${rec.id}">↺ Default</button>
  <button type="button" class="btn small cred-btn ${mustChange?"primary":""}" data-cred-force="${type}:${rec.id}" data-account-id="${esc(acctId)}" data-force="${mustChange?"0":"1"}" title="Force username/password change on next login">${mustChange?"✓ Force change ON":"Force change"}</button></div>`;
}
function credentialHtml(m){
 if(!isOwner())return "";
 const entry=S.memberCreds?S.memberCreds[m.id]:null;
 const revealed=S.revealedCreds[m.id]||null;
 const username=revealed?.username||entry?.username||m.username||"";
 const state=revealed?.password_state||entry?.password_state||
  (entry?(entry.has_login===false?"no_login":"visible"):null);
 const hasLogin=revealed?.has_login??entry?.has_login;
 const userRow=username?`<div class="cred-row"><span>Username:</span><code>${esc(username)}</code>
   <button type="button" class="btn small cred-btn" data-cred-copy-user="${esc(username)}">Copy</button></div>`:"";
 if(S.memberCreds===null)
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}<div class="cred-note">Loading login details…</div></div>`;
 if(S.memberCredsError&&!entry)
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}
   <div class="cred-note">${username?"Password: — (login details unavailable right now)":"Login details unavailable right now."}</div></div>`;
 if(state==="no_login"||hasLogin===false)
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>
   <div class="cred-note">No login yet for this member.</div>
   ${credManageRow("member",m,entry,revealed,username,false)}</div>`;
 const manage=credManageRow("member",m,entry,revealed,username,true);
 if(state==="visible"){
  const shown=revealed&&revealed.password;
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}
   <div class="cred-row"><span>Password:</span><code>${shown?esc(revealed.password):"••••••"}</code>
   ${shown?`<button type="button" class="btn small cred-btn" data-cred-hide="${m.id}">🙈 Hide</button>`
          :`<button type="button" class="btn small cred-btn" data-cred-reveal="${m.id}">👁 Reveal</button>`}
   <button type="button" class="btn small cred-btn" data-cred-copy="${m.id}">Copy</button></div>${manage}</div>`;
 }
 const note=state==="changed_by_member"
  ?"Changed by member — set/reset a password to view a new one."
  :"Password hidden — set/reset a password to view a new one.";
 return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}
  <div class="cred-row"><span>Password:</span><code>Reset to view</code></div>
  <div class="cred-note">${note}</div>${manage}</div>`;
}
function staffCredentialHtml(st){
 if(!isOwner())return "";
 const entry=S.staffCreds?S.staffCreds[st.id]:null;
 const revealed=S.revealedCreds["staff:"+st.id]||null;
 const username=revealed?.username||entry?.username||st.username||"";
 const state=revealed?.password_state||entry?.password_state||
  (entry?(entry.has_login===false?"no_login":"visible"):null);
 const hasLogin=revealed?.has_login??entry?.has_login;
 const userRow=username?`<div class="cred-row"><span>Username:</span><code>${esc(username)}</code>
   <button type="button" class="btn small cred-btn" data-cred-copy-user="${esc(username)}">Copy</button></div>`:"";
 if(S.staffCreds===null)
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}<div class="cred-note">Loading login details…</div></div>`;
 if(state==="no_login"||hasLogin===false)
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>
   <div class="cred-note">No login yet for this staff member.</div>
   ${credManageRow("staff",st,entry,revealed,username,false)}</div>`;
 const manage=credManageRow("staff",st,entry,revealed,username,true);
 if(state==="visible"){
  const shown=revealed&&revealed.password;
  return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}
   <div class="cred-row"><span>Password:</span><code>${shown?esc(revealed.password):"••••••"}</code>
   ${shown?`<button type="button" class="btn small cred-btn" data-cred-hide="staff:${st.id}">🙈 Hide</button>`
          :`<button type="button" class="btn small cred-btn" data-cred-reveal="staff:${st.id}">👁 Reveal</button>`}
   <button type="button" class="btn small cred-btn" data-cred-copy="staff:${st.id}">Copy</button></div>${manage}</div>`;
 }
 const note=state==="changed_by_member"
  ?"Changed by staff member — set/reset a password to view a new one."
  :"Password hidden — set/reset a password to view a new one.";
 return `<div class="cred-box"><div class="cred-title">🔑 Login</div>${userRow}
  <div class="cred-row"><span>Password:</span><code>Reset to view</code></div>
  <div class="cred-note">${note}</div>${manage}</div>`;
}
async function fetchGyms(){if(!isSuper())return;try{const data=await invokeFn("gym-admin",{action:"list_gyms"});S.gyms=listFrom(data,"gyms");S.gymsError=""}catch(err){S.gymsError=err.message||"Could not load gyms."}}
function stashLoginContext(ctx){try{sessionStorage.setItem("7df_login_context",JSON.stringify(ctx))}catch(_){}}
function readLoginContext(){try{return JSON.parse(sessionStorage.getItem("7df_login_context")||"null")}catch(_){return null}}
function clearLoginContext(){try{sessionStorage.removeItem("7df_login_context")}catch(_){}}
S.posCart=[];
S.ui={waTab:'queue',waFilter:'all',dashTab:'overview',memberTab:'view',memberPlan:'',memberGender:'',memberSort:'name',memberShown:50,leadTab:'view',report:'all-membership',repFrom:'',repTo:'',attDate:null,classTab:'manage',engTab:'diet',generalTab:'inventory',dietType:'All',invTab:'product',navOpen:{},attTab:'all',oldTab:'diet',dietView:'saved',workoutView:'saved',repPreset:'all',repEntries:'100',repSearch:'',memberPreset:'all',memberFrom:'',memberTo:'',memberEntries:'50',memberDue:'',memberDetails:'',offerEntries:'10',feedbackEntries:'10'};
const myMember=()=>S.data.members.find(m=>m.user_id===S.user?.id)||null;
// Member details completion: 5 core fields (email optional, not counted).
const DETAILS_FIELDS=[["photo_url","Photo"],["address","Address"],["date_of_birth","Date of birth"],["gender","Gender"],["emergency","Emergency contact"]];
function memberDetailsStatus(m){
 if(!m)return{done:0,total:5,pct:0,missing:DETAILS_FIELDS.map(f=>f[1]),complete:false};
 const has={photo_url:!!m.photo_url,address:!!String(m.address||"").trim(),
  date_of_birth:!!m.date_of_birth,gender:!!String(m.gender||"").trim(),
  emergency:!!(String(m.emergency_name||"").trim()&&String(m.emergency_phone||"").trim())};
 const missing=DETAILS_FIELDS.filter(f=>!has[f[0]]).map(f=>f[1]);
 const done=5-missing.length;
 return{done,total:5,pct:Math.round(done*100/5),missing,complete:done===5};
}
const detailsSkipKey=()=>"7df_details_skipped_"+(S.user?.id||"");
function detailsBannerHtml(m){
 const st=memberDetailsStatus(m);if(st.complete)return"";
 return `<div class="details-banner" role="status">
  <div class="details-banner-main"><strong>📝 Complete your details — ${st.pct}% done</strong>
  <span>Missing: ${esc(st.missing.join(", "))}. Fill these so the gym can reach you and wish you on your birthday.</span>
  <span class="details-track"><i style="width:${st.pct}%"></i></span></div>
  <button class="btn primary" type="button" data-open-details>Complete now</button></div>`;
}
const memberName=id=>S.data.members.find(m=>m.id===id)?.name||"Member";
const staffName=id=>(S.data.staff.find(s=>s.id===id)||S.data.directory.find(s=>s.id===id))?.name||"—";
const PERMS=[["can_manage_enquiries","Enquiries & CRM"],["can_manage_members","Members directory"],["can_collect_fees","Fee collection & receipts"],["can_scan_attendance","QR gate scanner & attendance logs"],["can_override_attendance","Override expired/frozen entry"],["can_assign_plans","Workout & diet builder"],["can_use_pos","Supplement store & POS"],["classes","Classes & bookings"],["notices","Notices"],["notifications","Expiry reminders"],["tasks","Assigned tasks"],["can_view_financials","Financial reports & cash flow (sensitive)"],["can_view_salary","View own salary details (sensitive)"],["website","Website editor"]];
const myStaff=()=>S.data.staff.find(x=>x.user_id===S.user?.id)||null;
const PAGE_PERM={members:"can_manage_members",checkin:"can_scan_attendance",attendance:"can_scan_attendance",payments:"can_collect_fees",memberships:"can_assign_plans",store:"can_use_pos",classes:"classes",leads:"can_manage_enquiries",notices:"notices",notifications:"notifications",tasks:"tasks",reports:"can_view_financials",website:"website",engagement:"can_assign_plans",general:"can_use_pos",ggmsreports:"can_view_financials",whatsapp:"notifications"};
const hasPerm=k=>{
 if(isOwner())return true;
 const p=myStaff()?.permissions||{};
 const aliases={members:["can_manage_members","members"],checkin:["can_scan_attendance","attendance"],attendance:["can_scan_attendance","attendance"],payments:["can_collect_fees","payments"],memberships:["can_assign_plans","plans"],leads:["can_manage_enquiries","leads"],pos:["can_use_pos","pos"],reports:["can_view_financials","reports"]};
 return (aliases[k]||[k]).some(key=>p[key]===true);
};
const canPage=pg=>isOwner()||S.role!=="staff"||["overview","staffprofile","myprofile"].includes(pg)||(pg==="general"&&(hasPerm("can_use_pos")||hasPerm("notices")||hasPerm("website")||hasPerm("classes")||hasPerm("leads")))||(pg==="engagement"&&hasPerm("can_assign_plans"))||hasPerm(PAGE_PERM[pg]||pg);
const assignedMembers=id=>S.data.members.filter(m=>m.trainer_id===id);
const staffToday=id=>S.data.staffAttendance.find(a=>a.staff_id===id&&a.attendance_date===today());
const staffMonthAtt=(id,month=today().slice(0,7))=>S.data.staffAttendance.filter(a=>a.staff_id===id&&a.attendance_date.slice(0,7)===month);
const staffDayCounts=(id,month)=>{const a=staffMonthAtt(id,month);return{full:a.filter(x=>!x.day_type||x.day_type==="Full day").length,half:a.filter(x=>x.day_type==="Half day").length,absent:a.filter(x=>x.day_type==="Absent").length,leave:a.filter(x=>x.day_type==="Leave").length}};
const salaryCalc=(st,month=today().slice(0,7))=>{const c=staffDayCounts(st.id,month),gross=Number(st.salary||0),perDay=gross/30,deduction=Math.round(perDay*(c.half*.5+c.absent));return{...c,gross,deduction,net:Math.max(0,gross-deduction)}};
const planName=m=>S.data.plans.find(p=>p.id===m.plan_id)?.name||m.plan||"No plan";
const memberCode=m=>m.member_code||("7DF-"+String(m.id).slice(0,6).toUpperCase());
const qrValue=m=>"7DF:"+ (m.qr_token||memberCode(m));
const ageOf=m=>{if(m.date_of_birth){const d=new Date(m.date_of_birth+"T00:00:00"),n=new Date();let a=n.getFullYear()-d.getFullYear();if(n<new Date(n.getFullYear(),d.getMonth(),d.getDate()))a--;return a}return m.age??null};
const isExpired=m=>{const d=daysLeft(m.expiry_date);return m.status==="Expired"||(d!==null&&d<0)};
const isActiveMember=m=>m.status==="Active"&&!isExpired(m);
const lastVisit=id=>S.data.attendance.filter(a=>a.member_id===id).sort((a,b)=>b.checkin_date.localeCompare(a.checkin_date))[0]?.checkin_date||null;
const payNet=p=>(p.payment_type==="Refund"?-1:1)*Number(p.amount||0);
const collection=list=>list.reduce((sum,p)=>sum+payNet(p),0);
function latestDuePayments(list){
 const byPeriod=new Map();
 for(const p of list||[]){
  if(p.payment_type==="Refund")continue;
  const key=String(p.member_id||"")+"|"+String(p.period_start||"")+"|"+String(p.period_end||"");
  const stamp=String(p.created_at||p.paid_on||"");
  const prior=byPeriod.get(key);
  if(!prior||stamp>=prior.stamp)byPeriod.set(key,{row:p,stamp});
 }
 return [...byPeriod.values()].map(x=>x.row);
}
const pendingOf=m=>{
 if(S.role==="staff"&&m.due_amount!==undefined&&m.due_amount!==null)return Number(m.due_amount||0);
 return latestDuePayments(S.data.payments.filter(p=>p.member_id===m.id)).reduce((sum,p)=>sum+Number(p.due_amount||0),0);
};
const totalPending=()=>{
 if(S.role==="staff"&&(hasPerm("payments")||hasPerm("reports")))return S.data.members.reduce((sum,m)=>sum+Number(m.due_amount||0),0);
 return latestDuePayments(S.data.payments).reduce((sum,p)=>sum+Number(p.due_amount||0),0);
};
const phoneDigits=v=>String(v||"").replace(/\D/g,"").replace(/^0/,"");
const waLink=(phone,msg)=>"https://wa.me/"+(phoneDigits(phone).length===10?"91"+phoneDigits(phone):phoneDigits(phone))+"?text="+encodeURIComponent(msg);
const smsLink=(phone,msg)=>"sms:"+(phoneDigits(phone).length===10?"+91"+phoneDigits(phone):phoneDigits(phone))+"?&body="+encodeURIComponent(msg);
function memberAvatar(m,size=44){return m.photo_url?`<img class="member-photo" style="width:${size}px;height:${size}px" src="${esc(m.photo_url)}" alt="">`:`<span class="member-photo fallback" style="width:${size}px;height:${size}px">${esc((m.name||"?")[0])}</span>`}
function qrSVG(m,size=180){try{if(typeof qrcode==="undefined")throw 0;const q=qrcode(0,"M");q.addData(qrValue(m));q.make();return q.createSvgTag({cellSize:Math.max(3,Math.floor(size/q.getModuleCount())),margin:8,scalable:true})}catch(e){return `<div class="qr-fallback">${esc(memberCode(m))}<small>QR library offline — use Member ID</small></div>`}}
function toast(msg){$("toast").textContent=msg;$("toast").classList.remove("hidden");setTimeout(()=>$("toast").classList.add("hidden"),3200)}
function statusPill(s){const c=/active|booked|done|converted|paid/i.test(s||"")?"":/expir|due|new|open|trial/i.test(s||"")?"warn":/inactive|cancel|lost|expired/i.test(s||"")?"bad":"grey";return `<span class="pill ${c}">${esc(s||"—")}</span>`}
function expiryPill(m){const d=daysLeft(m.expiry_date);if(d===null)return statusPill(m.status);if(d<0)return `<span class="pill bad">Expired ${Math.abs(d)}d ago</span>`;if(d<=7)return `<span class="pill warn">Expires in ${d}d</span>`;return `<span class="pill">Active · ${d}d left</span>`}

/* ---------- Entity form definitions ---------- */
const memberOpts=()=>S.data.members.map(m=>({v:m.id,l:m.name+" · "+m.phone}));
const trainingMemberOpts=()=> (isOwner()?S.data.members:S.role==="member"?(myMember()?[myMember()]:[]):assignedMembers(myStaff()?.id)).map(m=>({v:m.id,l:m.name+" · "+m.phone}));
const staffOpts=()=>S.data.staff.concat(S.data.directory.filter(d=>!S.data.staff.find(s=>s.id===d.id))).map(s=>({v:s.id,l:s.name+(s.role?" · "+s.role:"")}));
const planOpts=()=>S.data.plans.map(p=>({v:p.id,l:`${p.name} — ${money(p.price)} / ${p.duration}d`}));
const ENT={
 member:{table:"members",label:"Member",fields:[["name","Member name","text",1],["phone","Mobile number","tel",1],["photo_url","Member photo","photo",0,null,"wide"],["member_code","Member ID (blank = auto)","text"],["email","Contact email (optional)","email"],["date_of_birth","Date of birth (birthday wishes)","date"],["age","Age","number"],["gender","Gender","select",0,()=>["Female","Male","Other","Prefer not to say"].map(v=>({v,l:v}))],["address","Address","textarea",0,null,"wide"],["plan_id","Membership plan","select",0,planOpts],["trainer_id","Trainer","select",0,staffOpts],["join_date","Joining date","date"],["start_date","Membership start date","date"],["expiry_date","Membership expiry date","date"],["status","Active / Inactive status","select",0,()=>["Active","Frozen","Expired","Inactive"].map(v=>({v,l:v}))],["goal","Goal","text"],["emergency_name","Emergency contact name","text"],["emergency_phone","Emergency contact number","tel"],["notes","Notes","textarea",0,null,"wide"],["category","Membership category","select",0,()=>["Regular","VIP","PT","GroupX","Sports"].map(v=>({v,l:v}))],["batch","Batch / timing group","text"],["referred_by_name","Referred by (name)","text"],["referred_by_member_id","Referred by member","select",0,memberOpts],["initial_total_fee","Initial membership fee (₹)","number"],["initial_paid_amount","Paid today (₹)","number"],["initial_payment_method","Payment method","select",0,()=>["Cash","UPI","Card","Bank transfer"].map(v=>({v,l:v}))]]},
 staff:{table:"staff",label:"Staff / Trainer",fields:[["name","Full name","text",1],["phone","Mobile number","tel",1],["photo_url","Photo","photo",0,null,"wide"],["email","Contact email (optional)","email"],["role","Staff role","select",1,()=>["Owner","Manager","Trainer","Front Desk","Cleaner","Other"].map(v=>({v,l:v}))],["date_of_birth","Date of birth","date"],["joining_date","Joining date","date"],["address","Address","textarea",0,null,"wide"],["emergency_name","Emergency contact","text"],["emergency_phone","Emergency phone","tel"],["salary","Monthly salary (₹) — owner only","number"],["salary_day","Salary day of month","number"],["specialty","Specialty (trainers)","text"],["bio","Trainer profile bio (website)","textarea",0,null,"wide"],["is_trainer","Is a trainer","checkbox"],["is_public","Show trainer on website","checkbox"],["status","Status","select",0,()=>["Active","Inactive"].map(v=>({v,l:v}))],
 ["perm_can_manage_enquiries","Permission: Enquiries & CRM","checkbox"],["perm_can_manage_members","Permission: Members directory","checkbox"],["perm_can_collect_fees","Permission: Fee collection & receipts","checkbox"],["perm_can_scan_attendance","Permission: QR scanner & attendance","checkbox"],["perm_can_override_attendance","Permission: Override expired/frozen entry","checkbox"],["perm_can_assign_plans","Permission: Workout & diet builder","checkbox"],["perm_can_use_pos","Permission: Store POS","checkbox"],["perm_can_view_financials","Permission: Financial reports & cash flow (sensitive)","checkbox"],["perm_can_view_salary","Permission: View own salary details (sensitive)","checkbox"],["perm_classes","Permission: Classes","checkbox"],["perm_notices","Permission: Notices","checkbox"],["perm_notifications","Permission: Expiry reminders","checkbox"],["perm_tasks","Permission: Assigned tasks","checkbox"],["perm_website","Permission: Website Editor","checkbox"]]},
 expense:{table:"expenses",label:"Operating Expense",fields:[["category","Expense category","select",1,()=>["Rent","Electricity","Equipment","Maintenance","Cleaning","Staff welfare","Marketing","Other"].map(v=>({v,l:v}))],["description","Description","text",1],["vendor","Vendor / paid to","text"],["amount","Amount (₹)","number",1],["payment_method","Payment method","select",1,()=>["Cash","UPI","Card","Bank transfer","Online","Other"].map(v=>({v,l:v}))],["expense_date","Expense date","date",1],["notes","Notes","textarea",0,null,"wide"]]},
 inventory:{table:"inventory_items",label:"Inventory Item",fields:[["name","Product name","text",1],["sku","SKU / barcode","text"],["category","Category","select",1,()=>["Supplements","Protein","Accessories","Apparel","Drinks","Other"].map(v=>({v,l:v}))],["purchase_price","Purchase price (₹)","number",1],["selling_price","Selling price (₹)","number",1],["stock_qty","Opening / current stock","number",1],["low_stock_at","Low-stock alert at","number"],["is_active","Available for sale","checkbox"]]},
 salary:{table:"salary_payments",label:"Salary Payment",fields:[["staff_id","Staff / Trainer","select",1,staffOpts],["amount","Salary amount (₹)","number",1],["salary_month","Salary month (YYYY-MM)","text",1],["method","Method","select",0,()=>["Bank transfer","UPI","Cash","Online","Other"].map(v=>({v,l:v}))],["paid_on","Paid on","date"],["status","Status","select",0,()=>["Paid","Pending"].map(v=>({v,l:v}))],["gross_amount","Gross salary (₹)","number"],["deduction_amount","Half-day / absent deduction (₹)","number"],["half_days","Half days","number"],["absent_days","Absent days","number"],["note","Note","text",0,null,"wide"],["tax_amount","Tax amount ₹ (blank = auto from plan)","number"],["incentive_amount","Incentive ₹ (blank = auto)","number"],["sold_by_staff_id","Sold by staff","select",0,staffOpts],["payment_source","Source","select",0,()=>["Counter","Online","POS","Upgrade","Other"].map(v=>({v,l:v}))]]},
 plan:{table:"plans",label:"Plan",fields:[["name","Plan name","text",1],["plan_type","Plan type","select",1,()=>["Monthly","3 Months","6 Months","Yearly","Custom"].map(v=>({v,l:v}))],["price","Plan price (₹)","number",1],["duration","Duration (days) — Monthly 30 · 3M 90 · 6M 180 · Yearly 365","number",1],["description","Description","text",0,null,"wide"],["features","Features (comma separated)","textarea",0,null,"wide"],["is_public","Show on website","checkbox"],["is_active","Active","checkbox"],["is_popular","Popular plan badge","checkbox"],["sort_order","Website order (1 first)","number"],["category","Membership category","select",0,()=>["Regular","VIP","PT","GroupX","Sports"].map(v=>({v,l:v}))],["admission_fee","Admission fee (₹)","number"],["tax_rate","Tax / GST % on this plan","number"],["incentive_percent","Sales incentive %","number"]]},
 payment:{table:"payments",label:"Payment",fields:[["member_id","Member","select",1,memberOpts],["payment_type","Payment type","select",1,()=>["Membership fee","Refund","Other"].map(v=>({v,l:v}))],["total_fee","Total fee (₹)","number"],["amount","Amount paid / refunded (₹)","number",1],["method","Method","select",0,()=>["Cash","UPI","Online","Card","Bank transfer","Other"].map(v=>({v,l:v}))],["paid_on","Paid on","date"],["period_start","Membership period start","date"],["period_end","Membership period end / expiry","date"],["note","Note","text",0,null,"wide"]]},
 class:{table:"classes",label:"Class",fields:[["name","Class name","text",1],["category","Scheduling category","select",0,()=>(S.data.classCategories||[]).map(c=>({v:c.name,l:c.name}))],["image_url","Class image (upload or leave blank)","photo",0,null,"wide"],["weekday","Day","select",1,()=>DAYS.map((l,v)=>({v,l}))],["starts_at","Starts","time",1],["ends_at","Ends","time"],["trainer_id","Trainer","select",0,staffOpts],["capacity","Capacity","number"],["description","Description","textarea",0,null,"wide"],["is_public","Show on website","checkbox"],["is_active","Active","checkbox"]]},
 lead:{table:"leads",label:"Enquiry",fields:[["name","Name","text",1],["phone","Phone","tel",1],["email","Email","email"],["interest","Goal / Interested in","text"],["preferred_date","Preferred trial date","date"],["follow_up_date","Next follow-up date","date"],["assigned_to","Assigned staff member","select",0,staffOpts],["source","Enquiry source","select",0,()=>["Walk-in","Phone","Instagram","Google","Referral","Website","Other"].map(v=>({v,l:v}))],["status","Lead temperature / status","select",0,()=>["New","Hot","Warm","Cold","Contacted","Trial booked","Converted","Lost","Uninterested"].map(v=>({v,l:v}))],["category","Enquiry category","select",0,()=>["General","Membership","PT","GroupX","Sports","Trial","Offer"].map(v=>({v,l:v}))],["booking_date","Trial / visit booking date","date"],["booking_time","Booking time","text"],["message","Notes","textarea",0,null,"wide"]]},
 notice:{table:"notices",label:"Notice",fields:[["title","Title","text",1, null,"wide"],["body","Message","textarea",1,null,"wide"],["audience","Audience","select",0,()=>[{v:"all",l:"Everyone"},{v:"member",l:"Members"},{v:"staff",l:"Staff"},{v:"owner",l:"Owner"}]],["is_public","Show on website","checkbox"],["published","Published","checkbox"]]},
 task:{table:"tasks",label:"Task",fields:[["title","Task","text",1,null,"wide"],["details","Details","textarea",0,null,"wide"],["assigned_to","Assign to","select",0,staffOpts],["due_date","Due date","date"],["status","Status","select",0,()=>["Open","Done"].map(v=>({v,l:v}))]]},
 workout:{table:"workout_plans",label:"Workout Plan",fields:[["member_id","Assigned member","select",1,trainingMemberOpts],["days_per_week","Days per week","number"],["title","Programme title","text",1],["details","Workout details · days, exercises, sets, reps and notes","textarea",0,null,"wide"],["starts_on","Start date","date"],["ends_on","End date","date"]]},
 diet:{table:"diet_plans",label:"Diet Plan",fields:[["member_id","Assigned member","select",1,trainingMemberOpts],["diet_type","Diet type","select",0,()=>["Vegan","Vegetarian","Non-Vegetarian","Eggetarian"].map(v=>({v,l:v}))],["title","Nutrition plan title","text",1],["details","Meal-wise diet · breakfast, lunch, dinner, snacks and notes","textarea",0,null,"wide"],["calories","Daily calories (kcal)","number"],["starts_on","Start date","date"],["ends_on","End date","date"]]},
 measurement:{table:"body_measurements",label:"Body Progress",fields:[["member_id","Member","select",1,trainingMemberOpts],["measured_on","Measurement date","date",1],["weight_kg","Weight (kg)","number"],["height_cm","Height (cm)","number"],["body_fat_pct","Body fat (%)","number"],["chest_cm","Chest (cm)","number"],["waist_cm","Waist (cm)","number"],["hips_cm","Hips (cm)","number"],["biceps_cm","Biceps (cm)","number"],["thighs_cm","Thighs (cm)","number"],["arms_cm","Arms (cm)","number"],["notes","Trainer notes","textarea",0,null,"wide"]]},
 progressPhoto:{table:"progress_photos",label:"Progress Photo",fields:[["member_id","Member","select",1,trainingMemberOpts],["photo_url","Photo","photo",1,null,"wide"],["photo_type","Photo type","select",1,()=>["Before","After","Progress"].map(v=>({v,l:v}))],["taken_on","Photo date","date",1]]},
 dietTemplate:{table:"diet_templates",label:"Diet Plan",fields:[["name","Diet plan name","text",1],["diet_type","Diet type","select",1,()=>["Vegan","Vegetarian","Non-Vegetarian","Eggetarian"].map(v=>({v,l:v}))],["calories","Daily calories (kcal)","number"],["details","Meal-wise plan · breakfast, lunch, dinner, snacks","textarea",0,null,"wide"],["remark","Remark","text",0,null,"wide"]]},
 workoutTemplate:{table:"workout_templates",label:"Workout Plan",fields:[["name","Workout plan name","text",1],["days_per_week","Days per week","number"],["details","Weekly programme · days, exercises, sets, reps","textarea",0,null,"wide"],["remark","Remark","text",0,null,"wide"]]},
 gymEvent:{table:"gym_events",label:"Event",fields:[["title","Event title","text",1],["event_date","Event date","date",1],["event_time","Time","text"],["location","Location","text"],["is_promotion","Promotion event","checkbox"],["description","Description","textarea",0,null,"wide"]]},
 offer:{table:"offers_gallery",label:"Offer / Gallery Image",fields:[["name","Image / offer name","text",1],["item_type","Type","select",1,()=>[{v:"offer",l:"Offer"},{v:"gallery",l:"Gallery"}]],["image_url","Image","photo",0,null,"wide"],["description","Description","textarea",0,null,"wide"],["is_public","Show to members / public","checkbox"]]},
 feedback:{table:"feedback",label:"Feedback",fields:[["name","Name","text",1],["mobile","Mobile","tel"],["email","Email","email"],["message","Feedback","textarea",1,null,"wide"],["status","Status","select",0,()=>["New","Read","Resolved"].map(v=>({v,l:v}))]]},
 purchase:{table:"inventory_purchases",label:"Purchase",fields:[["item_id","Product","select",1,()=>S.data.inventoryItems.map(x=>({v:x.id,l:x.name+" · stock "+x.stock_qty}))],["supplier","Supplier","text"],["quantity","Quantity","number",1],["unit_cost","Unit cost (₹)","number",1],["purchased_on","Purchase date","date"],["note","Note","text",0,null,"wide"]]},
 classCategory:{table:"class_categories",label:"Scheduling Category",fields:[["name","Category name","text",1],["description","Description","textarea",0,null,"wide"]]}
};

/* ---------- Navigation by role ---------- */
const NAV={
 gate:[["overview","◫","Management access"]],
 owner:[["overview","◫","Dashboard"],["members","♙","Members"],["memberships","▤","Plans & Training"],["leads","✉","Enquiries"],["whatsapp","💬","WhatsApp Automation"],["payments","₹","Finance & Reports"],["store","▣","Store & POS"],["ggmsreports","📊","Reports"],["checkin","✓","Attendance & QR"],["classes","◷","Classes & Booking"],["engagement","♜","Diet · Workout · Measure"],["general","▦","Events · Offers · QR"],["staff","♟","Staff & Permissions"],["accounts","♙","Accounts"],["myprofile","☺","My Profile"],["settings","⚙","Settings & Migration"]],
 super_admin:[["global","◎","Global Admin"],["overview","◫","Dashboard"],["members","♙","Members"],["memberships","▤","Plans & Training"],["leads","✉","Enquiries"],["whatsapp","💬","WhatsApp Automation"],["payments","₹","Finance & Reports"],["store","▣","Store & POS"],["ggmsreports","📊","Reports"],["checkin","✓","Attendance & QR"],["classes","◷","Classes & Booking"],["engagement","♜","Diet · Workout · Measure"],["general","▦","Events · Offers · QR"],["staff","♟","Staff & Permissions"],["accounts","♙","Accounts"],["myprofile","☺","My Profile"],["settings","⚙","Settings & Migration"]],
 staff:[["overview","◫","My Dashboard"],["store","▣","Store POS"],["leads","✉","Enquiries"],["members","♙","Members Directory"],["checkin","✓","QR Gate & Attendance"],["memberships","▤","Plans"],["engagement","♜","Diet · Workout · Measure"],["payments","₹","Fee Collection"],["classes","◷","Classes"],["ggmsreports","📊","Reports"],["general","▦","Events · Offers · QR"],["tasks","☑","My Tasks"],["whatsapp","💬","WhatsApp Automation"],["myprofile","☺","My Profile"],["notices","📣","Notices"]],
 member:[["overview","◫","Home"],["training","♜","My Training"],["classes","◷","Classes & Booking"],["attendance","✓","My Attendance / QR"],["payments","₹","Payments & Dues"],["notices","📣","Notices"],["myprofile","☺","My Profile"]]
};
const TITLES={overview:"Overview",store:"Store & POS",checkin:"Attendance",members:"Members",payments:"Finance & Reports",classes:"Classes",staff:"Staff & Permissions",memberships:"Plans & Training",leads:"Leads / Free Trials",notices:"Notices",tasks:"Tasks",reports:"Reports & Analytics",settings:"Settings & Migration",attendance:"Attendance",training:"My Training",notifications:"Expiry Reminders",staffprofile:"My Staff Profile",profile:"My Profile",website:"Website Editor",store:"Store & POS",people:"Accounts",accounts:"Accounts",global:"Global Admin",engagement:"Diet · Workout · Measurement",general:"Events · Offers · QR · Feedback",ggmsreports:"Reports",myprofile:"My Profile",whatsapp:"WhatsApp Automation"};
const NAV_GROUPS={global:"WORKSPACE",overview:"WORKSPACE",members:"MEMBERS",memberships:"MEMBERS",leads:"COMMUNICATE",whatsapp:"COMMUNICATE",notices:"COMMUNICATE",payments:"BILLING",store:"BILLING",ggmsreports:"ANALYTICS",checkin:"OPERATIONS",classes:"OPERATIONS",engagement:"ENGAGEMENT",general:"FINANCE",staff:"GENERAL",accounts:"GENERAL",tasks:"GENERAL",settings:"GENERAL",myprofile:"GENERAL",training:"MY GYM",attendance:"MY GYM"};
/* ---- GGMS menu tree (design9): dark navy, coloured icon chips,
   expandable bullet sub-options deep-linking to page/tab/filter ---- */
function navTree(){
 let R=[];try{R=REPORTS.map(([v,l])=>[l,"ggmsreports|report="+v])}catch(_){}
 const tree=[
  ["WORKSPACE",[
   {id:"dash",label:"Dashboard",icon:"◫",color:"blue",page:"overview"},
   ...(isSuper()?[{id:"global",label:"Global Admin",icon:"◎",color:"slate",page:"global"}]:[])]],
  ["MEMBERS",[
   {id:"membership",label:"Membership",icon:"♙",color:"blue",page:"members",subs:[
     ["Add Member","members|memberTab=view;_add=member"],
     ["Live Memberships","members|memberTab=live"],["VIP Memberships","members|memberTab=vip"],
     ["PT Subscriptions","members|memberTab=pt"],["GroupX Subscriptions","members|memberTab=groupx"],
     ["Sports Subscriptions","members|memberTab=sports"],["Expired Memberships","members|memberTab=expired"],
     ["Upgrade Plan","members|memberTab=upgrade"],["Blocked Memberships","members|memberTab=blocked"],
     ["Deleted Memberships","members|memberTab=deleted"]]},
   {id:"memberprofile",label:"Member Profile",icon:"☺",color:"blue",page:"members",deep:"members|memberTab=view"}]],
  ["COMMUNICATE",[
   {id:"enquiry",label:"Enquiry",icon:"✉",color:"green",page:"leads",subs:[
     ["Add Enquiry","leads|leadTab=view;_add=lead"],["Bulk Enquiry Upload","leads|leadTab=bulk"],
     ["View Enquiry","leads|leadTab=view"],["View Booking","leads|leadTab=booking"],
     ["Today's Followups","leads|leadTab=today"],["Delayed Followup","leads|leadTab=delayed"],
     ["Uninterested Enquiry","leads|leadTab=uninterested"],["Category Wise Enquiry","leads|leadTab=category"]]},
   {id:"whatsapp",label:"WhatsApp Automation",icon:"💬",color:"teal",page:"whatsapp"},
   {id:"notices",label:"Notices",icon:"📣",color:"slate",page:"notices"}]],
  ["BILLING",[
   {id:"payments",label:"Payments & Fees",icon:"₹",color:"green",page:"payments"},
   {id:"plans",label:"Membership Plans",icon:"▤",color:"blue",page:"memberships"},
   {id:"store",label:"Store & POS",icon:"▣",color:"slate",page:"store"},
   {id:"expenses",label:"Expenses",icon:"🧾",color:"red",page:"ggmsreports",deep:"ggmsreports|report=profit-loss"}]],
  ["ANALYTICS",[
   {id:"reports",label:"Reports",icon:"📊",color:"purple",page:"ggmsreports",subs:R}]],
  ["OPERATIONS",[
   {id:"attendance",label:"Attendance",icon:"✓",color:"red",page:"checkin",subs:[
     ["Add Attendance","checkin|attTab=add"],["Today's Attendance","checkin|attTab=today"],
     ["Date-wise Attendance","checkin|attTab=date"],["View Attendance","checkin|attTab=view"]]},
   {id:"classes",label:"Class Booking",icon:"◷",color:"red",page:"classes",subs:[
     ["Scheduling Category","classes|classTab=category"],["Scheduling Plan","classes|classTab=plan"],
     ["Manage Class","classes|classTab=manage"],["Booking Calendar","classes|classTab=calendar"],
     ["Manage Booking","classes|classTab=booking"],["Booking Report","classes|classTab=report"]]}]],
  ["ENGAGEMENT",[
   {id:"diet",label:"Diet Plan Adv",icon:"🥗",color:"pink",page:"engagement",deep:"engagement|engTab=diet"},
   {id:"assigndiet",label:"Assign Diet Plan",icon:"🥗",color:"pink",page:"engagement",deep:"engagement|engTab=assign-diet"},
   {id:"workout",label:"Workout Plan Adv",icon:"🏋️",color:"pink",page:"engagement",deep:"engagement|engTab=workout"},
   {id:"assignworkout",label:"Assign Workout Plan",icon:"🏋️",color:"pink",page:"engagement",deep:"engagement|engTab=assign-workout"},
   {id:"measure",label:"Measurement Adv",icon:"📏",color:"pink",page:"engagement",deep:"engagement|engTab=measurement"},
   {id:"old",label:"Old",icon:"↩",color:"pink",page:"engagement",subs:[
     ["Diet Plan","engagement|engTab=old;oldTab=diet"],
     ["Measurement","engagement|engTab=old;oldTab=measurement"],
     ["Workout Plan","engagement|engTab=old;oldTab=workout"]]}]],
  ["FINANCE",[
   {id:"events",label:"Events Management",icon:"📅",color:"teal",page:"general",subs:[
     ["Add Events","general|generalTab=events;_add=gymEvent"],
     ["Manage Events","general|generalTab=events"]]}]],
  ["GENERAL",[
   {id:"inventory",label:"Inventory Management",icon:"▦",color:"slate",page:"general",subs:[
     ["Manage Product","general|generalTab=inventory;invTab=product"],
     ["Manage Purchase","general|generalTab=inventory;invTab=purchase"],
     ["Manage Sale","general|generalTab=inventory;invTab=sale"],
     ["Reports","general|generalTab=inventory;invTab=reports"]]},
   {id:"attqr",label:"Attendance QR Code",icon:"▩",color:"slate",page:"general",deep:"general|generalTab=attendance-qr"},
   {id:"gymqr",label:"Gym QR Code",icon:"▩",color:"slate",page:"general",deep:"general|generalTab=gym-qr"},
   {id:"offers",label:"Offers/Gallery",icon:"🖼",color:"slate",page:"general",deep:"general|generalTab=offers"},
   {id:"feedback",label:"Manage Feedback",icon:"✎",color:"slate",page:"general",deep:"general|generalTab=feedback"}]],
  ["MANAGE",[
   {id:"staff",label:"Staff & Permissions",icon:"♟",color:"slate",page:"staff"},
   {id:"accounts",label:"Accounts",icon:"♙",color:"blue",page:"accounts"},
   {id:"website",label:"Website Editor",icon:"🌐",color:"teal",page:"website"},
   {id:"tasks",label:"Team Tasks",icon:"☑",color:"slate",page:"tasks"},
   {id:"settings",label:"Settings & Migration",icon:"⚙",color:"slate",page:"settings"}]],
  ["ACCOUNT",[
   {id:"myprofile",label:"My Profile",icon:"☺",color:"green",page:"myprofile"}]]
 ];
 if(S.role==="member")return [["MY GYM",[
   {id:"dash",label:"Home",icon:"◫",color:"blue",page:"overview"},
   {id:"training",label:"My Training",icon:"🏋️",color:"pink",page:"training"},
   {id:"classes",label:"Classes & Booking",icon:"◷",color:"red",page:"classes"},
   {id:"attendance",label:"My Attendance / QR",icon:"✓",color:"red",page:"attendance"},
   {id:"payments",label:"Payments & Dues",icon:"₹",color:"green",page:"payments"},
   {id:"notices",label:"Notices",icon:"📣",color:"slate",page:"notices"},
   {id:"myprofile",label:"My Profile",icon:"☺",color:"green",page:"myprofile"}]]];
 if(S.role==="gate")return [["WORKSPACE",[{id:"dash",label:"Management access",icon:"◫",color:"blue",page:"overview"}]]];
 return tree.map(([g,items])=>[g,items.filter(it=>canPage(it.page))]).filter(([,items])=>items.length);
}
function navAllowedPages(){return navTree().flatMap(([,items])=>items.map(i=>i.page))}
function deepActive(deep){
 const [page,qs]=String(deep).split("|");if(S.page!==page)return false;
 return (qs||"").split(";").filter(x=>x&&!x.startsWith("_add")).every(pair=>{
  const [k,v]=pair.split("=");return String(S.ui[k]??"")===v});
}
function renderNav(){
 const tree=navTree();
 S.ui.navOpen=S.ui.navOpen||{};
 const itemHtml=it=>{
  const hasSubs=it.subs&&it.subs.length;
  const subActive=hasSubs&&it.subs.some(([,d])=>deepActive(d));
  const selfActive=it.deep?deepActive(it.deep):(!hasSubs&&S.page===it.page);
  const active=selfActive||subActive;
  const open=hasSubs&&(S.ui.navOpen[it.id]!==undefined?S.ui.navOpen[it.id]:active);
  const main=hasSubs
   ?`<button class="nav-btn ${active?"active":""}" data-navparent="${it.id}" data-page="${it.page}" aria-expanded="${open}"><span class="nav-chip chip-${it.color}">${it.icon}</span><span class="nav-text">${it.label}</span><span class="nav-chev">${open?"▾":"▸"}</span></button>`
   :`<button class="nav-btn ${active?"active":""}" ${it.deep?`data-navdeep="${it.deep}"`:`data-nav="${it.page}"`} aria-current="${active?"page":"false"}"><span class="nav-chip chip-${it.color}">${it.icon}</span><span class="nav-text">${it.label}</span></button>`;
  const subs=hasSubs&&open?`<div class="nav-subs">${it.subs.map(([l,d])=>
   `<button class="nav-sub ${deepActive(d)?"active":""}" data-navdeep="${d}"><span class="nav-dot">•</span>${l}</button>`).join("")}</div>`:"";
  return main+subs;
 };
 $("nav").innerHTML=`<div class="nav-label">${roleText(S.role)} WORKSPACE${S.gym?.code?" · "+esc(S.gym.code):""}</div>`+
  tree.map(([g,items])=>`<div class="nav-group">${g}</div>`+items.map(itemHtml).join("")).join("");
 const bn=$("bottomNav");
 if(bn){const want=S.role==="member"?["overview","training","classes","attendance"]
   :S.role==="staff"?["overview","tasks","leads","members","checkin","myprofile"]
   :["overview","members","checkin","leads"];
  const flat=tree.flatMap(([,items])=>items);
  const main=want.map(w=>flat.find(i=>i.page===w)).filter(Boolean).slice(0,4);
  const short={overview:S.role==="member"?"Home":S.role==="staff"?"My Day":"Dashboard",members:"Members",checkin:"Attendance",leads:"Enquiry",training:"Training",classes:"Classes",attendance:"Attendance",tasks:"Tasks",myprofile:"Profile"};
  bn.innerHTML=main.map(i=>`<button type="button" class="bottom-btn ${S.page===i.page?"active":""}" data-nav="${i.page}"><span class="bottom-icon">${i.icon}</span><span>${short[i.page]||i.label}</span></button>`).join("")+
   `<button type="button" class="bottom-btn" data-open-menu><span class="bottom-icon">☰</span><span>Menu</span></button>`;}
 const name=S.profile?.full_name||myMember()?.name||S.username||"Gym user";
 $("gymName").textContent=S.data.settings.gym_name||S.gym?.name||"7DaysFitness";
 $("roleLabel").textContent=roleText(S.role)+" · GYM MANAGEMENT";
 $("sideName").textContent=name;$("sideRole").textContent=roleText(S.role)+(S.username?" · "+S.username:"")+(S.gym?.code?" · "+S.gym.code:"");
 $("profileName").textContent=name;$("avatar").textContent=name.trim()[0]?.toUpperCase()||"7";
 $("pageTitle").textContent=TITLES[S.page]||"Overview";
 $("breadcrumb").textContent=roleText(S.role)+" / "+(TITLES[S.page]||"").toUpperCase();
}
function navDeep(deep){
 const [page,qs]=String(deep).split("|");let add=null;
 (qs||"").split(";").filter(Boolean).forEach(pair=>{const [k,v]=pair.split("=");
  if(k==="_add")add=v;else S.ui[k]=v});
 if(page==="members")S.ui.memberShown=Number(S.ui.memberEntries)||50;
 if(page==="checkin"&&S.ui.attTab==="today")S.ui.attDate=today();
 S.page=page;S.search="";document.body.classList.remove("nav-open");
 render();window.scrollTo(0,0);
 if(add)openForm(add);
}
function head(title,sub,action=""){return `<div class="page-head"><div><h1>${title}</h1><p class="subtitle">${sub}</p></div>${action}</div>`}
function toneOf(label){const L=String(label||"").toUpperCase();
 if(/EXPENSE|LOSS/.test(L))return"candy-red";
 if(/LEFT/.test(L))return"candy-orange";
 if(/DUE|EXPIR|OVERDUE|PENDING|EXPIRED|BLOCKED|DELETED|ABSENT|UNPAID|IRREGULAR|FROZEN/.test(L))return"candy-rose";
 if(/COLLECTION|REVENUE|CASH|UPI|PAYMENT|RECEIPT|SALE|INCOME|PROFIT/.test(L))return"candy-teal";
 if(/REMINDER|FOLLOW|QUEUED|NOTICE|MESSAGE|WHATSAPP/.test(L))return"candy-amber";
 if(/ENQUIR|LEAD|TRIAL/.test(L))return"candy-purple";
 if(/JOINING|NEW|RENEW|BIRTHDAY|ANNIVERSARY/.test(L))return"candy-blue";
 if(/ATTENDANCE|CHECKED|PRESENT|VISIT|QR|CLASS|BOOKING|EVENT/.test(L))return"candy-teal";
 if(/SALARY|AMOUNT|PRICE|FEE/.test(L))return"candy-green";
 if(/MEMBER|LIVE|ACTIVE|TOTAL|GYM|ACCOUNT|STAFF|TEAM|TRAINER|PLAN|PRODUCT|PT|GROUPX/.test(L))return"candy-green";
 return"candy-blue"}
function plateIcon(label){const L=String(label||"").toUpperCase();
 if(/BIRTHDAY/.test(L))return"🎂";
 if(/ANNIVERSARY/.test(L))return"🎉";
 if(/EXPENSE|LOSS/.test(L))return"🧾";
 if(/COLLECTION|REVENUE|CASH|UPI|PAYMENT|RECEIPT|SALE|INCOME|PROFIT|SALARY|AMOUNT|PRICE|FEE|DUE/.test(L))return"💰";
 if(/EXPIR/.test(L))return"⏳";
 if(/FROZEN/.test(L))return"❄️";
 if(/LEFT|DELETED|BLOCKED/.test(L))return"🚪";
 if(/IRREGULAR|ABSENT/.test(L))return"💤";
 if(/ENQUIR|LEAD|TRIAL/.test(L))return"💬";
 if(/REMINDER|QUEUED|NOTICE|MESSAGE|WHATSAPP/.test(L))return"🔔";
 if(/FOLLOW/.test(L))return"📞";
 if(/JOINING|NEW|RENEW/.test(L))return"➕";
 if(/CHECKED|PRESENT|ATTENDANCE|VISIT|QR/.test(L))return"✅";
 if(/TRAINER|PT|GROUPX|CLASS|BOOKING/.test(L))return"🏋️";
 if(/EVENT/.test(L))return"📅";
 if(/MEMBER|LIVE|ACTIVE|TOTAL|GYM|ACCOUNT|STAFF|TEAM|PLAN|PRODUCT/.test(L))return"👥";
 return"✦"}
function stat(label,value,note,cls="",nav=""){const tone=cls==="navy"?"candy-navy":/^candy-/.test(cls)?cls:toneOf(label);
 const inner=`<span class="plate-chip" aria-hidden="true">${plateIcon(label)}</span><div class="plate-body"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`;
 return nav?`<button type="button" class="stat stat-tap ${tone}" data-dash-nav="${nav}" title="Tap to open">${inner}<span class="plate-go" aria-hidden="true">›</span></button>`
 :`<div class="stat ${tone}">${inner}</div>`}
function empty(msg){return `<div class="empty">${msg}</div>`}
function item(title,sub,actions="",pill=""){return `<div class="item"><div class="item-main"><strong>${title} ${pill}</strong><small>${sub}</small></div><div class="item-actions">${actions}</div></div>`}
const editBtn=(type,id)=>`<button class="btn small" data-edit="${type}" data-id="${id}">Edit</button>`;
const delBtn=(type,id,name)=>isOwner()?`<button class="btn small danger" data-delete="${type}" data-id="${id}" data-name="${esc(name)}">Delete</button>`:"";
const addBtn=(type,label)=>`<button class="btn primary" data-add="${type}">+ ${label}</button>`;
function searchBox(ph){return `<input class="search" id="search" placeholder="${ph}" value="${esc(S.search)}">`}
const match=(...vals)=>!S.search||vals.join(" ").toLowerCase().includes(S.search.toLowerCase());

function pageOverview(){
 if(S.role==="gate")return head("Welcome to 7 Days Fitness","Shared management access is active.")+`<div class="hero-card"><span class="pill">ENTRY ACCESS</span><h2>Management portal</h2><p>Sign in with your individual account to open your authorised workspace.</p></div>`;
 const d=S.data,t=today();
 if(S.role==="member"){const m=myMember();
  if(!m)return head("My gym","Your member record is not linked to this login yet.")+`<div class="card">${empty("Ask the gym owner to link your login to your member record. Your membership, attendance and training will appear here.")}<div class="row"><button class="btn primary" data-nav="myprofile">My Profile</button><button class="btn" data-nav="notices">Notices</button></div></div>`;
  const dl=daysLeft(m.expiry_date),due=pendingOf(m);
  const att=d.attendance.filter(a=>a.member_id===m.id);
  const attMonth=att.filter(a=>a.checkin_date.slice(0,7)===t.slice(0,7));
  const inToday=att.find(a=>a.checkin_date===t);
  const diet=[...d.dietPlans.filter(x=>x.member_id===m.id)].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0];
  const workout=[...d.workoutPlans.filter(x=>x.member_id===m.id)].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0];
  const measure=[...d.bodyMeasurements.filter(x=>x.member_id===m.id)].sort((a,b)=>String(b.measured_on||"").localeCompare(String(a.measured_on||"")))[0];
  const bmi=measure?.weight_kg&&measure?.height_cm?(Number(measure.weight_kg)/Math.pow(Number(measure.height_cm)/100,2)).toFixed(1):null;
  const myBookings=d.bookings.filter(b=>b.member_id===m.id&&b.status!=="Cancelled"&&b.booking_date>=t)
   .sort((a,b)=>String(a.booking_date).localeCompare(String(b.booking_date)));
  const className=id=>d.classes.find(c=>c.id===id)?.name||"Class";
  const myPays=[...d.payments.filter(x=>x.member_id===m.id)].sort((a,b)=>String(b.paid_on||"").localeCompare(String(a.paid_on||"")));
  const myNotices=d.notices.filter(n=>n.published!==false&&["all","member"].includes(n.audience||"all"))
   .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
  const expiryText=m.status==="Frozen"?"Membership on hold":dl===null?"Membership active":dl<0?"Expired "+Math.abs(dl)+" days ago — please renew":dl===0?"Expires today — renew now":dl+" days left";
  return `<div class="profile-hero member-hero">
   <div class="profile-hero-main">${memberAvatar(m,76)}
    <div><span class="pill">${esc(planName(m))}</span> ${expiryPill(m)}
     <h2>${esc(m.name)}</h2>
     <p>${esc(memberCode(m))} · ${esc(m.phone||"")}${m.trainer_id?" · Trainer "+esc(staffName(m.trainer_id)):""}<br>
     ${fmtD(m.start_date||m.join_date)} → <b>${fmtD(m.expiry_date)}</b> · <b>${expiryText}</b></p>
     <div class="row profile-hero-actions">
      <button class="btn primary" data-nav="attendance">${inToday?"✓ Checked in today":"Check-in / QR"}</button>
      <button class="btn" data-nav="classes">Book a class</button>
      <button class="btn" data-nav="training">My Training</button>
      <button class="btn" data-nav="myprofile">My Profile</button>
     </div></div></div>
   <div class="qr-box profile-qr">${qrSVG(m,132)}<small>${esc(memberCode(m))} · Entry QR</small></div>
  </div>
  ${detailsBannerHtml(m)}
  <div class="stats dash-kpis">
   ${stat("Days left",dl===null?"—":Math.max(0,dl),"Till "+fmtD(m.expiry_date),"navy")}
   ${stat("Due amount",money(due),due?"Please pay at front desk":"No outstanding dues","navy")}
   ${stat("Attendance this month",attMonth.length,"Visits · last "+fmtD(lastVisit(m.id)),"navy")}
   ${stat("Classes booked",myBookings.length,myBookings[0]?"Next: "+className(myBookings[0].class_id)+" · "+fmtD(myBookings[0].booking_date):"No upcoming booking","navy")}
  </div>
  <div class="grid2">
   <div class="card"><div class="card-head"><div><h2>🥗 My diet plan</h2><p>Assigned by your trainer</p></div><button class="btn small" data-nav="training">Open</button></div>
    ${diet?`<div class="list">${item(esc(diet.title),esc(diet.details||"Diet details will appear here."),"",diet.calories?diet.calories+" kcal":"")}</div>`:empty("No diet plan assigned yet. Ask your trainer to add one.")}</div>
   <div class="card"><div class="card-head"><div><h2>🏋️ My workout plan</h2><p>Your training programme</p></div><button class="btn small" data-nav="training">Open</button></div>
    ${workout?`<div class="list">${item(esc(workout.title),esc(workout.details||"Workout details will appear here."),"",workout.days_per_week?workout.days_per_week+" days/week":"")}</div>`:empty("No workout plan assigned yet. Ask your trainer to add one.")}</div>
  </div>
  <div class="grid2">
   <div class="card"><div class="card-head"><div><h2>📏 Measurement & BMI</h2><p>Latest recorded progress</p></div><button class="btn small" data-nav="training">History</button></div>
    ${measure?`<div class="profile-facts">
      <div class="profile-fact"><span>Weight</span><strong>${measure.weight_kg?measure.weight_kg+" kg":"—"}</strong></div>
      <div class="profile-fact"><span>Height</span><strong>${measure.height_cm?measure.height_cm+" cm":"—"}</strong></div>
      <div class="profile-fact"><span>BMI</span><strong>${bmi||"—"}</strong></div>
      <div class="profile-fact"><span>Measured</span><strong>${fmtD(measure.measured_on)}</strong></div></div>`
     :empty("No measurement recorded yet. Your trainer can add your first one.")}</div>
   <div class="card"><div class="card-head"><div><h2>◷ My classes</h2><p>Upcoming bookings</p></div><button class="btn small" data-nav="classes">Book</button></div>
    <div class="list">${myBookings.slice(0,4).map(b=>item(esc(className(b.class_id)),fmtD(b.booking_date),`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel</button>`,statusPill(b.status))).join("")||empty("No upcoming class booked yet.")}</div></div>
  </div>
  <div class="grid2">
   <div class="card"><div class="card-head"><div><h2>₹ Payments & receipts</h2><p>Your fee history</p></div><button class="btn small" data-nav="payments">View all</button></div>
    <div class="list">${myPays.slice(0,4).map(x=>item(money(x.amount)+" · "+esc(x.payment_type||"Fee"),fmtD(x.paid_on)+" · "+esc(x.method||"")+(Number(x.due_amount||0)?" · Due "+money(x.due_amount):""),`<button class="btn small" data-receipt="${x.id}">Receipt</button>`,statusPill(x.payment_status||"Full"))).join("")||empty("No payments recorded yet.")}</div></div>
   <div class="card"><div class="card-head"><div><h2>📣 Notices</h2><p>From your gym</p></div><button class="btn small" data-nav="notices">View all</button></div>
    <div class="list">${myNotices.slice(0,3).map(n=>item(esc(n.title),esc(n.body))).join("")||empty("No notices yet.")}</div></div>
  </div>`;
 }
 if(S.role==="staff"){
  const st=myStaff(),name=st?.name||S.profile?.full_name||S.username||"Team member",role=st?.role||"Staff";
  const sa=st?staffToday(st.id):null;
  const canScan=hasPerm("can_scan_attendance"),canEnq=hasPerm("can_manage_enquiries"),
        canMembers=hasPerm("can_manage_members"),canFees=hasPerm("can_collect_fees"),
        canTrain=hasPerm("can_assign_plans"),canTasks=hasPerm("tasks"),canSalary=hasPerm("can_view_salary");
  const myTasks=canTasks&&st?d.tasks.filter(x=>x.assigned_to===st.id&&x.status!=="Done")
   .sort((a,b)=>String(a.due_date||"9999").localeCompare(String(b.due_date||"9999"))):[];
  const tasksToday=myTasks.filter(x=>!x.due_date||x.due_date<=t);
  const leads=canEnq?d.leads.filter(l=>!["Converted","Lost","Uninterested"].includes(l.status)):[];
  const dueLeads=leads.filter(l=>!l.follow_up_date||l.follow_up_date<=t)
   .sort((a,b)=>String(a.follow_up_date||"").localeCompare(String(b.follow_up_date||"")));
  const expiring=(canMembers||canEnq||canFees)?d.members.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=7})
   .sort((a,b)=>String(a.expiry_date).localeCompare(String(b.expiry_date))):[];
  const todayAtt=canScan?d.attendance.filter(a=>a.checkin_date===t):[];
  const myAtt=st?d.staffAttendance.filter(a=>a.staff_id===st.id&&a.attendance_date.slice(0,7)===t.slice(0,7)):[];
  const sal=st?salaryCalc(st):null;
  const permCount=PERMS.filter(([k])=>st?.permissions?.[k]===true).length;
  const actionButtons=`${canMembers?addBtn("member","New Member"):""}${canEnq?addBtn("lead","Add Enquiry"):""}${canFees?addBtn("payment","Collect Fee / Due"):""}${canScan?'<button class="btn orange" data-nav="checkin">QR Scanner</button>':""}${canTrain?'<button class="btn" data-nav="engagement">Diet / Workout</button>':""}`;
  return `<div class="profile-hero staff-hero">
   <div class="profile-hero-main">${memberAvatar(st||{name,photo_url:S.profile?.photo_url},76)}
    <div><span class="pill">${esc(role.toUpperCase())}</span> <span class="pill ${sa&&!sa.checked_out_at?"":"grey"}">${sa&&!sa.checked_out_at?"ON DUTY":sa?"SHIFT DONE":"NOT CLOCKED IN"}</span>
     <h2>${esc(name)}</h2>
     <p>${esc(st?.phone||S.profile?.phone||"")}${st?.specialty?" · "+esc(st.specialty):""}${st?.joining_date?" · Joined "+fmtD(st.joining_date):""}<br>
     Username <b>${esc(S.username||"")}</b> · ${permCount} permissions enabled by owner</p>
     <div class="row profile-hero-actions">
      ${sa&&!sa.checked_out_at?`<button class="btn orange" data-staff-checkout="${sa.id}">Clock out</button>`:`<button class="btn primary" data-staff-checkin="${st?.id||""}" ${!st?"disabled":""}>Clock in</button>`}
      <button class="btn" data-nav="myprofile">My Profile</button>
      ${canTasks?'<button class="btn" data-nav="tasks">My Tasks</button>':""}
     </div></div></div>
  </div>
  <div class="stats dash-kpis">
   ${stat("Today's tasks",canTasks?tasksToday.length:"—",canTasks?(myTasks.length+" open in total"):"Tasks permission off","navy")}
   ${stat("Follow-ups due",canEnq?dueLeads.length:"—",canEnq?"Enquiries to call today":"Enquiry permission off","navy")}
   ${stat("Expiring in 7 days",expiring.length||((canMembers||canEnq||canFees)?0:"—"),"Membership renewals","navy")}
   ${stat("Checked in today",canScan?todayAtt.length:"—",canScan?(todayAtt.filter(a=>!a.checked_out_at).length+" inside now"):"Scanner permission off","navy")}
  </div>
  <div class="card"><div class="card-head"><div><h2>Quick actions</h2><p>Only actions the owner enabled for you.</p></div></div>
   ${actionButtons?`<div class="row">${actionButtons}</div>`:'<p class="muted">No quick actions enabled for this account. Contact the owner.</p>'}</div>
  <div class="grid2">
   <div class="card"><div class="card-head"><div><h2>☑ Today's tasks</h2><p>Assigned to you</p></div>${canTasks?'<button class="btn small" data-nav="tasks">All tasks</button>':""}</div>
    <div class="list">${canTasks?(tasksToday.slice(0,6).map(x=>item(esc(x.title),(x.due_date?"Due "+fmtD(x.due_date):"No due date")+(x.details?" · "+esc(x.details):""),`<button class="btn small primary" data-task-done="${x.id}">Done</button>`,statusPill(x.status))).join("")||empty("No tasks due today. 🎉")):empty("Tasks permission is not enabled for your account.")}</div></div>
   <div class="card"><div class="card-head"><div><h2>📞 Enquiry follow-ups due</h2><p>Call these first</p></div>${canEnq?'<button class="btn small" data-nav="leads">Enquiries</button>':""}</div>
    <div class="list">${canEnq?(dueLeads.slice(0,6).map(l=>item(esc(l.name),esc(l.phone)+" · "+esc(l.interest||"Enquiry")+(l.follow_up_date?" · "+fmtD(l.follow_up_date):""),`<a class="btn small" href="tel:${esc(l.phone)}">Call</a><a class="btn small" target="_blank" rel="noopener" href="${waLink(l.phone,"Hi "+l.name+", this is "+(S.data.settings.gym_name||"7DaysFitness")+". Following up on your enquiry.")}">WhatsApp</a>`,statusPill(l.status))).join("")||empty("No follow-ups due right now.")):empty("Enquiry permission is not enabled for your account.")}</div></div>
  </div>
  <div class="grid2">
   <div class="card"><div class="card-head"><div><h2>⏳ Expiring members (7 days)</h2><p>Renewal calls</p></div>${canMembers?'<button class="btn small" data-nav="members">Members</button>':""}</div>
    <div class="list">${expiring.slice(0,6).map(m=>item(esc(m.name),esc(m.phone)+" · "+planName(m)+" · expires "+fmtD(m.expiry_date),`<a class="btn small" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", your membership expires on "+fmtD(m.expiry_date)+". Please contact "+(S.data.settings.gym_name||"7DaysFitness")+" for renewal.")}">WhatsApp</a>`,expiryPill(m))).join("")||empty((canMembers||canEnq||canFees)?"No memberships expiring this week.":"Member access is not enabled for your account.")}</div></div>
   <div class="card"><div class="card-head"><div><h2>🗓 My attendance & salary</h2><p>${new Date(t+"T00:00:00").toLocaleDateString("en-IN",{month:"long",year:"numeric"})}</p></div></div>
    ${st?`<div class="profile-facts">
      <div class="profile-fact"><span>Days present</span><strong>${myAtt.filter(a=>!a.day_type||a.day_type==="Full day").length}</strong></div>
      <div class="profile-fact"><span>Half / absent</span><strong>${sal.half} / ${sal.absent}</strong></div>
      <div class="profile-fact"><span>Today</span><strong>${sa?(sa.checked_out_at?"Checked out":"Present"):"Not in"}</strong></div>
      <div class="profile-fact"><span>${canSalary?"Payable (approx)":"Salary"}</span><strong>${canSalary?money(sal.net):"Owner-only"}</strong></div></div>
     ${canSalary?`<p class="muted">Gross ${money(sal.gross)} − deduction ${money(sal.deduction)} = <b>${money(sal.net)}</b> payable this month.</p>`:'<p class="muted">Salary details are visible only if the owner enables that permission.</p>'}`
     :empty("Your staff record is not linked to this login yet. Ask the owner to link it.")}</div>
  </div>
  ${canTrain&&st?`<div class="card"><div class="card-head"><div><h2>🏋️ My assigned members</h2><p>${assignedMembers(st.id).length} assigned to you</p></div></div>
   <div class="list">${assignedMembers(st.id).slice(0,8).map(m=>item(esc(m.name),esc(memberCode(m))+" · "+planName(m)+" · till "+fmtD(m.expiry_date),`<button class="btn small" data-member-detail="${m.id}">Profile</button><button class="btn small" data-add="workout" data-member="${m.id}">Workout</button><button class="btn small" data-add="diet" data-member="${m.id}">Diet</button>`,expiryPill(m))).join("")||empty("No members assigned to you yet.")}</div></div>`:""}
  <div class="card"><div class="card-head"><div><h2>My permissions (set by owner)</h2></div><button class="btn small" data-nav="myprofile">My Profile</button></div>
   ${st?permPills(st):empty("No staff record linked yet.")}</div>`;
 }
 const active=d.members.filter(isActiveMember),expired=d.members.filter(isExpired),todayAtt=d.attendance.filter(a=>a.checkin_date===t),newToday=d.members.filter(m=>(m.join_date||String(m.created_at||"").slice(0,10))===t);
 const todayPayments=d.payments.filter(p=>p.paid_on===t),monthKey=t.slice(0,7),monthColl=collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===monthKey)),monthExpenses=(Array.isArray(d.expenses)?d.expenses:[]).filter(e=>(e.expense_date||"").slice(0,7)===monthKey).reduce((sum,e)=>sum+Number(e.amount||0),0);
 const pending=latestDuePayments(d.payments).filter(p=>Number(p.due_amount||0)>0);
 const overdueMembers=d.members.map(m=>({m,amount:pendingOf(m)})).filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount);
 const pulse=[...Array(6)].map((_,i)=>{const dt=new Date();dt.setMonth(dt.getMonth()-(5-i));const key=dt.toISOString().slice(0,7),collections=collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===key)),expenses=(Array.isArray(d.expenses)?d.expenses:[]).filter(e=>(e.expense_date||e.paid_on||"").slice(0,7)===key).reduce((sum,e)=>sum+Number(e.amount||0),0);return{key,label:new Date(key+"-02T00:00:00").toLocaleDateString("en-IN",{month:"short"}),collections,expenses}});
 const pulseMax=Math.max(1,...pulse.flatMap(x=>[x.collections,x.expenses]));
 const planPopularity=d.plans.map(p=>({plan:p,count:d.members.filter(m=>m.plan_id===p.id).length,active:d.members.filter(m=>m.plan_id===p.id&&isActiveMember(m)).length})).filter(x=>x.count>0).sort((a,b)=>b.count-a.count);
 const planTotal=Math.max(1,...planPopularity.map(x=>x.count));

 const expiring=d.members.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=7}).sort((a,b)=>a.expiry_date.localeCompare(b.expiry_date));
 const followups=d.leads.filter(l=>l.status!=="Converted"&&l.status!=="Lost"&&(!l.follow_up_date||l.follow_up_date<=t));
 const present=todayAtt.filter(a=>!a.checked_out_at);
 const methods=["Cash","UPI","Card","Online","Bank transfer"].map(method=>({method,total:collection(todayPayments.filter(p=>p.method===method))})).filter(x=>x.total);
 const joinMonth=d.members.filter(m=>(m.join_date||String(m.created_at||"").slice(0,10)).slice(0,7)===monthKey);
const birthdayCount=d.members.filter(m=>{const v=m.date_of_birth||m.dob||"";return v&&v.slice(5,10)===t.slice(5,10)}).length;
const enquiryMonth=d.leads.filter(l=>(l.created_at||l.enquiry_date||"").slice(0,7)===monthKey).length;
const tile=(label,value,icon,kind)=>{const route=/ENQUIR|FOLLOW-UP/.test(label)?"leads":/COLLECTION|DUE AMOUNT|CASH COLLECTION|UPI COLLECTION/.test(label)?"payments":/EXPENSE|NET CASH/.test(label)?"reports":/CHECKED IN/.test(label)?"checkin":"members";return `<button type="button" class="ggms-tile ${toneOf(label)}" data-nav="${route}" aria-label="Open ${label}"><span>${icon}</span><div><small>${label}</small><strong>${value}</strong></div></button>`};
const group=(label,kind,items)=>`<section class="ggms-report-group"><h3 class="${toneOf(label)}">${label}</h3><div class="ggms-tile-grid">${items}</div></section>`;
return head("Dashboard","7 Days Fitness Club · Live management overview.",`<div class="row"><button class="btn primary" data-add="member">+ New Member</button><button class="btn" data-add="lead">+ Add Enquiry</button><button class="btn" data-add="payment">+ Collect Fee</button><button class="btn orange" data-nav="checkin">Open Gate Scanner</button></div>`)+
`<div class="ggms-dashboard"><div class="ggms-kpi-grid">
 <button type="button" class="ggms-kpi emerald" data-nav="members"><small>LIVE MEMBERSHIPS</small><strong>${active.length}</strong><em>${d.members.length} total members · Open members</em></button>
 <button type="button" class="ggms-kpi bronze" data-nav="payments"><small>COLLECTION MONTH</small><strong>${money(monthColl)}</strong><em>${money(monthExpenses)} expenses · Open payments</em></button>
 <button type="button" class="ggms-kpi olive" data-nav="members"><small>JOINING MONTH</small><strong>${joinMonth.length}</strong><em>${newToday.length} joined today · Open members</em></button>
 <button type="button" class="ggms-kpi clay" data-nav="members"><small>EXPIRING 1–7 DAYS</small><strong>${expiring.length}</strong><em>Membership renewals · Open members</em></button>
 <button type="button" class="ggms-kpi clay-deep" data-nav="payments"><small>GYM DUE AMOUNT</small><strong>${money(totalPending())}</strong><em>${overdueMembers.length} members with dues · Open payments</em></button>
</div><div class="ggms-report-tools"><b>✦ ALL REPORTS</b><button class="btn small" data-nav="reports">Charts &amp; reports ↗</button></div>
${group("MEMBER REPORT","purple",tile("TOTAL MEMBERS",d.members.length,"👥","purple")+tile("LIVE MEMBERS",active.length,"🟢","teal")+tile("TOTAL COLLECTION",money(collection(d.payments)),"💰","teal")+tile("TOTAL JOINING",joinMonth.length,"📋","violet")+tile("GYM DUE AMOUNT",money(totalPending()),"💳","gold")+tile("TOTAL ENQUIRIES",d.leads.length,"📨","blue")+tile("CHECKED IN TODAY",todayAtt.length,"🏋️","pink")+tile("BIRTHDAY",birthdayCount,"🎂","peach"))}
${group("EXPIRING MEMBERSHIP","red",tile("TODAY EXPIRING",expiring.filter(m=>daysLeft(m.expiry_date)===0).length,"🪪","red")+tile("EXPIRING 1–3 DAYS",expiring.filter(m=>{const n=daysLeft(m.expiry_date);return n>=1&&n<=3}).length,"⏳","coral")+tile("EXPIRING 4–7 DAYS",expiring.filter(m=>{const n=daysLeft(m.expiry_date);return n>=4&&n<=7}).length,"📅","pink"))}
${group("COLLECTION REPORT","teal",tile("TODAY COLLECTION",money(collection(todayPayments)),"💵","teal")+tile("COLLECTION MONTH",money(monthColl),"💰","teal")+tile("UPI COLLECTION",money(collection(todayPayments.filter(p=>p.method==="UPI"))),"📲","blue")+tile("CASH COLLECTION",money(collection(todayPayments.filter(p=>p.method==="Cash"))),"💸","green"))}
${group("EXPENSE REPORT","red",tile("TODAY EXPENSE",money((Array.isArray(d.expenses)?d.expenses:[]).filter(e=>e.expense_date===t).reduce((n,e)=>n+Number(e.amount||0),0)),"🧾","red")+tile("MONTH EXPENSE",money(monthExpenses),"📉","coral")+tile("NET CASH MOVEMENT",money(monthColl-monthExpenses),"📊","gold"))}
${group("JOINING MEMBERS","purple",tile("TODAY JOINING",newToday.length,"👥","purple")+tile("MONTH JOINING",joinMonth.length,"🧍","blue")+tile("TOTAL MEMBERS",d.members.length,"🗂️","violet"))}
${group("ENQUIRY REPORT","purple",tile("TODAY ENQUIRIES",d.leads.filter(l=>(l.created_at||l.enquiry_date||"").slice(0,10)===t).length,"📨","purple")+tile("MONTH ENQUIRIES",enquiryMonth,"📋","blue")+tile("FOLLOW-UPS DUE",followups.length,"📞","gold"))}
<div class="card"><div class="card-head"><div><h2>Action needed today</h2><p>Membership renewals, outstanding fees and enquiry follow-ups.</p></div></div><div class="grid3"><div><h3 class="section-title">Expiring within 7 days</h3><div class="list">${expiring.slice(0,5).map(m=>item(esc(m.name),esc(m.phone)+" · "+daysLeft(m.expiry_date)+" days left",`<a class="btn small" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", your membership expires on "+fmtD(m.expiry_date)+". Please contact us to renew.")}">WhatsApp</a>`,expiryPill(m))).join("")||empty("No memberships expiring this week.")}</div></div><div><h3 class="section-title">Overdue fees</h3><div class="list">${overdueMembers.slice(0,5).map(({m,amount})=>item(esc(m.name),esc(m.phone)+" · Pending "+money(amount),`<button class="btn small" data-add="payment" data-member="${m.id}">Collect</button>`,`<span class="pill warn">Due</span>`)).join("")||empty("No pending dues.")}</div></div><div><h3 class="section-title">Enquiry follow-ups</h3><div class="list">${followups.slice(0,5).map(l=>item(esc(l.name),esc(l.phone)+" · "+esc(l.interest||"Enquiry"),`<a class="btn small" href="tel:${esc(l.phone)}">Call</a><button class="btn small" data-convert-lead="${l.id}">Convert</button>`,statusPill(l.status))).join("")||empty("No follow-ups due.")}</div></div></div></div>
<div class="card"><div class="card-head"><div><h2>Six-month collections vs expenses</h2><p>Monthly cash movement</p></div><button class="btn small" data-nav="reports">Full reports</button></div><div class="pulse-chart">${pulse.map(x=>`<div class="pulse-month"><div class="pulse-bars"><span class="pulse-collection" style="height:${Math.max(3,Math.round(x.collections/pulseMax*100))}%"></span><span class="pulse-expense" style="height:${Math.max(3,Math.round(x.expenses/pulseMax*100))}%"></span></div><small>${x.label}</small><b>${money(x.collections)}</b><small class="muted">Exp. ${money(x.expenses)}</small></div>`).join("")}</div><div class="pulse-legend"><span><i class="pulse-collection"></i> Collections</span><span><i class="pulse-expense"></i> Expenses</span></div></div></div>`;
}
function pageTraining(){
 const m=myMember();if(!m)return head("My Training","Your trainer-assigned workouts and nutrition plans.")+`<div class="card">${empty("Your member account is not linked yet.")}</div>`;
 const d=S.data,workouts=d.workoutPlans.filter(x=>x.member_id===m.id).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
 const diets=d.dietPlans.filter(x=>x.member_id===m.id).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
 const measures=d.bodyMeasurements.filter(x=>x.member_id===m.id).sort((a,b)=>String(b.measured_on||"").localeCompare(String(a.measured_on||"")));
 const photos=d.progressPhotos.filter(x=>x.member_id===m.id).sort((a,b)=>String(b.taken_on||"").localeCompare(String(a.taken_on||"")));
 return head("My Training","Your workout programme, diet guidance and fitness progress.")+
 `<div class="grid2"><div class="card"><div class="card-head"><div><h2>Workout programme</h2><p>Assigned by your trainer</p></div></div><div class="list">${workouts.map(x=>item(esc(x.title),esc(x.details||"No exercise details added yet.")+(x.starts_on?"<br>Starts "+fmtD(x.starts_on):"")+(x.ends_on?" · Ends "+fmtD(x.ends_on):""))).join("")||empty("No workout plan assigned yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Diet & nutrition</h2><p>Meal guidance</p></div></div><div class="list">${diets.map(x=>item(esc(x.title),esc(x.details||"No meal details added yet."), "",x.calories?x.calories+" kcal":"")).join("")||empty("No diet plan assigned yet.")}</div></div></div>
 <div class="card"><div class="card-head"><div><h2>Body progress history</h2><p>Track changes over time with your trainer</p></div></div><div class="list">${measures.map(x=>item(fmtD(x.measured_on),[x.weight_kg?x.weight_kg+" kg":"",x.height_cm?x.height_cm+" cm":"",x.weight_kg&&x.height_cm?"BMI "+(Number(x.weight_kg)/Math.pow(Number(x.height_cm)/100,2)).toFixed(1):"",x.body_fat_pct?x.body_fat_pct+"% body fat":"",x.chest_cm?"Chest "+x.chest_cm+" cm":"",x.waist_cm?"Waist "+x.waist_cm+" cm":"",x.hips_cm?"Hips "+x.hips_cm+" cm":"",x.biceps_cm?"Biceps "+x.biceps_cm+" cm":"",x.thighs_cm?"Thighs "+x.thighs_cm+" cm":"",x.arms_cm?"Arms "+x.arms_cm+" cm":""].filter(Boolean).join(" · ")||"Measurement saved", "",x.notes?esc(x.notes):"")).join("")||empty("No body measurements recorded yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Progress photos</h2><p>Photo timeline shared by your trainer</p></div></div><div class="progress-photo-grid">${photos.map(x=>`<figure class="progress-photo"><img src="${esc(x.photo_url)}" alt="Progress photo"><figcaption>${fmtD(x.taken_on)} · ${esc(x.photo_type||"Progress")}</figcaption></figure>`).join("")||empty("No progress photos added yet.")}</div></div>`;
}
let attMonth=today().slice(0,7);
function pageCheckin(){
 const t=today(),done=new Map(S.data.attendance.filter(a=>a.checkin_date===t).map(a=>[a.member_id,a]));
 let list=S.data.members.filter(m=>match(m.name,m.phone,m.email,memberCode(m),planName(m),m.status));
 const attRange=S.ui.attRange;
 if(attRange){const from=attRange==="today"?t:attRange==="week"?addDays(t,-6):t.slice(0,7)+"-01";
  const ids=new Set(S.data.attendance.filter(a=>a.checkin_date>=from&&a.checkin_date<=t).map(a=>a.member_id));
  list=list.filter(m=>ids.has(m.id))}
 const monthAtt=S.data.attendance.filter(a=>a.checkin_date.slice(0,7)===attMonth);
 const report=S.data.members.map(m=>({m,count:monthAtt.filter(a=>a.member_id===m.id).length,last:lastVisit(m.id)})).sort((a,b)=>b.count-a.count);
 return head("Attendance","QR code attendance, manual check-in/out, today's present members, history and monthly report.",
  `<div class="row"><button class="btn" data-export="attendance">⬇ Attendance CSV</button><button class="btn primary" data-scan-qr>▦ Scan member QR</button></div>`)+
 `<div class="stats">${stat("Today present",[...done.values()].filter(a=>!a.checked_out_at).length,"Checked in, not out yet","lime")}
 ${stat("Today total",done.size,"All check-ins today")}${stat("QR check-ins today",[...done.values()].filter(a=>a.source==="QR").length,"Scanned at front desk")}
 ${stat("This month",S.data.attendance.filter(a=>a.checkin_date.slice(0,7)===t.slice(0,7)).length,"Total visits","orange")}</div>
 <div class="card"><div class="card-head"><div><h2>QR / manual attendance</h2><p>Scan member QR with camera, or type Member ID / QR code. Scan again to check out.</p></div></div>
  <div id="qrScanner" class="qr-scanner hidden"><video id="qrVideo" playsinline muted></video><button class="btn danger" data-stop-scan>Stop camera</button><p class="muted" id="qrScanMsg">Point camera at member QR…</p></div>
  <form id="manualQrForm" class="inline-form"><input name="code" placeholder="Member ID e.g. 7DF-2026-ABC123 or QR code" autocomplete="off"><button class="btn primary" type="submit">Check in / out</button></form></div>
 <div class="card"><div class="card-head"><div><h2>${attRange==="week"?"Checked in — last 7 days":attRange==="month"?"Checked in — this month":"Today's present members"}</h2><p>${attRange&&attRange!=="today"?list.length+" member(s) visited in this period":done.size+" checked in · "+[...done.values()].filter(a=>!a.checked_out_at).length+" present now"}</p></div>${attRange?`<button class="btn small" data-clear-att-range>Show all members</button>`:""}${searchBox("Search name, phone or Member ID…")}</div>
 <div class="list">${list.map(m=>{const a=done.get(m.id);return `<div class="item">${memberAvatar(m)}<div class="item-main"><strong>${esc(m.name)} ${expiryPill(m)}</strong><small>${esc(memberCode(m))} · ${esc(m.phone)} · ${esc(planName(m))} · Last visit ${fmtD(lastVisit(m.id))}${a?"<br>Today: "+esc(a.source||"Manual")+(a.checked_out_at?" · Checked out":" · Present now"):""}</small></div>
   <div class="item-actions"><button class="btn small" data-member-detail="${m.id}">Profile</button>${a?(a.checked_out_at?`<span class="pill grey">Done today</span>`:`<button class="btn small" data-checkout="${a.id}">Check out</button>`):`<button class="btn primary small" data-checkin="${m.id}">Manual check in</button>`}</div></div>`}).join("")||empty("No members found. Add a member first.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Monthly attendance report</h2><p>Visits per member + last visit date</p></div>
  <input class="search" type="month" id="attMonth" value="${attMonth}" style="max-width:180px"></div>
  <div class="list">${report.map(({m,count,last})=>item(esc(m.name),`${esc(memberCode(m))} · Last visit ${fmtD(last)}`,`<span class="pill">${count} visits</span>`)).join("")||empty("No members yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Attendance history</h2><p>Latest 50 records</p></div></div>
  <div class="list">${[...S.data.attendance].sort((a,b)=>String(b.checked_in_at||b.checkin_date).localeCompare(String(a.checked_in_at||a.checkin_date))).slice(0,50)
   .map(a=>item(esc(memberName(a.member_id)),`${fmtD(a.checkin_date)} · ${esc(a.source||"Manual")}${a.checked_out_at?" · Checked out":""}`)).join("")||empty("No attendance history yet.")}</div></div>`;
}
function pageMembers(){
 const list=S.data.members.filter(m=>match(m.name,m.phone,m.email,memberCode(m),planName(m),m.status,m.gender,m.address));
 return head("Members",isOwner()?"Manage member records, memberships and member logins. Members see their own plan, dues and attendance.":"Authorised staff: look up and edit members as permitted.",`<div class="row">${hasPerm("members")?addBtn("member","Add Member"):""}</div>`)+
 `<div class="stats">${stat("Total",S.data.members.length,"Member records","lime")}${stat("Active",S.data.members.filter(isActiveMember).length,"Currently valid")}${stat("Expired",S.data.members.filter(isExpired).length,"Need renewal","orange")}${stat("Inactive / Frozen",S.data.members.filter(m=>["Inactive","Frozen"].includes(m.status)).length,"On hold or inactive")}</div>`+
 `<section class="card member-directory"><div class="card-head"><div><h2>Member directory</h2><p>Member records, membership status, balances and quick actions.</p></div>${searchBox("Search name, phone, Member ID, plan…")}</div>`+
 `<div class="member-toolbar"><div class="row"><button class="btn small" data-member-filter="">All</button><button class="btn small" data-member-filter="Active">Active</button><button class="btn small" data-member-filter="Expired">Expired</button><button class="btn small" data-member-filter="Frozen">Frozen</button><button class="btn small" data-member-filter="Inactive">Inactive</button></div><button class="btn small" data-export="members">⬇ Export CSV</button></div>`+
 `<div class="table-scroll"><table class="member-table"><thead><tr><th>Member</th><th>Contact</th><th>Membership</th><th>Joined</th><th>Expiry</th><th>Last visit</th><th>Due</th><th>Status</th><th>Actions</th></tr></thead><tbody>`+
 (list.map(m=>`<tr><td><div class="directory-person">${memberAvatar(m,38)}<div><strong>${esc(m.name)}</strong><small class="directory-id">${esc(memberCode(m))}</small></div></div></td><td><strong>${esc(m.phone||"—")}</strong><small class="directory-email">${esc(m.email||"")}</small></td><td>${esc(planName(m))}</td><td>${fmtD(m.start_date||m.join_date)}</td><td>${fmtD(m.expiry_date)}</td><td>${fmtD(lastVisit(m.id))}</td><td>${pendingOf(m)?`<strong class="balance-due">${money(pendingOf(m))}</strong>`:`<span class="balance-clear">Clear</span>`}</td><td>${expiryPill(m)}${m.status==="Frozen"?` <span class="pill warn">Frozen</span>`:""}</td><td><div class="directory-actions"><button class="btn small primary" data-member-detail="${m.id}">Profile</button><button class="btn small" data-renew="${m.id}">Renew</button>${hasPerm("payments")?`<button class="btn small" data-add="payment" data-member="${m.id}">Pay</button>`:""}${hasPerm("members")?editBtn("member",m.id):""}${delBtn("member",m.id,m.name)}</div></td></tr>`).join(""))+
 (list.length?"":"<tr><td colspan=\"9\">"+empty("No members found. Tap + Add Member to register the first one.")+"</td></tr>")+
 `</tbody></table></div></section>`+
 (isOwner()||hasPerm("members")?`<div class="card"><div class="card-head"><div><h2>Member freeze requests</h2><p>Review requests before a membership is placed on hold.</p></div></div><div class="list">${S.data.freezeRequests.filter(x=>x.status==="Pending").map(x=>item(esc(memberName(x.member_id)),fmtD(x.requested_start)+" – "+fmtD(x.requested_end)+" · "+esc(x.reason||"No reason provided"),`<button class="btn small primary" data-freeze-review="${x.id}" data-approved="true">Approve</button><button class="btn small danger" data-freeze-review="${x.id}" data-approved="false">Reject</button>`,statusPill(x.status))).join("")||empty("No pending freeze requests.")}</div></div>`:"");
}
function permPills(st){return `<div class="perm-grid">${PERMS.map(([k,l])=>`<span class="perm ${st.permissions?.[k]===true?"on":""}">${st.permissions?.[k]===true?"✓":"✕"} ${l}</span>`).join("")}</div>`}
function staffDetail(id){
 const st=S.data.staff.find(x=>x.id===id)||S.data.directory.find(x=>x.id===id);if(!st)return;
 if(isOwner()&&S.staffCreds===null&&!S.staffCredsLoading)
  fetchStaffCredentials(()=>{if(!$("modal").classList.contains("hidden"))staffDetail(id)});
 const assigned=assignedMembers(id),att=S.data.staffAttendance.filter(a=>a.staff_id===id).sort((a,b)=>b.attendance_date.localeCompare(a.attendance_date));
 const sal=S.data.salaryPayments.filter(x=>x.staff_id===id).sort((a,b)=>(b.paid_on||"").localeCompare(a.paid_on||""));
 showModal((st.is_trainer?"Trainer profile — ":"Staff profile — ")+st.name,`
 <div class="member-head">${memberAvatar(st,72)}<div><h3>${esc(st.name)} ${statusPill(st.status)}</h3>
 <p>${esc(st.role||"Staff")}${st.specialty?" · "+esc(st.specialty):""}<br>${esc(st.phone||"")}${st.email?" · "+esc(st.email):""}<br>
 ${st.joining_date?"Joined "+fmtD(st.joining_date)+" · ":""}${st.address?esc(st.address)+"<br>":""}
 Emergency: ${esc(st.emergency_name||"—")} ${esc(st.emergency_phone||"")}${isOwner()&&st.salary?`<br>Salary ${money(st.salary)}/month${st.salary_day?" · day "+st.salary_day:""}`:""}
 ${st.bio?"<br>"+esc(st.bio):""}</p></div></div>
 <div class="row" style="margin:14px 0">
  ${staffToday(id)?(staffToday(id).checked_out_at?`<span class="pill grey">Attendance done today</span>`:`<button class="btn small" data-staff-checkout="${staffToday(id).id}">Check out</button>`):`<button class="btn primary small" data-staff-checkin="${id}">Check in</button>`}
  ${isOwner()?`<button class="btn small" data-staff-day="${id}" data-day-type="Half day">Mark half day</button><button class="btn small" data-staff-day="${id}" data-day-type="Absent">Mark absent</button><button class="btn small" data-add="salary" data-staff="${id}">Pay salary</button><button class="btn small" data-edit="staff" data-id="${id}">Edit role / permissions</button>`:""}
 </div>
 <h3 class="section-title">Login</h3>${isOwner()?`<div class="profile-creds">${staffCredentialHtml(st)}</div>`:`<p class="muted">${st.user_id?"Login account linked.":"No login yet."}</p>`}${isOwner()||hasPerm("can_view_salary")?`<h3 class="section-title">Salary this month</h3><p class="muted">Full ${salaryCalc(st).full} · Half ${salaryCalc(st).half} · Absent ${salaryCalc(st).absent} · Leave ${salaryCalc(st).leave}<br>Gross ${money(salaryCalc(st).gross)} − deduction ${money(salaryCalc(st).deduction)} = <b>payable ${money(salaryCalc(st).net)}</b></p>`:""}<h3 class="section-title">Roles & permissions (owner-controlled)</h3>${permPills(st)}
 <h3 class="section-title">Assigned members (${assigned.length})</h3>
 <div class="list">${assigned.map(m=>item(esc(m.name),`${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)} · Last visit ${fmtD(lastVisit(m.id))}`,`<button class="btn small" data-member-detail="${m.id}">Profile</button>`,expiryPill(m))).join("")||empty(st.is_trainer?"No members assigned yet. Assign trainer from member Edit.":"Not a trainer / no assigned members.")}</div>
 <h3 class="section-title">Staff attendance history (${att.length})</h3>
 <div class="list">${att.slice(0,20).map(a=>item(fmtD(a.attendance_date),esc(a.day_type||"Full day")+" · "+esc(a.source||"Manual")+(a.checked_out_at?" · Checked out":" · Present"))).join("")||empty("No staff attendance yet.")}</div>
 ${isOwner()||(myStaff()?.id===id&&hasPerm("can_view_salary"))?`<h3 class="section-title">Salary records</h3>
 <div class="list">${sal.map(x=>item(money(x.amount)+" · "+esc(x.salary_month),`${fmtD(x.paid_on)} · ${esc(x.method)} · ${esc(x.receipt_no||"")}${x.note?" · "+esc(x.note):""}`,isOwner()?`${editBtn("salary",x.id)}${delBtn("salary",x.id,"salary record")}`:"",statusPill(x.status))).join("")||empty("No salary payments recorded yet.")}</div>`:""}`);
}
function pageStaff(){
 let list=S.data.staff.filter(st=>match(st.name,st.phone,st.email,st.role,st.specialty,st.status));
 if(S.ui.staffFilter==="trainers")list=list.filter(st=>st.is_trainer);
 else if(S.ui.staffFilter==="present"){const ids=new Set(S.data.staffAttendance.filter(a=>a.attendance_date===today()&&!a.checked_out_at).map(a=>a.staff_id));
  list=list.filter(st=>ids.has(st.id))}
 const t=today(),month=t.slice(0,7);
 return head("Staff & Permissions","Manage staff profiles, attendance, assigned members, salary records and owner-controlled permissions.",
  `<div class="row"><button class="btn" data-nav="accounts">Accounts</button><button class="btn" data-nav="tasks">Team Tasks</button><button class="btn" data-export="staff">⬇ Staff CSV</button><button class="btn" data-add="salary">Pay Salary</button>${addBtn("staff","Add Trainer / Staff")}</div>`)+
 `<div class="stats">${stat("Team members",S.data.staff.length,"Staff records","lime")}${stat("Trainers",S.data.staff.filter(x=>x.is_trainer).length,"Coaches on the floor")}
 ${stat("Present today",S.data.staffAttendance.filter(a=>a.attendance_date===t&&!a.checked_out_at).length,"Staff checked in now")}
 ${stat("Salary paid this month",money(S.data.salaryPayments.filter(x=>x.salary_month===month&&x.status==="Paid").reduce((a,x)=>a+Number(x.amount||0),0)),"Monthly salary records","orange")}</div>
 <div class="card"><div class="card-head"><div><h2>${S.ui.staffFilter==="trainers"?"Trainers":S.ui.staffFilter==="present"?"Staff present now":"Your team"}</h2><p>Staff sign in with the Gym ID, username and password created by the owner in Accounts. Permissions are set by the owner in Edit.</p></div>${S.ui.staffFilter?`<button class="btn small" data-clear-staff-filter>Show all staff</button>`:""}${searchBox("Search staff / trainer…")}</div>
 <div class="list">${list.map(st=>{const a=staffToday(st.id);return `<div class="item">${memberAvatar(st,52)}<div class="item-main">
  <strong>${esc(st.name)} ${st.is_trainer?`<span class="pill">${st.is_public?"Trainer · Website":"Trainer"}</span>`:statusPill(st.status)}</strong>
  <small>${esc(st.role||"Staff")}${st.specialty?" · "+esc(st.specialty):""} · ${esc(st.phone)}${st.email?" · "+esc(st.email):""}<br>
  Phone: <b>${esc(st.phone||"not set")}</b> · Assigned: ${assignedMembers(st.id).length} · Salary ${money(st.salary)} · Half days ${salaryCalc(st).half} · Absent ${salaryCalc(st).absent} · Payable ${money(salaryCalc(st).net)}<br>Today: ${a?esc(a.day_type||"Full day")+(a.checked_out_at?" · Checked out":" · Present"):"Not checked in"}</small></div>
  <div class="item-actions"><button class="btn small primary" data-staff-detail="${st.id}">Profile</button>
  ${a?(a.checked_out_at?`<span class="pill grey">Done</span>`:`<button class="btn small" data-staff-checkout="${a.id}">Check out</button>`):`<button class="btn small" data-staff-checkin="${st.id}">Check in</button>`}
  <button class="btn small" data-staff-day="${st.id}" data-day-type="Half day">Half day</button><button class="btn small" data-staff-day="${st.id}" data-day-type="Absent">Absent</button><button class="btn small" data-add="salary" data-staff="${st.id}">₹ Salary</button>${editBtn("staff",st.id)}${delBtn("staff",st.id,st.name)}</div></div>`}).join("")||empty("No staff yet. Tap + Add Trainer / Staff.")}</div></div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Staff attendance history</h2><p>Latest 30 records</p></div><button class="btn small" data-export="staffAttendance">⬇ CSV</button></div>
  <div class="list">${[...S.data.staffAttendance].sort((a,b)=>b.attendance_date.localeCompare(a.attendance_date)).slice(0,30)
   .map(a=>item(esc(staffName(a.staff_id)),`${fmtD(a.attendance_date)} · ${esc(a.source||"Manual")}${a.checked_out_at?" · Checked out":" · Present"}`)).join("")||empty("No staff attendance yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Salary records / payments</h2><p>Owner only</p></div><button class="btn small" data-export="salary">⬇ CSV</button></div>
  <div class="list">${[...S.data.salaryPayments].sort((a,b)=>(b.paid_on||"").localeCompare(a.paid_on||""))
   .map(x=>item(money(x.amount)+" · "+esc(staffName(x.staff_id)),`${esc(x.salary_month)} · ${fmtD(x.paid_on)} · ${esc(x.method)} · ${esc(x.receipt_no||"")}`,
   `${editBtn("salary",x.id)}${delBtn("salary",x.id,"salary record")}`,statusPill(x.status))).join("")||empty("No salary payments yet. Tap Pay Salary.")}</div></div></div>`;
}
function pageStaffProfile(){
 const st=myStaff();
 if(!st)return head("My Staff Profile","")+`<div class="card">${empty("No staff record linked to this login yet. Owner: add staff with same email as login.")}</div>`;
 const a=staffToday(st.id),att=S.data.staffAttendance.filter(x=>x.staff_id===st.id).sort((x,y)=>y.attendance_date.localeCompare(x.attendance_date));
 return head("My Staff Profile","Your profile, duty attendance and assigned members.",
  a?(a.checked_out_at?`<span class="pill grey">Attendance done today</span>`:`<button class="btn orange" data-staff-checkout="${a.id}">Check out</button>`):`<button class="btn primary" data-staff-checkin="${st.id}">Check in today</button>`)+
 `<div class="hero-card"><div class="row" style="align-items:center">${memberAvatar(st,64)}<div><span class="pill">${esc(st.role||"Staff")}</span><h2>${esc(st.name)}</h2>
 <p>${esc(st.specialty||"")} ${st.joining_date?"· Joined "+fmtD(st.joining_date):""} · Assigned members ${assignedMembers(st.id).length}</p></div></div></div>
 <div class="stats">${stat("Attendance this month",att.filter(x=>x.attendance_date.slice(0,7)===today().slice(0,7)).length,"Days present","lime")}
 ${stat("Assigned members",assignedMembers(st.id).length,"Trainer members")}${stat("Half days / absent",salaryCalc(st).half+" / "+salaryCalc(st).absent,"This month","orange")}
 ${stat("Today",a?(a.checked_out_at?"Checked out":"Present"):"Not checked in","Staff attendance","orange")}${hasPerm("can_view_salary")?stat("Monthly salary",money(st.salary),"Owner-enabled visibility"):""}</div>
 <div class="card"><div class="card-head"><div><h2>My permissions (set by owner)</h2></div></div>${permPills(st)}</div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Assigned members</h2></div></div>
  <div class="list">${assignedMembers(st.id).map(m=>item(esc(m.name),`${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)}`,`<button class="btn small" data-member-detail="${m.id}">Profile</button>`,expiryPill(m))).join("")||empty("No assigned members.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>My attendance history</h2></div></div>
  <div class="list">${att.slice(0,20).map(x=>item(fmtD(x.attendance_date),esc(x.source||"Manual")+(x.checked_out_at?" · Checked out":" · Present"))).join("")||empty("No attendance yet.")}</div></div></div>
 ${hasPerm("can_view_salary")?`<div class="card"><div class="card-head"><div><h2>My salary details</h2><p>Visible because the owner enabled this permission.</p></div></div><div class="stats">${stat("Gross",money(salaryCalc(st).gross),"Monthly base")}${stat("Deductions",money(salaryCalc(st).deduction),"Half-day / absent")}${stat("Estimated payable",money(salaryCalc(st).net),"This month","lime")}</div><div class="list">${S.data.salaryPayments.filter(x=>x.staff_id===st.id).sort((x,y)=>String(y.paid_on||"").localeCompare(String(x.paid_on||""))).map(x=>item(money(x.amount)+" · "+esc(x.salary_month),fmtD(x.paid_on)+" · "+esc(x.method)+" · "+esc(x.receipt_no||""), "",statusPill(x.status))).join("")||empty("No salary payments recorded yet.")}</div></div>`:""}
 <div class="card"><div class="card-head"><div><h2>Edit my staff profile</h2><p>Your role, phone and permissions remain owner-managed.</p></div></div><form id="staffProfileForm" class="form-grid"><label class="field wide"><span>Profile photo</span><input name="photo_file" type="file" accept="image/*"></label><label class="field"><span>Emergency contact name</span><input name="emergency_name" value="${esc(st.emergency_name||"")}"></label><label class="field"><span>Emergency contact phone</span><input name="emergency_phone" type="tel" value="${esc(st.emergency_phone||"")}"></label><label class="field wide"><span>Address</span><textarea name="address" rows="2">${esc(st.address||"")}</textarea></label><div class="form-actions"><button class="btn primary" type="submit">Save my profile</button></div></form></div>
`;
}

function pagePlans(){
 const presets=[["Monthly",30],["3 Months",90],["6 Months",180],["Yearly",365],["Custom",45]];
 return head("Plans & Training","Membership packages, trainer assignments, workout/diet programmes and member progress.",`<div class="row"><button class="btn" data-nav="classes">Classes</button><button class="btn" data-nav="notices">Notices</button><button class="btn" data-nav="notifications">Reminders</button>${hasPerm("plans")?addBtn("plan","Add Plan"):""}</div>`)+
 `<div class="card"><div class="card-head"><div><h2>Quick add plan type</h2><p>Price set kar do, duration auto-filled.</p></div></div>
 <div class="row">${presets.map(([n,d])=>`<button class="btn" data-plan-preset="${n}" data-days="${d}">+ ${n} (${d} days)</button>`).join("")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Plans</h2><p>${S.data.plans.length} plans · ${S.data.members.filter(isActiveMember).length} active members</p></div></div>
 <div class="list">${S.data.plans.map(p=>item(esc(p.name),`${esc(p.plan_type||"Custom")} · ${money(p.price)} · ${p.duration} days · ${S.data.members.filter(m=>m.plan_id===p.id).length} members${p.description?" · "+esc(p.description):""}${p.features?"<br>"+esc(p.features):""}`,
  `${hasPerm("plans")?editBtn("plan",p.id):""}${delBtn("plan",p.id,p.name)}`,p.is_public&&p.is_active?`<span class="pill">On website</span>`:`<span class="pill grey">${p.is_active?"Hidden":"Inactive"}</span>`)).join("")||empty("No plans yet. Add Monthly / 3 Months / Yearly to start selling.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Expired membership tracking</h2><p>${S.data.members.filter(isExpired).length} expired · ${S.data.members.filter(m=>m.status==="Frozen").length} frozen / on hold</p></div><button class="btn small" data-nav="notifications">Send reminders</button></div>
 <div class="list">${S.data.members.filter(m=>isExpired(m)||m.status==="Frozen").map(m=>item(esc(m.name),`${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)} · ${esc(m.phone)}`,`<button class="btn small" data-renew="${m.id}">Renew</button>`,expiryPill(m))).join("")||empty("No expired or frozen memberships.")}</div></div>`;
}

function pageStore(){
 const products=[...S.data.inventoryItems].filter(x=>x.is_active!==false).sort((a,b)=>a.name.localeCompare(b.name));
 const low=products.filter(x=>Number(x.stock_qty||0)<=Number(x.low_stock_at||0));
 const sales=[...S.data.posSales].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
 const shiftSales=sales.filter(x=>(x.created_at||"").slice(0,10)===today());
 const cart=S.posCart||[],subtotal=cart.reduce((sum,x)=>sum+x.unit_price*x.quantity,0);
 const canEdit=isOwner(),members=S.data.members||[];
 return head("Store & POS","Supplement inventory, stock alerts and quick counter billing.",canEdit?addBtn("inventory","Add Product"):"")+
 `<div class="stats">${stat("Products",products.length,"Active inventory","lime")}${stat("Low stock",low.length,"Reorder attention",low.length?"orange":"")}${stat("Bills today",shiftSales.length,"Your recorded sales")}${stat("Cart total",money(subtotal),"Before discount")}</div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Products & inventory</h2><p>Live stock levels · low-stock threshold alerts</p></div>${canEdit?addBtn("inventory","Add Product"):""}</div>
 <div class="list">${products.map(p=>item(esc(p.name),`${esc(p.category||"Product")} · SKU ${esc(p.sku||"—")} · Stock ${p.stock_qty} · Sell ${money(p.selling_price)}`,`${canEdit?editBtn("inventory",p.id):""}<button class="btn small primary" data-pos-add="${p.id}" ${Number(p.stock_qty)<=0?"disabled":""}>Add to bill</button>`,Number(p.stock_qty)<=Number(p.low_stock_at||0)?'<span class="pill warn">Low stock</span>':'<span class="pill">In stock</span>')).join("")||empty("No products added yet. Owner can add supplements and retail items here.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Quick counter bill</h2><p>Stock is reduced only after the sale is confirmed by the server.</p></div></div>
 <div class="list">${cart.map(x=>item(esc(x.name),money(x.unit_price)+" each · "+money(x.unit_price*x.quantity),`<button class="btn small" data-pos-qty="-1" data-item-id="${x.item_id}">−</button><span class="pill">${x.quantity}</span><button class="btn small" data-pos-qty="1" data-item-id="${x.item_id}">+</button><button class="btn small danger" data-pos-remove="${x.item_id}">Remove</button>`)).join("")||empty("Add a product from inventory to start a bill.")}</div>
 <form id="posCheckoutForm" class="form-grid" style="margin-top:16px">
 <label class="field"><span>Payment method</span><select name="payment_method"><option>Cash</option><option>UPI</option><option>Card</option><option>Online</option><option>Bank transfer</option></select></label>
 <label class="field"><span>Discount (₹)</span><input name="discount" type="number" min="0" max="${subtotal}" step="0.01" value="0"></label>
 ${hasPerm("can_manage_members")||canEdit?`<label class="field wide"><span>Member (optional)</span><select name="member_id"><option value="">Walk-in customer</option>${members.map(m=>`<option value="${m.id}">${esc(m.name)} · ${esc(m.phone)}</option>`).join("")}</select></label>`:""}
 <div class="wide row" style="justify-content:space-between"><strong>Subtotal: ${money(subtotal)}</strong><button class="btn primary" type="submit" ${cart.length?"":"disabled"}>Complete sale · ${money(subtotal)}</button></div>
 </form></div></div>
 ${canEdit?`<div class="card"><div class="card-head"><div><h2>Stock attention</h2><p>Products at or below their reorder threshold.</p></div></div><div class="list">${low.map(p=>item(esc(p.name),`Only ${p.stock_qty} left · Alert at ${p.low_stock_at}`,editBtn("inventory",p.id),'<span class="pill warn">Reorder</span>')).join("")||empty("All products are above their low-stock thresholds.")}</div></div>`:""}
 <div class="card"><div class="card-head"><div><h2>Recent POS bills</h2><p>${canEdit?"All recorded sales":"Your own counter sales"} · latest 20</p></div></div><div class="list">${sales.slice(0,20).map(x=>item(esc(x.invoice_no),`${fmtD(String(x.created_at||"").slice(0,10))} · ${esc(x.payment_method)} · ${money(x.total)}`,`<span class="pill">${money(x.total)}</span>`)).join("")||empty("No counter sales yet.")}</div></div>`;
}

function pagePayments(){
 const mine=S.role==="member"?S.data.payments.filter(p=>p.member_id===myMember()?.id):S.role==="staff"&&!hasPerm("can_view_financials")?S.data.payments.filter(p=>p.recorded_by===S.user?.id):S.data.payments;
 const list=[...mine].sort((a,b)=>(b.paid_on||"").localeCompare(a.paid_on||"")).filter(p=>match(memberName(p.member_id),p.method,p.note,p.payment_type,p.payment_status,p.receipt_no));
 const t=today(),pending=latestDuePayments(mine).filter(p=>Number(p.due_amount||0)>0);
 const isStaffCollector=S.role==="staff"&&hasPerm("payments");
 const dueMembers=isStaffCollector?S.data.members.map(m=>({m,amount:pendingOf(m)})).filter(x=>x.amount>0):[];
 const pendingCount=isStaffCollector?dueMembers.length:pending.length;
 const pendingTotal=isStaffCollector?dueMembers.reduce((sum,x)=>sum+x.amount,0):pending.reduce((sum,p)=>sum+Number(p.due_amount||0),0);
 const pendingList=isStaffCollector
  ?dueMembers.map(({m,amount})=>item(esc(m.name),"Outstanding balance "+money(amount),'<button class="btn small" data-add="payment" data-member="'+m.id+'">Collect fee</button>','<span class="pill orange">Due</span>')).join("")
  :pending.map(p=>item(esc(memberName(p.member_id)),"Due "+money(p.due_amount)+" of "+money(p.total_fee)+" · Paid "+money(p.amount)+" · "+fmtD(p.paid_on),'<button class="btn small" data-receipt="'+p.id+'">Receipt</button>',statusPill(p.payment_status))).join("");
 const pendingCard=pendingCount?'<div class="card"><div class="card-head"><div><h2>Pending fees</h2><p>'+(isStaffCollector?"Member balances awaiting collection":"Latest balance per membership period")+'</p></div>${hasPerm("notifications")?`<button class="btn small" data-nav="notifications">Payment reminders</button>`:""}</div><div class="list">'+pendingList+'</div></div>':"";
 return head(S.role==="member"?"My Payments":S.role==="staff"?"My Fee Collections":"Finance & Reports",S.role==="member"?"Your payment history, pending fees and downloadable receipts.":S.role==="staff"&&!hasPerm("can_view_financials")?"Only the collections recorded by your staff login are shown here. Company-wide revenue and P&L are owner-controlled.":"Membership fee collection — cash / UPI / online, full or partial, pending fees, refunds and auto receipts.",
  `<div class="row">${isOwner()?'<button class="btn" data-nav="reports">Reports & Analytics</button>':""}<button class="btn" data-export="payments">⬇ CSV</button>${S.role!=="member"&&hasPerm("payments")?addBtn("payment","Record Payment"):""}</div>`)+
 `<div class="stats">${stat("Today collection",money(collection(mine.filter(p=>p.paid_on===t))),"Daily collection report","lime")}
 ${stat("Monthly collection",money(collection(mine.filter(p=>(p.paid_on||"").slice(0,7)===t.slice(0,7)))),"Monthly collection report")}
 ${stat("Pending fees",money(pendingTotal),pendingCount+" member balances","orange")}
 ${stat("Refunds",money(mine.filter(p=>p.payment_type==="Refund").reduce((s,p)=>s+Number(p.amount||0),0)),mine.filter(p=>p.payment_type==="Refund").length+" refund records")}</div>
 <div class="stats">${stat("Cash",money(collection(mine.filter(p=>p.method==="Cash"))),"Cash collection")}${stat("UPI",money(collection(mine.filter(p=>p.method==="UPI"))),"UPI collection","lime")}
 ${stat("Online",money(collection(mine.filter(p=>["Online","Card","Bank transfer"].includes(p.method)))),"Online / card / bank")}${stat("Total collected",money(collection(mine)),mine.length+" records")}</div>
 ${pendingCard}
 <div class="card"><div class="card-head"><div><h2>Payment history & receipts</h2></div>${searchBox("Search member, method, receipt…")}</div>
 <div class="list">${list.map(p=>item((p.payment_type==="Refund"?"Refund ":"")+money(p.amount)+" · "+esc(memberName(p.member_id)),
  `${esc(p.receipt_no||"Receipt")} · ${fmtD(p.paid_on)} · ${esc(p.method||"Cash")} · ${esc(p.payment_type||"Membership fee")}${p.total_fee?` · Total ${money(p.total_fee)}`:""}${Number(p.due_amount||0)?` · <b>Due ${money(p.due_amount)}</b>`:""}${p.note?" · "+esc(p.note):""}${p.period_end?" · Covers till "+fmtD(p.period_end):""}`,
  `<button class="btn small" data-receipt="${p.id}">🧾 Receipt</button>${S.role!=="member"&&hasPerm("payments")?`${editBtn("payment",p.id)}${delBtn("payment",p.id,"payment")}`:""}`,statusPill(p.payment_type==="Refund"?"Refund":p.payment_status||"Full"))).join("")||empty("No payments recorded yet.")}</div></div>`;
}

function nextClassDates(c){const out=[];for(let i=0;i<14&&out.length<2;i++){const d=addDays(today(),i);if(new Date(d+"T00:00:00").getDay()===Number(c.weekday))out.push(d)}return out}
function pageClasses(){
 const d=S.data,m=myMember();
 const cards=d.classes.filter(c=>c.is_active!==false).sort((a,b)=>a.weekday-b.weekday||String(a.starts_at).localeCompare(String(b.starts_at)));
 return head("Classes",S.role==="member"?"Book your spot. Capacity is checked when you book.":"Weekly schedule. Public classes also show on the website.",
  S.role!=="member"&&hasPerm("classes")?addBtn("class","Add Class"):"")+
 `<div class="card"><div class="card-head"><div><h2>Weekly schedule</h2><p>${cards.length} classes</p></div></div>
 <div class="list">${cards.map(c=>{const dates=nextClassDates(c);
   const actions=S.role==="member"?dates.map(dt=>{const b=d.bookings.find(x=>x.class_id===c.id&&x.member_id===m?.id&&x.booking_date===dt&&x.status==="Booked");
     const count=d.bookings.filter(x=>x.class_id===c.id&&x.booking_date===dt&&x.status==="Booked").length;
     return b?`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel ${fmtD(dt)}</button>`
       :`<button class="btn primary small" data-book="${c.id}" data-date="${dt}">Book ${fmtD(dt)}${c.capacity?` (${count}/${c.capacity})`:""}</button>`}).join("")
    :`${hasPerm("classes")?editBtn("class",c.id):""}${delBtn("class",c.id,c.name)}`;
   const bookedToday=d.bookings.filter(x=>x.class_id===c.id&&x.booking_date===today()&&x.status==="Booked").length;
   return item(esc(c.name),`${DAYS[c.weekday]} · ${String(c.starts_at).slice(0,5)}${c.ends_at?"–"+String(c.ends_at).slice(0,5):""} · Trainer ${esc(staffName(c.trainer_id))}${c.capacity?" · Capacity "+c.capacity:""}${c.description?"<br>"+esc(c.description):""}${isStaff()?"<br>Booked today: "+bookedToday:""}`,
   actions,c.is_public?`<span class="pill">Website</span>`:"")}).join("")||empty("No classes yet. Add HIIT, Yoga, Strength — they appear here and on the website.")}</div></div>`+
 (S.role==="member"&&m?`<div class="card"><div class="card-head"><div><h2>My bookings</h2></div></div><div class="list">${
   d.bookings.filter(b=>b.member_id===m.id&&b.booking_date>=today()).sort((a,b)=>a.booking_date.localeCompare(b.booking_date))
   .map(b=>item(esc(d.classes.find(c=>c.id===b.class_id)?.name||"Class"),fmtD(b.booking_date),`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel</button>`,statusPill(b.status))).join("")||empty("No upcoming bookings. Book a class above.")}</div></div>`:"");
}
function pageLeads(){
 const list=[...S.data.leads].sort((a,b)=>(a.follow_up_date||"9999-12-31").localeCompare(b.follow_up_date||"9999-12-31")||String(b.created_at||"").localeCompare(String(a.created_at||""))).filter(l=>match(l.name,l.phone,l.interest,l.status,l.source,staffName(l.assigned_to)));
 return head("Leads / Free Trials","Website trial requests land here automatically. Call, book, convert.",hasPerm("leads")?addBtn("lead","Add Lead"):"")+
 `<div class="stats">${stat("New leads",S.data.leads.filter(l=>l.status==="New").length,"Waiting for a call","orange")}${stat("Trial booked",S.data.leads.filter(l=>l.status==="Trial booked").length,"Coming to visit")}${stat("Converted",S.data.leads.filter(l=>l.status==="Converted").length,"Became members","lime")}${stat("Total leads",S.data.leads.length,"All enquiries")}</div>
 <div class="card"><div class="card-head"><div><h2>Enquiries</h2></div>${searchBox("Search leads…")}</div>
 <div class="list">${list.map(l=>item(esc(l.name),`${esc(l.phone)}${l.interest?" · "+esc(l.interest):""}${l.preferred_date?" · Trial "+fmtD(l.preferred_date):""}${l.message?"<br>"+esc(l.message):""}<br>Source: ${esc(l.source||"Website")} · Assigned: ${esc(staffName(l.assigned_to))}<br>${l.follow_up_date?"Follow-up: "+fmtD(l.follow_up_date):"No follow-up scheduled"}`,
  `<a class="btn small" href="tel:${esc(l.phone)}">Call</a><button class="btn small" data-convert-lead="${l.id}">Convert</button>${hasPerm("leads")?editBtn("lead",l.id):""}${delBtn("lead",l.id,l.name)}`,statusPill(l.status))).join("")||empty("No leads yet. Free-trial requests from the website will appear here.")}</div></div>`;
}
function pageNotices(){
 return head("Notices",S.role==="member"?"Announcements from your gym.":"Post to members, staff, or the public website.",S.role!=="member"&&hasPerm("notices")?addBtn("notice","New Notice"):"")+
 `<div class="card"><div class="list">${[...S.data.notices].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))
  .map(n=>item(esc(n.title),esc(n.body)+`<br><small>${fmtD(String(n.created_at||today()).slice(0,10))} · Audience: ${esc(n.audience||"all")}${n.is_public?" · On website":""}</small>`,
  hasPerm("notices")?`${editBtn("notice",n.id)}${delBtn("notice",n.id,n.title)}`:"")).join("")||empty("No notices yet.")}</div></div>`;
}
function pageTasks(){
 const list=S.data.tasks.filter(t=>match(t.title,t.details,staffName(t.assigned_to),t.status));
 return head("Tasks",isOwner()?"Assign daily work to your team.":"Your assigned work. Mark done when finished.",addBtn("task","Add Task"))+
 `<div class="card"><div class="card-head"><div><h2>${isOwner()?"All tasks":"Tasks"}</h2><p>${S.data.tasks.filter(t=>t.status!=="Done").length} open</p></div>${searchBox("Search tasks…")}</div>
 <div class="list">${list.map(t=>item(esc(t.title),`${t.details?esc(t.details)+"<br>":""}Assigned: ${esc(staffName(t.assigned_to))}${t.due_date?" · Due "+fmtD(t.due_date):""}`,
  `${t.status!=="Done"?`<button class="btn primary small" data-task-done="${t.id}">Done ✓</button>`:""}${editBtn("task",t.id)}${delBtn("task",t.id,t.title)}`,statusPill(t.status))).join("")||empty("No tasks. Add the first one.")}</div></div>`;
}
let repMonth=today().slice(0,7);
function pageReports(){
 const d=S.data,t=today(),canSeeAttendance=isOwner()||hasPerm("can_scan_attendance");
 const monthKeys=[...Array(6)].map((_,i)=>{const dt=new Date();dt.setMonth(dt.getMonth()-(5-i));return dt.toISOString().slice(0,7)});
 const months=monthKeys.map(key=>({key,label:new Date(key+"-02T00:00:00").toLocaleDateString("en-IN",{month:"short",year:"2-digit"}),
  revenue:collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===key)),
  newMembers:d.members.filter(m=>(m.join_date||String(m.created_at||"").slice(0,10)).slice(0,7)===key).length,
  attendance:d.attendance.filter(a=>a.checkin_date.slice(0,7)===key).length,
  growth:d.members.filter(m=>(m.join_date||String(m.created_at||"").slice(0,10)).slice(0,7)<=key).length}));
 const sel=months.find(m=>m.key===repMonth)||{revenue:collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===repMonth)),
  newMembers:d.members.filter(m=>(m.join_date||"").slice(0,7)===repMonth).length,
  attendance:d.attendance.filter(a=>a.checkin_date.slice(0,7)===repMonth).length};
 const monthExpenses=(d.expenses||[]).filter(x=>(x.expense_date||"").slice(0,7)===repMonth).reduce((sum,x)=>sum+Number(x.amount||0),0);
 const maxRev=Math.max(1,...months.map(m=>Math.abs(m.revenue))),maxNew=Math.max(1,...months.map(m=>m.newMembers)),
  maxAtt=Math.max(1,...months.map(m=>m.attendance)),maxGrowth=Math.max(1,...months.map(m=>m.growth));
 const pending=d.payments.filter(p=>p.payment_type!=="Refund"&&Number(p.due_amount||0)>0);
 const expiry30=d.members.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=30}).sort((a,b)=>a.expiry_date.localeCompare(b.expiry_date));
 const expired=d.members.filter(isExpired);
 const days14=[...Array(14)].map((_,i)=>addDays(t,-13+i));
 const dailyColl=days14.map(day=>collection(d.payments.filter(p=>p.paid_on===day)));
 const maxDaily=Math.max(1,...dailyColl.map(v=>Math.abs(v)));
 const methods=["Cash","UPI","Online","Card","Bank transfer"].map(mth=>({mth,value:collection(d.payments.filter(p=>p.method===mth&&(p.paid_on||"").slice(0,7)===repMonth))}));
 const planCounts=d.plans.map(p=>({name:p.name,count:d.members.filter(m=>m.plan_id===p.id||m.plan===p.name).length}));
 const bar=(label,value,max,display)=>`<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${Math.round(Math.abs(value)/max*100)}%"></i></div><b>${display}</b></div>`;
 return head("Reports & Analytics","Monthly collections received, expenses, new members, expiry, attendance, pending fees and member growth — all exportable.",
  `<div class="row"><input class="search" type="month" id="repMonth" value="${repMonth}" style="max-width:170px">
   <button class="btn" data-export="members">⬇ Members CSV</button><button class="btn" data-export="payments">⬇ Payments CSV</button>
   <button class="btn" data-export="attendance">⬇ Attendance CSV</button><button class="btn" data-export="analytics">⬇ Analytics CSV</button></div>`)+
 `<div class="stats">${stat("Monthly collections",money(sel.revenue),repMonth+" · cash received, net of refunds","lime")}
 ${stat("New members",sel.newMembers,"Joined in "+repMonth)}${canSeeAttendance?stat("Attendance",sel.attendance,"Visits in "+repMonth):stat("Attendance","—","Scanner permission not enabled")}
 ${stat("Pending fees",money(totalPending()),pending.length+" partial payments","orange")}
 ${stat("Operating expenses",money(monthExpenses),repMonth+" recorded expenses")}${stat("Cash surplus",money(sel.revenue-monthExpenses),"Collections received minus expenses; not accrual P&L","orange")}
 ${stat("Total members",d.members.length,d.members.filter(isActiveMember).length+" active · "+expired.length+" expired","lime")}
 ${stat("Expiry next 30 days",expiry30.length,"Renewal pipeline")}${stat("Today collection",money(collection(d.payments.filter(p=>p.paid_on===t))),"Daily collection")}
 ${stat("Member growth",months[5].growth+" total","+"+months.reduce((a,m)=>a+m.newMembers,0)+" in 6 months","orange")}</div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Monthly collections</h2><p>Last 6 months, cash received net of refunds</p></div></div>
  ${months.map(m=>bar(m.label,m.revenue,maxRev,money(m.revenue))).join("")}</div>
 <div class="card"><div class="card-head"><div><h2>New members + growth analytics</h2><p>New joins and cumulative members</p></div></div>
  ${months.map(m=>bar(m.label,m.newMembers,maxNew,"+"+m.newMembers+" · "+m.growth+" total")).join("")}
  <p class="muted">Active ${d.members.filter(isActiveMember).length} · Expired ${expired.length} · Frozen ${d.members.filter(m=>m.status==="Frozen").length} · Inactive ${d.members.filter(m=>m.status==="Inactive").length}</p></div></div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Attendance analytics</h2><p>${canSeeAttendance?"Visits per month":"Scanner permission not enabled — attendance details hidden"}</p></div></div>
  ${months.map(m=>bar(m.label,m.attendance,maxAtt,m.attendance+" visits")).join("")}
  <h3 class="section-title">Top members (${repMonth})</h3><div class="list">${d.members.map(m=>({m,c:d.attendance.filter(a=>a.member_id===m.id&&a.checkin_date.slice(0,7)===repMonth).length})).sort((a,b)=>b.c-a.c).slice(0,6)
   .map(({m,c})=>item(esc(m.name),`Last visit ${fmtD(lastVisit(m.id))}`,`<span class="pill">${c} visits</span>`)).join("")||empty("No attendance yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Payment collection</h2><p>Daily 14 days + method split (${repMonth})</p></div></div>
  ${days14.map((day,i)=>bar(fmtD(day),dailyColl[i],maxDaily,money(dailyColl[i]))).join("")}
  <h3 class="section-title">By method</h3>${methods.map(x=>bar(x.mth,x.value,Math.max(1,...methods.map(y=>Math.abs(y.value))),money(x.value))).join("")}</div></div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Membership expiry</h2><p>Next 30 days + expired</p></div><button class="btn small" data-nav="notifications">Expiry reminders</button></div>
  <div class="list">${[...expiry30,...expired].slice(0,15).map(m=>item(esc(m.name),`${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)} · ${esc(m.phone)}`,`<button class="btn small" data-renew="${m.id}">Renew</button>`,expiryPill(m))).join("")||empty("No expiry in next 30 days.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Pending fees</h2><p>Partial payments due</p></div><button class="btn small" data-nav="notifications">Payment reminders</button></div>
  <div class="list">${pending.map(p=>item(esc(memberName(p.member_id)),`Due <b>${money(p.due_amount)}</b> of ${money(p.total_fee)} · Paid ${money(p.amount)} · ${fmtD(p.paid_on)}`,`<button class="btn small" data-receipt="${p.id}">Receipt</button>`,statusPill(p.payment_status))).join("")||empty("No pending fees. 🎉")}</div>
  <h3 class="section-title">Members by plan</h3>${planCounts.map(p=>bar(esc(p.name),p.count,Math.max(1,d.members.length),p.count)).join("")||empty("No plans yet.")}
  <h3 class="section-title">Trainer assigned members</h3><div class="list">${d.staff.filter(x=>x.is_trainer).map(x=>item(esc(x.name),esc(x.specialty||"Trainer"),`<span class="pill">${assignedMembers(x.id).length} members</span>`)).join("")||empty("No trainers yet.")}</div></div></div>
 <div class="card"><div class="card-head"><div><h2>Operating expenses</h2><p>Owner-managed expense ledger · visible to staff only when financial reporting is explicitly granted.</p></div>${isOwner()?addBtn("expense","Record Expense"):""}</div><div class="list">${[...(d.expenses||[])].sort((a,b)=>String(b.expense_date||"").localeCompare(String(a.expense_date||""))).slice(0,25).map(x=>item(esc(x.category)+" · "+money(x.amount),`${fmtD(x.expense_date)} · ${esc(x.description||"")}${x.vendor?" · "+esc(x.vendor):""} · ${esc(x.payment_method||"Cash")}`,isOwner()?editBtn("expense",x.id)+delBtn("expense",x.id,x.description||x.category):"")).join("")||empty("No operating expenses recorded yet.")}</div></div>`;
}

function pageAttendance(){
 const m=myMember(),list=S.data.attendance.filter(a=>a.member_id===m?.id).sort((a,b)=>b.checkin_date.localeCompare(a.checkin_date));
 if(!m)return head("My Attendance / QR","")+`<div class="card">${empty("No member record linked to this login yet.")}</div>`;
 return head("My Attendance / QR","Show this QR at front desk for QR attendance. History and last visit below.",`<button class="btn primary" data-self-checkin>Check in today</button>`)+
 `<div class="grid2"><div class="card qr-card"><h2 style="font-size:16px">My member QR</h2><div class="qr-box" id="myQr">${qrSVG(m,220)}</div>
  <strong>${esc(m.name)}</strong><small>${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)}</small>
  <div class="row" style="justify-content:center"><button class="btn small" data-download-qr="${m.id}">⬇ Download QR</button><button class="btn small" data-copy-code="${esc(memberCode(m))}">Copy Member ID</button></div></div>
 <div><div class="stats" style="grid-template-columns:1fr 1fr">${stat("This month",list.filter(a=>a.checkin_date.slice(0,7)===today().slice(0,7)).length,"Visits","lime")}
 ${stat("Last visit",fmtD(lastVisit(m.id)),"Most recent check-in")}${stat("Total visits",list.length,"All time")}${stat("Pending fees",money(pendingOf(m)),pendingOf(m)?"Due at front desk":"All clear","orange")}</div>
 <div class="card"><div class="card-head"><div><h2>Attendance history</h2></div></div><div class="list">${list.map(a=>item(fmtD(a.checkin_date),"Checked in · "+esc(a.source||"Manual")+(a.checked_out_at?" · Checked out":""),"",`<span class="pill">✓</span>`)).join("")||empty("No attendance yet. Show your QR at the front desk.")}</div></div></div></div>`;
}
function pageProfileSetup(){
 const p=S.profile||{},meta=S.user?.user_metadata||{};
 const suggested=p.full_name||meta.full_name||meta.name||"";
 return head("Complete your profile","Add your details so the gym owner can identify and approve your access.")+
 `<div class="card" style="max-width:680px"><form id="profileSetupForm" class="form-grid">
  <label class="field wide"><span>Full name</span><input name="full_name" required maxlength="90" autocomplete="name" value="${esc(suggested)}" placeholder="Your full name"></label>
  <label class="field"><span>Phone number</span><input name="phone" type="tel" required maxlength="20" autocomplete="tel" value="${esc(p.phone||"")}" placeholder="Mobile number"></label>
  <label class="field"><span>Date of birth</span><input name="date_of_birth" type="date" value="${esc(p.date_of_birth||"")}"></label>
  <label class="field"><span>Gender</span><select name="gender"><option value="">Prefer not to say</option><option ${p.gender==="Male"?"selected":""}>Male</option><option ${p.gender==="Female"?"selected":""}>Female</option><option ${p.gender==="Other"?"selected":""}>Other</option></select></label>
  <label class="field"><span>Username</span><input value="${esc(S.username||"")}" disabled></label>
  <label class="field wide"><span>Address</span><textarea name="address" rows="2" maxlength="300" placeholder="Your area / city">${esc(p.address||"")}</textarea></label>
  <label class="field wide"><span>Profile photo</span><input name="photo_file" type="file" accept="image/*"><small class="muted">Optional · a clear face photo helps the owner recognise you.</small></label>
  ${p.photo_url?`<div class="wide row">${memberAvatar({name:p.full_name||"You",photo_url:p.photo_url},64)}<small class="muted">Current profile photo</small></div>`:""}
  <div class="form-actions"><button class="btn primary" type="submit">Save my profile</button></div>
 </form></div>`;
}
function pageProfile(){
 const m=myMember();
 if(!m)return head("My Profile","Your gym profile will appear here once your membership is linked.")+`<div class="card">${empty("No member record linked to this login yet. Ask the gym owner to create your login and link it to your member record.")}</div>`;
 const month=attMonth||today().slice(0,7),[calYear,calMonth]=month.split("-").map(Number),daysInMonth=new Date(calYear,calMonth,0).getDate(),monthOffset=new Date(calYear,calMonth-1,1).getDay();
 const visits=S.data.attendance.filter(x=>x.member_id===m.id),visitDays=new Set(visits.filter(x=>(x.checkin_date||"").slice(0,7)===month).map(x=>Number(x.checkin_date.slice(8,10))));
 const calendarCells=[...Array(monthOffset).fill('<span class="calendar-blank"></span>'),...Array.from({length:daysInMonth},(_,i)=>{const day=i+1;return `<span class="calendar-day ${visitDays.has(day)?"present":""}">${day}</span>`})].join("");
 const pending=pendingOf(m),dl=daysLeft(m.expiry_date),initials=(m.name||"M").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
 return head("My Profile","Your personal information, membership and account settings.")+
 `<section class="profile-page">
  <div class="profile-cover">
   <div class="profile-identity">
    <div class="profile-avatar-wrap">${memberAvatar(m,88)}</div>
    <div class="profile-identity-copy"><span class="profile-eyebrow">7 DAYS FITNESS · MEMBER</span><h2>${esc(m.name)}</h2><p>${esc(memberCode(m))} <span>·</span> Member since ${fmtD(m.join_date||m.start_date)}</p></div>
   </div>
   <div class="profile-status">${expiryPill(m)}</div>
  </div>
  <div class="profile-summary-grid">
   <article class="profile-panel membership-panel">
    <div class="profile-panel-top"><div><span class="profile-eyebrow">MEMBERSHIP</span><h3>${esc(planName(m))}</h3></div><span class="profile-mini-icon">✦</span></div>
    <div class="membership-dates"><div><small>VALID FROM</small><strong>${fmtD(m.start_date||m.join_date)}</strong></div><div><small>VALID UNTIL</small><strong>${fmtD(m.expiry_date)}</strong></div></div>
    <div class="membership-progress"><div><span>${m.status==="Frozen"?"Membership paused":dl===null?"Membership status":dl<0?"Membership expired":Math.max(0,dl)+" days remaining"}</span><b>${m.status==="Frozen"?"On hold":dl!==null&&dl<0?"Expired":"Active"}</b></div><div class="membership-track"><i style="width:${m.status==="Frozen"||dl!==null&&dl<0?0:Math.min(100,Math.max(8,dl===null?100:dl/30*100))}%"></i></div></div>
    <div class="membership-foot"><span>Trainer</span><strong>${esc(staffName(m.trainer_id))}</strong></div>
   </article>
   <article class="profile-panel profile-quick-stats">
    <div class="profile-panel-top"><div><span class="profile-eyebrow">YOUR ACTIVITY</span><h3>Gym at a glance</h3></div></div>
    <div class="profile-stat-row"><div><strong>${visits.length}</strong><small>Total visits</small></div><div><strong>${visits.filter(a=>(a.checkin_date||"").slice(0,7)===today().slice(0,7)).length}</strong><small>This month</small></div><div><strong>${money(pending)}</strong><small>Pending dues</small></div></div>
    <div class="profile-last-visit"><span>Last visit</span><strong>${fmtD(lastVisit(m.id))}</strong></div>
   </article>
  </div>
  <div class="profile-content-grid">
   <section class="profile-panel">
    <div class="profile-section-head"><div><span class="profile-eyebrow">PERSONAL INFORMATION</span><h3>About you</h3><p>Review the details saved with your gym account.</p></div></div>
    <div class="profile-details-grid">
     <div class="profile-detail"><small>Full name</small><strong>${esc(m.name||"—")}</strong></div>
     <div class="profile-detail"><small>Mobile number</small><strong>${esc(m.phone||"—")}</strong></div>
     <div class="profile-detail"><small>Date of birth / Age</small><strong>${m.date_of_birth?fmtD(m.date_of_birth):ageOf(m)!==null?esc(ageOf(m)+" years"):"—"}</strong></div>
     <div class="profile-detail"><small>Gender</small><strong>${esc(m.gender||"—")}</strong></div>
     <div class="profile-detail profile-detail-wide"><small>Address</small><strong>${esc(m.address||"Not added")}</strong></div>
     <div class="profile-detail"><small>Fitness goal</small><strong>${esc(m.goal||"Not added")}</strong></div>
     <div class="profile-detail"><small>Emergency contact</small><strong>${esc(m.emergency_name||"Not added")}${m.emergency_phone?" · "+esc(m.emergency_phone):""}</strong></div>
    </div>
    <div class="profile-note">Name, phone number and membership details are managed by the gym team. You can update your emergency contact and profile photo below.</div>
   </section>
   <section class="profile-panel">
    <div class="profile-section-head"><div><span class="profile-eyebrow">PROFILE SETTINGS</span><h3>Contact & photo</h3><p>Keep your emergency details up to date.</p></div></div>
    <form id="memberContactForm" class="profile-form">
     <label class="field"><span>Emergency contact name</span><input name="emergency_name" value="${esc(m.emergency_name||"")}" placeholder="Contact person's name"></label>
     <label class="field"><span>Emergency contact phone</span><input name="emergency_phone" type="tel" value="${esc(m.emergency_phone||"")}" placeholder="Mobile number"></label>
     <label class="field"><span>Update profile photo</span><input name="photo_file" type="file" accept="image/*"></label>
     ${S.data.bodyMeasurements.some(x=>x.member_id===m.id)?"":`<div class="profile-form-pair"><label class="field"><span>Height (cm)</span><input name="height_cm" type="number" min="1" step="0.1" placeholder="Optional"></label><label class="field"><span>Weight (kg)</span><input name="weight_kg" type="number" min="1" step="0.1" placeholder="Optional"></label></div>`}
     <button class="btn primary" type="submit">Save changes</button>
    </form>
   </section>
  </div>
  <section class="profile-panel profile-activity">
   <div class="profile-section-head"><div><span class="profile-eyebrow">ATTENDANCE</span><h3>Your gym visits</h3><p>${visitDays.size} check-ins recorded in ${month}.</p></div><label class="profile-month-picker"><span>Month</span><input type="month" id="attMonth" value="${month}"></label></div>
   <div class="profile-activity-grid"><div class="attendance-calendar">${["Su","Mo","Tu","We","Th","Fr","Sa"].map(x=>`<span class="calendar-weekday">${x}</span>`).join("")}${calendarCells}</div>
    <div class="profile-recent-visits"><h4>Recent visits</h4><div class="list">${visits.sort((a,b)=>b.checkin_date.localeCompare(a.checkin_date)).slice(0,6).map(a=>item(fmtD(a.checkin_date),esc(a.source||"Gym entry")+(a.checked_out_at?" · Checked out":" · Checked in"),"",'<span class="pill">Visited</span>')).join("")||empty("Your check-ins will appear here.")}</div></div>
   </div>
  </section>
  <div class="profile-content-grid profile-account-grid">
   <section class="profile-panel">
    <div class="profile-section-head"><div><span class="profile-eyebrow">MEMBERSHIP REQUESTS</span><h3>Need a pause?</h3><p>Request a membership freeze. The gym team must approve it before your membership changes.</p></div></div>
    <form id="freezeRequestForm" class="profile-form">
     <div class="profile-form-pair"><label class="field"><span>Start date</span><input name="requested_start" type="date" min="${today()}" required></label><label class="field"><span>End date</span><input name="requested_end" type="date" min="${today()}" required></label></div>
     <label class="field"><span>Reason (optional)</span><textarea name="reason" rows="2" placeholder="Tell us why you need a pause"></textarea></label>
     <button class="btn" type="submit">Send freeze request</button>
    </form>
    <div class="profile-request-list">${S.data.freezeRequests.filter(x=>x.member_id===m.id).sort((x,y)=>String(y.created_at||"").localeCompare(String(x.created_at||""))).slice(0,3).map(x=>item(fmtD(x.requested_start)+" – "+fmtD(x.requested_end),esc(x.reason||"No reason provided"),"",statusPill(x.status))).join("")||'<p class="muted">No requests submitted.</p>'}</div>
   </section>
  </div>
 </section>`;
}
function notifSuggestions(){
 const t=today(),out=[],gym=S.data.settings.gym_name||"7DaysFitness";
 for(const m of S.data.members){
  const dl=daysLeft(m.expiry_date);
  if(dl!==null&&dl>=0&&dl<=7)out.push({member_id:m.id,notification_type:"Membership expiry",title:"Membership expiry reminder",message:`Hi ${m.name}, your ${planName(m)} membership at ${gym} expires on ${fmtD(m.expiry_date)} (${dl} days left). Please renew to continue training.`,phone:m.phone});
  if(dl!==null&&dl<0)out.push({member_id:m.id,notification_type:"Membership renewal",title:"Membership renewal reminder",message:`Hi ${m.name}, your membership at ${gym} expired on ${fmtD(m.expiry_date)}. Renew today and restart your fitness journey!`,phone:m.phone});
  if(pendingOf(m)>0)out.push({member_id:m.id,notification_type:"Payment due",title:"Payment due reminder",message:`Hi ${m.name}, pending fees of ${money(pendingOf(m))} are due at ${gym}. Please clear at the front desk. Thank you!`,phone:m.phone});
  if(m.date_of_birth){const dob=m.date_of_birth.slice(5),now=t.slice(5);
   const diff=Math.round((new Date(t.slice(0,4)+"-"+dob)-new Date(t))/864e5);
   if(diff===0)out.push({member_id:m.id,notification_type:"Birthday",title:"Birthday wishes",message:`Happy Birthday ${m.name}! 🎂 Wishing you a strong and healthy year from ${gym}.`,phone:m.phone});
   else if(diff>0&&diff<=7)out.push({member_id:m.id,notification_type:"Birthday",title:"Upcoming birthday",message:`Hi ${m.name}, advance Happy Birthday from ${gym}! 🎂`,phone:m.phone});}
 }
 return out;
}
function pageNotifications(){
 const mine=S.role==="member"?S.data.notifications.filter(n=>n.member_id===myMember()?.id):S.data.notifications;
 const sugg=S.role==="member"?[]:notifSuggestions();
 return head(S.role==="member"?"My Notifications":"Notifications",
  S.role==="member"?"Expiry, payment, renewal and birthday messages from your gym.":"Expiry / payment due / renewal / birthday reminders. WhatsApp & SMS open with ready message — auto-send needs a provider, so queue/log is saved here honestly.",
  S.role==="member"?"":`<div class="row"><button class="btn" data-export="notifications">⬇ CSV log</button><button class="btn primary" data-queue-notifs>Queue all reminders (${sugg.length})</button></div>`)+
 (S.role!=="member"?`<div class="stats">${stat("Expiry reminders",sugg.filter(n=>n.notification_type==="Membership expiry").length,"Expiring in 7 days","orange")}
 ${stat("Payment due",sugg.filter(n=>n.notification_type==="Payment due").length,"Pending fees")}${stat("Renewal",sugg.filter(n=>n.notification_type==="Membership renewal").length,"Expired members","lime")}
 ${stat("Birthday",sugg.filter(n=>n.notification_type==="Birthday").length,"Today / next 7 days")}</div>
 <div class="card"><div class="card-head"><div><h2>Ready reminders</h2><p>Tap WhatsApp/SMS to send from your phone, or queue all into the log.</p></div></div>
 <div class="list">${sugg.map((n,i)=>item(esc(n.title)+" · "+esc(memberName(n.member_id)),esc(n.message),
  `<a class="btn small primary" target="_blank" rel="noopener" href="${waLink(n.phone,n.message)}" data-notif-send="${i}" data-channel="WhatsApp">WhatsApp</a><a class="btn small" href="${smsLink(n.phone,n.message)}" data-notif-send="${i}" data-channel="SMS">SMS</a>`,statusPill(n.notification_type))).join("")||empty("No reminders due right now. 🎉")}</div></div>`:"")+
 `<div class="card"><div class="card-head"><div><h2>Notification queue / log</h2><p>Saved in database — queued, opened and sent history.</p></div></div>
 <div class="list">${[...mine].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||""))).map(n=>item(esc(n.title)+" · "+esc(memberName(n.member_id)),
  `${esc(n.message)}<br>${esc(n.channel)} · ${esc(n.notification_type)} · ${fmtD(String(n.scheduled_for||n.created_at||today()).slice(0,10))}`,
  S.role==="member"?"":`<a class="btn small" target="_blank" rel="noopener" href="${n.channel==="SMS"?smsLink(n.phone,n.message):waLink(n.phone,n.message)}" data-notif-open="${n.id}">Open ${esc(n.channel)}</a>${n.status!=="Sent"?`<button class="btn small primary" data-notif-sent="${n.id}">Mark sent</button>`:""}`,statusPill(n.status))).join("")||empty("No notifications queued yet.")}</div></div>`;
}


function websiteTrainers(){return isOwner()?S.data.staff.filter(x=>x.is_trainer):(S.data.websiteTrainers||[])}
function pageWebsite(){
 if(!hasPerm("website"))return head("Website Editor","Owner only — or staff the owner grants Website Editor permission.")+`<div class="card">${empty("You do not have website permission. Ask the owner to enable Website Editor in your staff permissions.")}</div>`;
 const g=S.data.settings,plans=[...S.data.plans].sort((a,b)=>(a.sort_order??99)-(b.sort_order??99)||a.price-b.price);
 const f=(n,l,v="",type="text")=>`<label class="field"><span>${l}</span><input name="${n}" type="${type}" value="${esc(v||"")}"></label>`;
 const ta=(n,l,v="")=>`<label class="field wide"><span>${l}</span><textarea name="${n}" rows="2">${esc(v||"")}</textarea></label>`;
 return head("Website Editor","Owner controls the public website from here — plans, trainers, classes, notices, hero, trial text, contact and Menu visibility. Save → public pages update from Supabase.",`<a class="btn" href="../" target="_blank" rel="noopener">View website ↗</a>`)+
 `<div class="card"><div class="card-head"><div><h2>Hero, trial & contact</h2><p>Homepage headline/image, free-trial text, address, hours and Menu button.</p></div></div>
 <form id="websiteSettingsForm" class="form-grid">
 ${f("gym_name","Gym name",g.gym_name)}${f("phone","Phone",g.phone,"tel")}${f("email","Email",g.email,"email")}${f("whatsapp","WhatsApp number",g.whatsapp,"tel")}
 ${f("instagram","Instagram handle / link",g.instagram)}${f("hours","Hours",g.hours)}
 ${ta("address","Address",g.address)}${ta("hero_headline","Hero headline (one line per row)",g.hero_headline||"TRAIN\nHARD.\nEVERY DAY.")}
 ${ta("hero_subtext","Hero subtext",g.hero_subtext)}${f("hero_image_url","Hero image URL (or upload below)",g.hero_image_url,"url")}
 <label class="field wide"><span>Upload hero image</span><input name="hero_image_file" type="file" accept="image/*">${g.hero_image_url?`<img class="website-thumb" src="${esc(g.hero_image_url)}" alt="">`:""}</label>
 ${f("trial_heading","Trial heading",g.trial_heading)}${f("trial_button_text","Trial button text",g.trial_button_text)}${ta("trial_text","Trial text",g.trial_text)}
 <label class="check wide"><input type="checkbox" name="show_management_menu" ${g.show_management_menu===false?"":"checked"}> <span><b>Show Gym Management option in public menu</b><br><small class="muted">Hide the Gym Management link without hiding the main navigation; direct /app/ login remains available.</small></span></label>
 <div class="form-actions"><button class="btn primary" type="submit">Save website</button></div></form></div>
 <div class="card"><div class="card-head"><div><h2>Website plans</h2><p>Name, price, duration, features, Popular badge, order, show/hide.</p></div>${addBtn("plan","Add Plan")}</div>
 <div class="list">${plans.map(p=>item(esc(p.name),`${money(p.price)} · ${p.duration} days · ${esc(p.features||p.description||"")}`,editBtn("plan",p.id)+delBtn("plan",p.id,p.name),p.is_popular?`<span class="pill">POPULAR</span>`:p.is_public&&p.is_active?`<span class="pill">On website</span>`:`<span class="pill grey">Hidden</span>`)).join("")||empty("No plans yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Trainers on website</h2><p>Name, role/specialty, bio and photo. Upload goes to Supabase Storage.</p></div><button class="btn primary" data-website-trainer="">+ Add Trainer</button></div>
 <div class="list">${websiteTrainers().map(t=>item(esc(t.name),`${esc(t.specialty||t.role||"Coach")}${t.bio?" · "+esc(t.bio):""}`,`<button class="btn small" data-website-trainer="${t.id}">Edit</button>`,t.is_public&&t.status==="Active"?`<span class="pill">On website</span>`:`<span class="pill grey">Hidden</span>`)).join("")||empty("No trainers yet. Add the first trainer profile.")}</div></div>
 <div class="grid2"><div class="card"><div class="card-head"><div><h2>Classes</h2><p>Schedule, trainer, image, show/hide.</p></div>${addBtn("class","Add Class")}</div>
 <div class="list">${S.data.classes.map(c=>item(esc(c.name),`${DAYS[c.weekday]} · ${String(c.starts_at).slice(0,5)} · ${esc(staffName(c.trainer_id))}`,editBtn("class",c.id)+delBtn("class",c.id,c.name),c.is_public&&c.is_active?`<span class="pill">On website</span>`:`<span class="pill grey">Hidden</span>`)).join("")||empty("No classes yet.")}</div></div>
 <div class="card"><div class="card-head"><div><h2>Notices</h2><p>Tick “Show on website” + Published.</p></div>${addBtn("notice","Add Notice")}</div>
 <div class="list">${S.data.notices.map(n=>item(esc(n.title),esc(n.body),editBtn("notice",n.id)+delBtn("notice",n.id,n.title),n.is_public&&n.published?`<span class="pill">On website</span>`:`<span class="pill grey">Hidden</span>`)).join("")||empty("No notices yet.")}</div></div></div>`;
}
async function uploadWebsiteImage(file,folder){
 if(!file)return null;
 try{
  const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg";
  const path=folder+"/"+Date.now()+"-"+Math.random().toString(36).slice(2,8)+"."+ext;
  const {error}=await sb.storage.from("website-images").upload(path,file,{upsert:false,contentType:file.type||undefined});
  if(error)throw error;
  return sb.storage.from("website-images").getPublicUrl(path).data.publicUrl;
 }catch(e){
  // Fallback only if storage bucket/SQL not run yet: compressed data URL.
  const fake={elements:{photo_file:{files:[file]}}};return photoFromForm(fake);
 }
}
function websiteTrainerForm(id){
 const t=websiteTrainers().find(x=>x.id===id)||{};
 showModal(id?"Edit trainer":"Add trainer",`<form id="websiteTrainerForm" class="form-grid" data-id="${id||""}">
 <label class="field"><span>Trainer name</span><input name="name" required value="${esc(t.name||"")}"></label>
 <label class="field"><span>Role</span><input name="role" value="${esc(t.role||"Trainer")}"></label>
 <label class="field"><span>Specialty</span><input name="specialty" value="${esc(t.specialty||"")}" placeholder="Strength · Muscle"></label>
 <label class="field"><span>Website order</span><input name="website_sort" type="number" min="0" value="${t.website_sort??""}"></label>
 <label class="field wide"><span>Bio</span><textarea name="bio" rows="3">${esc(t.bio||"")}</textarea></label>
 <label class="field wide"><span>Photo URL</span><input name="photo_url" type="url" value="${esc(t.photo_url||"")}"></label>
 <label class="field wide"><span>Or upload photo</span><input name="photo_file" type="file" accept="image/*">${t.photo_url?`<img class="website-thumb" src="${esc(t.photo_url)}" alt="">`:""}</label>
 <label class="check"><input type="checkbox" name="is_public" ${t.is_public===false?"":"checked"}> Show on website</label>
 <label class="check"><input type="checkbox" name="is_active" ${t.status==="Inactive"?"":"checked"}> Active</label>
 <div class="form-actions"><button type="button" class="btn" onclick="document.getElementById('modal').classList.add('hidden')">Cancel</button><button class="btn primary" type="submit">Save trainer</button></div></form>`);
}
function pageSettings(){
 const g=S.data.settings;
 const f=(n,l,v="",type="text")=>`<label class="field"><span>${l}</span><input name="${n}" type="${type}" value="${esc(v||"")}"></label>`;
 return head("Settings & Migration","Gym configuration, public website controls, accounts and data migration.",`<div class="row"><button class="btn" data-nav="website">Website Editor</button><button class="btn" data-nav="accounts">Accounts</button><button class="btn" data-nav="notices">Notices</button><button class="btn" data-nav="tasks">Team Tasks</button></div>`)+
 `<div class="card"><div class="card-head"><div><h2>Gym information</h2><p>Saved here → shown on website Visit page and app header.</p></div></div>
 <form id="settingsForm" class="form-grid">
  ${f("gym_name","Gym name",g.gym_name)}${f("phone","Phone",g.phone,"tel")}
  ${f("email","Email",g.email,"email")}${f("whatsapp","WhatsApp number",g.whatsapp,"tel")}
  ${f("instagram","Instagram handle / link",g.instagram)}${f("hours","Hours (e.g. Mon–Sun 6 AM–10 PM)",g.hours)}
  <label class="field wide"><span>Address</span><textarea name="address" rows="2">${esc(g.address||"")}</textarea></label>
  <div class="form-actions"><button class="btn primary" type="submit">Save settings</button></div></form></div>
 <div class="card"><div class="card-head"><div><h2>Public website management access</h2><p>Show or hide the Gym Management option inside the public website menu. The main navigation stays available. Direct software link <b>/app/</b> also remains available.</p></div></div>
 <form id="managementMenuForm" class="form-grid">
  <label class="check wide"><input type="checkbox" name="show_management_menu" ${g.show_management_menu===false?"":"checked"}> <span><b>Show Gym Management option in public menu</b><br><small class="muted">Turn off to hide the management entry. Turn on when staff or members need to sign in from the website.</small></span></label>
  <div class="form-actions"><button class="btn primary" type="submit">${g.show_management_menu===false?"Menu is hidden — save":"Menu is visible — save"}</button></div>
 </form></div>
 <div class="card"><div class="card-head"><div><h2>Owner login accounts</h2><p>Create another owner login for this same gym. The existing owner login will remain unchanged.</p></div></div>
  <form id="ownerAccountForm" class="form-grid">
   <label class="field"><span>Gym ID</span><input value="${esc(S.gym?.code||"")}" readonly></label>
   <label class="field"><span>New owner username</span><input name="username" type="text" autocomplete="off" placeholder="Choose username" required minlength="3" maxlength="64"></label>
   <label class="field"><span>New owner password</span><input name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" required minlength="8" maxlength="128"></label>
   <label class="field"><span>Owner name (optional)</span><input name="full_name" type="text" placeholder="Owner name" maxlength="100"></label>
   <p class="muted wide">Only an already signed-in owner can create another owner account. Passwords are stored securely and are never displayed later.</p>
   <div class="form-actions"><button class="btn primary" type="submit">Create owner login</button></div>
  </form>
 </div>
 <div class="card"><div class="card-head"><div><h2>GGMS / legacy member migration</h2><p>Import a CSV export. Name and mobile number are required; plan and trainer are matched by name where possible. Existing mobile numbers are skipped.</p></div></div>
  <form id="ggmsImportForm" class="form-grid">
   <label class="field wide"><span>Choose GGMS CSV file</span><input id="ggmsCsvFile" name="csv_file" type="file" accept=".csv,text/csv" required></label>
   <p class="muted wide">Recognised columns include Name, Phone/Mobile, Email, Plan/Package, Joining Date, Start Date, Expiry/Valid Till, Status, Gender, DOB, Age, Address, Trainer, Total Fee, Paid Amount, Due Amount and Payment Method.</p>
   <p id="ggmsImportStatus" class="muted wide">No file selected. Export members as CSV from your old gym software, then import it here.</p>
   <div class="form-actions"><button class="btn primary" type="submit">Validate & Import Members</button></div>
  </form>
 </div>`;
}

function parseCsvRows(text){
 const rows=[];let row=[],field="",quoted=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i],next=text[i+1];
  if(quoted){if(ch==='"'&&next==='"'){field+='"';i++}else if(ch==='"')quoted=false;else field+=ch}
  else if(ch==='"')quoted=true;
  else if(ch===","){row.push(field);field=""}
  else if(ch==="\n"){row.push(field);rows.push(row);row=[];field=""}
  else if(ch!=="\r")field+=ch;
 }
 if(field.length||row.length){row.push(field);rows.push(row)}
 return rows.filter(r=>r.some(v=>String(v).trim()!==""));
}
function csvKey(v){return String(v||"").toLowerCase().replace(/[^a-z0-9]/g,"")}
function csvGet(row,headers,names){
 const keys=names.map(csvKey);
 for(let i=0;i<headers.length;i++)if(keys.includes(csvKey(headers[i]))&&row[i]!==undefined)return String(row[i]).trim();
 return "";
}
function csvDate(v){
 const s=String(v||"").trim();if(!s)return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
 let m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
 if(m)return m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");
 return null;
}
function prepareGgmsImport(text){
 const parsed=parseCsvRows(String(text||"").replace(/^\uFEFF/,""));
 if(parsed.length<2)throw new Error("CSV must contain a header row and at least one member row.");
 const headers=parsed[0],rows=[],invalid=[],duplicates=[];
 const existing=new Set(S.data.members.map(m=>String(m.phone||"").replace(/\D/g,"").replace(/^91(?=\d{10}$)/,"").replace(/^0(?=\d{10}$)/,"")));
 for(let i=1;i<parsed.length;i++){
  const r=parsed[i],name=csvGet(r,headers,["name","member name","full name","customer name"]);
  const rawPhone=csvGet(r,headers,["phone","mobile","mobile number","contact","contact number","phone number"]);
  const phone=rawPhone.replace(/\D/g,"").replace(/^91(?=\d{10}$)/,"").replace(/^0(?=\d{10}$)/,"");
  if(!name||!/^\d{10}$/.test(phone)){invalid.push(i+1);continue}
  if(existing.has(phone)){duplicates.push(i+1);continue}
  existing.add(phone);
  const planLabel=csvGet(r,headers,["plan","package","membership","membership plan","package name"]);
  const plan=S.data.plans.find(p=>String(p.name||"").trim().toLowerCase()===planLabel.toLowerCase());
  const trainerLabel=csvGet(r,headers,["trainer","trainer name","coach"]);
  const trainer=S.data.staff.find(p=>String(p.name||"").trim().toLowerCase()===trainerLabel.toLowerCase());
  const joinDate=csvDate(csvGet(r,headers,["join date","joining date","date joined"]))||today();
  const startDate=csvDate(csvGet(r,headers,["start date","membership start"]))||joinDate;
  const expiryDate=csvDate(csvGet(r,headers,["expiry date","expiry","valid till","valid until","end date"]))||(plan?addDays(startDate,Number(plan.duration||30)):null);
  const statusRaw=csvGet(r,headers,["status","membership status"]).toLowerCase();
  const status=statusRaw.includes("freeze")?"Frozen":statusRaw.includes("inactive")?"Inactive":statusRaw.includes("expire")?"Expired":"Active";
  const totalRaw=csvGet(r,headers,["total fee","total amount","fee","membership fee","package amount"]);
  const paidRaw=csvGet(r,headers,["paid amount","paid","amount paid","received"]);
  const dueRaw=csvGet(r,headers,["due amount","due","balance","pending"]);
  const totalFee=totalRaw?Math.max(0,Number(totalRaw.replace(/[₹,\s]/g,""))||0):0;
  const paidAmount=paidRaw?Math.max(0,Number(paidRaw.replace(/[₹,\s]/g,""))||0):0;
  const dueAmount=dueRaw?Math.max(0,Number(dueRaw.replace(/[₹,\s]/g,""))||0):Math.max(0,totalFee-paidAmount);
  const paymentMethod=csvGet(r,headers,["payment method","payment mode","mode"]).toLowerCase();
  const method=paymentMethod.includes("upi")?"UPI":paymentMethod.includes("card")?"Card":paymentMethod.includes("bank")?"Bank transfer":paymentMethod.includes("online")?"Online":"Cash";
  const code="7DF-"+joinDate.slice(0,4)+"-"+Math.random().toString(36).slice(2,8).toUpperCase();
  rows.push({
   member:{name,phone,email:csvGet(r,headers,["email","email address"])||null,plan:plan?.name||planLabel||null,plan_id:plan?.id||null,
    join_date:joinDate,start_date:startDate,expiry_date:expiryDate,status,member_code:code,
    qr_token:Math.random().toString(36).slice(2)+Date.now().toString(36),
    gender:csvGet(r,headers,["gender"])||null,date_of_birth:csvDate(csvGet(r,headers,["dob","date of birth","birth date"])),
    age:Number(csvGet(r,headers,["age"]))||null,address:csvGet(r,headers,["address","location"])||null,
    goal:csvGet(r,headers,["goal","fitness goal"])||null,trainer_id:trainer?.id||null},
   payment:totalFee>0||paidAmount>0||dueAmount>0?{total_fee:totalFee,amount:paidAmount,due_amount:dueAmount,method,payment_status:dueAmount>0?(paidAmount>0?"Partial":"Pending"):"Full",paid_on:csvDate(csvGet(r,headers,["paid on","payment date","date paid"]))||today(),period_start:startDate,period_end:expiryDate,note:"Imported from GGMS CSV"}:null
  });
 }
 return {rows,invalid,duplicates,total:parsed.length-1};
}
async function importGgmsFile(file){
 const text=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=reject;reader.readAsText(file)});
 const parsed=prepareGgmsImport(text);
 if(!parsed.rows.length)throw new Error("No valid new members found. Check the Name and Phone columns.");
 const summary="Ready to import "+parsed.rows.length+" members. Skipped "+parsed.duplicates.length+" duplicate phone numbers and "+parsed.invalid.length+" invalid rows. Continue?";
 if(!confirm(summary))return {cancelled:true};
 const memberRows=parsed.rows.map(x=>({...x.member,...(S.gym?.id?{gym_id:S.gym.id}:{})}));
 const {data:inserted,error}=await sb.from("members").insert(memberRows).select("*");
 if(error)throw error;
 S.data.members.push(...(inserted||[]));
 const payments=[];
 for(const m of inserted||[]){
  const source=parsed.rows.find(x=>x.member.phone===m.phone);
  if(source?.payment)payments.push({...source.payment,...(S.gym?.id?{gym_id:S.gym.id}:{}),member_id:m.id,payment_type:"Membership fee",recorded_by:S.user?.id||null,receipt_no:"7DF-IMP-"+Date.now().toString(36).toUpperCase()+"-"+Math.random().toString(36).slice(2,5).toUpperCase()});
 }
 let paymentError=null;
 if(payments.length){const result=await sb.from("payments").insert(payments).select("*");if(result.error)paymentError=result.error;else S.data.payments.push(...(result.data||[]))}
 await loadAll(false);
 return {imported:(inserted||[]).length,duplicates:parsed.duplicates.length,invalid:parsed.invalid.length,payments:payments.length,paymentError};
}

function pageGlobal(){
 if(!isSuper())return head("Global Admin","Super admin only.")+`<div class="card">${empty("This page is only available to the super admin.")}</div>`;
 const gyms=[...S.gyms].sort((a,b)=>String(gymNameOf(a)).localeCompare(String(gymNameOf(b))));
 return head("Global Admin","Create gyms, manage their owners and enter a gym workspace.",
  `<div class="row"><button class="btn" data-refresh-gyms>↻ Refresh gyms</button></div>`)+
 `<div class="stats">${stat("Gyms",gyms.length,"All gyms on the platform","lime")}${stat("Active gyms",gyms.filter(gymIsActive).length,"Currently enabled")}${stat("Selected gym",esc(S.gym?.name||S.gym?.code||"None"),S.gym?.code?esc(S.gym.code):"Enter a gym to open its workspace","orange")}</div>
 ${S.gymsError?`<div class="card">${empty("Could not load gyms: "+esc(S.gymsError))}</div>`:""}
 <div class="card"><div class="card-head"><div><h2>Create gym + first owner</h2><p>The owner signs in with the Gym ID, username and password below.</p></div></div>
  <form id="createGymForm" class="form-grid">
   <label class="field"><span>Gym name</span><input name="name" required maxlength="120" placeholder="e.g. 7DaysFitness"></label>
   <label class="field"><span>Gym ID (code)</span><input name="gym_code" required maxlength="64" placeholder="e.g. 7daysfitness@863"></label>
   <label class="field"><span>Owner full name</span><input name="owner_full_name" required maxlength="100" placeholder="Owner name"></label>
   <label class="field"><span>Owner username</span><input name="owner_username" required minlength="3" maxlength="64" autocomplete="off" placeholder="Choose username"></label>
   <label class="field"><span>Owner password</span><input name="owner_password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">Passwords are stored securely and are never displayed later.</p>
   <div class="form-actions"><button class="btn primary" type="submit">Create gym + owner</button></div>
  </form></div>
 <div class="card"><div class="card-head"><div><h2>All gyms</h2><p>Enter a gym to open its owner workspace, or activate / deactivate it.</p></div>${searchBox("Search gym name or Gym ID…")}</div>
  <div class="list">${gyms.filter(g=>match(gymNameOf(g),gymCodeOf(g),g.status)).map(g=>{
   const id=gymIdOf(g),active=gymIsActive(g),selected=S.gym?.id&&String(S.gym.id)===String(id);
   return item(esc(gymNameOf(g)||"Gym"),"Gym ID <b>"+esc(gymCodeOf(g)||"—")+"</b>"+(selected?" · currently selected":""),
    `<button class="btn small primary" data-enter-gym="${esc(id)}" data-gym-name="${esc(gymNameOf(g))}" data-gym-code="${esc(gymCodeOf(g))}">${selected?"Re-enter gym":"Enter gym"}</button><button class="btn small" data-create-gym-owner="${esc(id)}" data-gym-name="${esc(gymNameOf(g))}">Create owner</button><button class="btn small ${active?"danger":""}" data-gym-toggle="${esc(id)}" data-gym-name="${esc(gymNameOf(g))}" data-gym-code="${esc(gymCodeOf(g))}" data-gym-active="${active?"1":"0"}">${active?"Deactivate":"Activate"}</button>`,
    active?'<span class="pill">Active</span>':'<span class="pill grey">Inactive</span>');
  }).join("")||empty(S.gymsError?"Gyms could not be loaded.":"No gyms yet. Create the first gym above.")}</div></div>`;
}
function recordNameForAccount(a){
 if(a.record?.name)return a.record.name;
 const rid=a.record?.id||a.record_id||a.member_id||a.staff_id;
 if(!rid)return "";
 return S.data.members.find(m=>String(m.id)===String(rid))?.name||S.data.staff.find(s=>String(s.id)===String(rid))?.name||"";
}
function pageAccounts(){
 if(!isOwner())return head("Accounts","Owner only.")+`<div class="card">${empty("Only the gym owner can manage login accounts.")}</div>`;
 const accounts=[...S.accounts].sort((a,b)=>String(a.username||"").localeCompare(String(b.username||"")));
 const unlinkedMembers=S.data.members.filter(m=>!m.user_id);
 const unlinkedStaff=S.data.staff.filter(s=>!s.user_id);
 const recordOptions=[
  ...unlinkedMembers.map(m=>`<option value="member:${esc(m.id)}">Member · ${esc(m.name)} · ${esc(m.phone||"")}</option>`),
  ...unlinkedStaff.map(s=>`<option value="staff:${esc(s.id)}">Staff · ${esc(s.name)} · ${esc(s.role||"Staff")}</option>`)].join("");
 return head("Accounts","Login accounts for "+esc(S.gym?.name||S.data.settings.gym_name||"this gym")+(S.gym?.code?" · Gym ID <b>"+esc(S.gym.code)+"</b>":"")+". Create logins, reset passwords and activate or deactivate accounts.",
  `<div class="row"><button class="btn" data-refresh-accounts>↻ Refresh accounts</button></div>`)+
 `<div class="stats">${stat("Accounts",accounts.length,"Owner, staff and member logins","lime")}${stat("Active",accounts.filter(accountIsActive).length,"Currently enabled")}${stat("Records without login",unlinkedMembers.length+unlinkedStaff.length,unlinkedMembers.length+" members · "+unlinkedStaff.length+" staff","orange")}</div>
 ${S.accountsError?`<div class="card">${empty("Could not load accounts: "+esc(S.accountsError))}</div>`:""}
 ${(()=>{const live=S.data.members.filter(m=>m.status==="Active"&&!m.deleted_at&&!m.is_blocked);
   const noLogin=live.filter(m=>!m.user_id).length;
   return `<div class="card bulk-card"><div class="card-head"><div>
    <h2>🔑 Member logins — bulk create (live members)</h2>
    <p>${live.length} live/active members · <b>${noLogin} without a login</b>. Expired members are not bulk-created — they get a default login automatically on renewal, or create one manually anytime from their member card.</p>
    <p class="muted">Default rule — Username: <code>fullname@last4phone</code> (e.g. rahulsharma@5678) · Password: <code>fullname+first4phone</code>. On first login each member sets their own username + password in a popup. Safe to run again: existing logins are skipped.</p></div>
    <button class="btn primary" type="button" data-bulk-logins ${noLogin?"":"disabled"}>${noLogin?"Create logins for "+noLogin+" live members":"All live members have logins ✓"}</button></div>
    <p class="muted" id="bulkProgress" aria-live="polite"></p></div>`})()}
 <div class="grid2">
 <div class="card"><div class="card-head"><div><h2>Create login for existing record</h2><p>For a member or staff record that has no login yet.</p></div></div>
  <form id="createRecordLoginForm" class="form-grid">
   <label class="field wide"><span>Member / staff record</span><select name="record" required><option value="">Select a record without a login</option>${recordOptions}</select></label>
   ${recordOptions?"":'<p class="muted wide">Every member and staff record already has a login.</p>'}
   <label class="field"><span>Account role</span><select name="role"><option value="member">Member</option><option value="staff">Staff</option><option value="owner">Owner (staff records only)</option></select></label>
   <label class="field"><span>Username</span><input name="username" required minlength="3" maxlength="64" autocomplete="off" placeholder="Choose username"></label>
   <label class="field wide"><span>Password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">They sign in with Gym ID <b>${esc(S.gym?.code||"")}</b>, this username and password. You can view this password later from their card, unless they change it themselves on first login.</p>
   <div class="form-actions"><button class="btn primary" type="submit" ${recordOptions?"":"disabled"}>Create login</button></div>
  </form></div>
 <div class="card"><div class="card-head"><div><h2>Create owner login</h2><p>Another owner account for this same gym. Existing owners stay unchanged.</p></div></div>
  <form id="createOwnerAccountForm" class="form-grid">
   <label class="field"><span>Gym ID</span><input value="${esc(S.gym?.code||"")}" readonly></label>
   <label class="field"><span>Owner full name</span><input name="full_name" maxlength="100" placeholder="Owner name"></label>
   <label class="field"><span>Username</span><input name="username" required minlength="3" maxlength="64" autocomplete="off" placeholder="Choose username"></label>
   <label class="field"><span>Password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <div class="form-actions"><button class="btn primary" type="submit">Create owner login</button></div>
  </form>
  <div class="card-head" style="margin-top:18px"><div><h2>Change my password</h2><p>Update the password for your own login.</p></div></div>
  <form id="changeOwnPasswordForm" class="form-grid">
   <label class="field"><span>Current password</span><input name="current_password" type="password" required autocomplete="current-password"></label>
   <label class="field"><span>New password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <div class="form-actions"><button class="btn" type="submit">Change my password</button></div>
  </form></div>
 </div>
 <div class="card"><div class="card-head"><div><h2>All accounts</h2><p>Reset a password or activate / deactivate an account. A member password you set can be viewed from the member card.</p></div>${searchBox("Search username, name or role…")}</div>
  <div class="list">${(()=>{const filtered=accounts.filter(a=>match(a.username,a.full_name,a.name,a.role,recordNameForAccount(a)));
   const shown=filtered.slice(0,100);
   return shown.map(a=>{
   const id=accountIdOf(a),active=accountIsActive(a),linked=recordNameForAccount(a);
   const label=a.full_name||a.name||linked||a.username||"Account";
   const recType=a.record?.type||(a.role==="member"?"member":a.role==="staff"?"staff":"");
   const recId=a.record?.id||"";
   return item(esc(label),"Username <b>"+esc(a.username||"—")+"</b> · "+esc(roleText(a.role))+(linked&&linked!==label?" · linked to "+esc(linked):"")+(a.must_change_password?" · must change on next login":""),
    `<button class="btn small" data-cred-username="${recType}:${recId}" data-account-id="${esc(id)}" data-current-username="${esc(a.username||"")}">✎ Username</button>
     <button class="btn small" data-cred-setpw="${recType}:${recId}" data-account-id="${esc(id)}">Set password</button>
     ${recId?`<button class="btn small" data-cred-regen="${recType}:${recId}">↺ Default</button>`:""}
     <button class="btn small ${a.must_change_password?"primary":""}" data-cred-force="${recType}:${recId}" data-account-id="${esc(id)}" data-force="${a.must_change_password?"0":"1"}">${a.must_change_password?"✓ Force change ON":"Force change"}</button>
     <button class="btn small ${active?"danger":""}" data-account-toggle="${esc(id)}" data-account-active="${active?"1":"0"}" data-account-label="${esc(a.username||label)}">${active?"Deactivate":"Activate"}</button>`,
    active?'<span class="pill">Active</span>':'<span class="pill grey">Inactive</span>');
  }).join("")+(filtered.length>shown.length?`<p class="muted">Showing first ${shown.length} of ${filtered.length} accounts — search by username or name to find one.</p>`:"")
   ||empty(S.accountsError?"Accounts could not be loaded.":"No accounts yet.")})()}</div></div>`;
}
function pageChangePassword(){
 // First-login popup: required modal, logout is the only way out.
 // Username prefilled + editable, new password + confirm. Server
 // checks uniqueness, clears the flag and the owner-visible copy,
 // and returns a fresh session that stays remembered.
 const name=S.profile?.full_name||S.username||"";
 return `<div class="first-login-backdrop">
  <div class="first-login-card" role="dialog" aria-modal="true" aria-label="Set your username and password">
   <div class="brand"><div class="brand-icon">7</div><div><strong>${esc(S.data.settings.gym_name||S.gym?.name||"7DaysFitness")}</strong><small>GYM MANAGEMENT</small></div></div>
   <h2>Welcome${name?", "+esc(String(name).split(" ")[0]):""} 👋</h2>
   <p class="muted">This is your first login with a temporary password. Set your own username and password to continue — you will use these every time. Gym ID stays <b>${esc(S.gym?.code||"")}</b>.</p>
   <form id="firstLoginForm" class="form-grid">
    <label class="field wide"><span>Your username</span>
     <input name="username" required minlength="3" maxlength="64" autocomplete="username"
      value="${esc(S.username||"")}" placeholder="Choose your username">
     <small class="muted">Letters, numbers, dots, dashes, underscores, optionally one @ — like name@1234.</small></label>
    <label class="field wide"><span>New password</span>
     <input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
    <label class="field wide"><span>Confirm new password</span>
     <input name="confirm" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Type it again"></label>
    <p class="error hidden wide" id="firstLoginError"></p>
    <div class="form-actions">
     <button class="btn primary big" type="submit" id="firstLoginBtn">Save &amp; enter my dashboard</button>
    </div>
   </form>
   <button class="btn small first-login-logout" type="button" data-first-logout>Log out instead</button>
  </div></div>`;
}
function pageDetailsForm(){
 const m=myMember(),p=S.profile||{};
 const rec=m||{},st=memberDetailsStatus(m);
 const val=(a,b)=>esc(rec[a]||p[b||a]||"");
 return `<div class="first-login-backdrop"><div class="first-login-card details-card" role="dialog" aria-modal="true" aria-label="Complete your details">
  <div class="brand"><div class="brand-icon">7</div><div><strong>${esc(S.data.settings.gym_name||S.gym?.name||"7DaysFitness")}</strong><small>GYM MANAGEMENT</small></div></div>
  <h2>Complete your details 📝</h2>
  <p class="muted">One minute only. These details help the gym reach you in an emergency and wish you on your birthday.</p>
  <div class="details-progress"><span>Profile ${st.pct}% complete</span><span class="details-track"><i style="width:${st.pct}%"></i></span></div>
  <form id="detailsForm" class="form-grid">
   <label class="field wide"><span>Profile photo</span>
    <span class="row" style="align-items:center">${memberAvatar({name:rec.name||p.full_name||"You",photo_url:rec.photo_url||p.photo_url},56)}
    <input name="photo_file" type="file" accept="image/*"></span>
    <small class="muted">Compressed automatically before saving.</small></label>
   <label class="field"><span>Date of birth</span><input name="date_of_birth" type="date" max="${today()}" value="${val("date_of_birth")}"></label>
   <label class="field"><span>Gender</span><select name="gender">
    <option value="">Select</option>
    ${["Female","Male","Other","Prefer not to say"].map(g=>`<option ${ (rec.gender||p.gender)===g?"selected":""}>${g}</option>`).join("")}</select></label>
   <label class="field"><span>Emergency contact name</span><input name="emergency_name" maxlength="90" value="${val("emergency_name")}" placeholder="Family member name"></label>
   <label class="field"><span>Emergency contact phone</span><input name="emergency_phone" type="tel" maxlength="20" value="${val("emergency_phone")}" placeholder="Mobile number"></label>
   <label class="field wide"><span>Address</span><textarea name="address" rows="2" maxlength="300" placeholder="Area / city">${val("address")}</textarea></label>
   <label class="field wide"><span>Email (optional)</span><input name="contact_email" type="email" maxlength="120" value="${esc(rec.email||p.contact_email||"")}" placeholder="you@example.com"></label>
   <p class="error hidden wide" id="detailsError"></p>
   <div class="form-actions">
    <button class="btn primary big" type="submit" id="detailsBtn">Save my details</button>
    <button class="btn" type="button" data-skip-details>Skip for now</button>
   </div>
  </form></div></div>`;
}
const PAGES={overview:pageOverview,training:pageTraining,store:pageStore,people:pageAccounts,accounts:pageAccounts,global:pageGlobal,checkin:pageCheckin,members:pageMembers,staff:pageStaff,memberships:pagePlans,payments:pagePayments,classes:pageClasses,leads:pageLeads,notices:pageNotices,tasks:pageTasks,reports:pageReports,website:pageWebsite,settings:pageSettings,attendance:pageAttendance,notifications:pageNotifications,staffprofile:pageStaffProfile,profile:pageProfile};
function render(){
 document.body.classList.toggle("first-login-lock",!!S.mustChangePassword);
 if(S.mustChangePassword){
  renderNav();const content=$("content");content.dataset.page="first-login";content.classList.remove("page-enter");
  content.innerHTML=pageChangePassword();void content.offsetWidth;content.classList.add("page-enter");
  const u=content.querySelector('[name="username"]');if(u){u.focus();u.setSelectionRange(u.value.length,u.value.length)}
  return;
 }
 if(S.detailsFormOpen&&S.role==="member"&&!S.mustChangePassword){
  renderNav();const content=$("content");content.dataset.page="details-form";content.classList.remove("page-enter");
  content.innerHTML=pageDetailsForm();void content.offsetWidth;content.classList.add("page-enter");return;
 }
 if(S.mustCompleteProfile){
  renderNav();const content=$("content");content.dataset.page="profile-setup";content.classList.remove("page-enter");
  content.innerHTML=pageProfileSetup();void content.offsetWidth;content.classList.add("page-enter");return;
 }
 if(!PAGES[S.page]||!canPage(S.page)||(!isOwner()&&!navAllowedPages().includes(S.page)))S.page=isSuper()&&!S.gym?.id?"global":"overview";
 renderNav();
 const content=$("content");content.dataset.page=S.page;content.classList.remove("page-enter");
 content.innerHTML=(PAGES[S.page]||pageOverview)();
 void content.offsetWidth;content.classList.add("page-enter");
 bindMemberScroll();
 const s=$("search");if(s){s.addEventListener("input",()=>{S.search=s.value;S.ui.memberShown=50;const pos=s.selectionStart;render();const n=$("search");n.focus();n.setSelectionRange(pos,pos)})}
}

/* ---------- Member detail / renewal / freeze / receipt / QR ---------- */
function showModal(title,html){$("modalTitle").textContent=title;$("modalBody").innerHTML=html;$("modal").classList.remove("hidden")}
function memberDetail(id){
 const m=S.data.members.find(x=>x.id===id);if(!m)return;
 if(isOwner()&&S.memberCreds===null&&!S.memberCredsLoading)
  fetchMemberCredentials(()=>{if(!$("modal").classList.contains("hidden"))memberDetail(id)});
 const pays=S.data.payments.filter(p=>p.member_id===id).sort((a,b)=>(b.paid_on||"").localeCompare(a.paid_on||""));
 const att=S.data.attendance.filter(a=>a.member_id===id).sort((a,b)=>b.checkin_date.localeCompare(a.checkin_date));
 const evs=S.data.events.filter(e=>e.member_id===id).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
 const nots=S.data.notifications.filter(n=>n.member_id===id);
 showModal("Member profile & history",`
 <div class="member-head">${memberAvatar(m,72)}<div><h3>${esc(m.name)} ${expiryPill(m)}</h3>
 <p>${esc(memberCode(m))} · ${esc(m.phone)}${m.email?" · "+esc(m.email):""}<br>
 ${ageOf(m)!==null?"Age "+ageOf(m)+" · ":""}${m.gender?esc(m.gender)+" · ":""}${m.date_of_birth?"DOB "+fmtD(m.date_of_birth)+" · ":""}${esc(m.address||"")}<br>
 Emergency: ${esc(m.emergency_name||"—")} ${esc(m.emergency_phone||"")} · Trainer: ${esc(staffName(m.trainer_id))}<br>
 Joined ${fmtD(m.join_date)} · Membership ${fmtD(m.start_date||m.join_date)} → ${fmtD(m.expiry_date)} · Status ${esc(m.status)}${m.status==="Frozen"?" since "+fmtD(m.freeze_start):""}<br>
 Last visit ${fmtD(lastVisit(m.id))} · Pending fees <b>${money(pendingOf(m))}</b></p></div>
 <div class="qr-box small-qr">${qrSVG(m,130)}<small>${esc(memberCode(m))}</small></div></div>
 <div class="profile-facts">
  <div class="profile-fact"><span>Plan</span><strong>${esc(planName(m))}</strong></div>
  <div class="profile-fact"><span>Expiry</span><strong>${fmtD(m.expiry_date)}</strong></div>
  <div class="profile-fact"><span>Pending due</span><strong>${money(pendingOf(m))}</strong></div>
  <div class="profile-fact"><span>Status</span><strong>${esc(m.status||"—")}</strong></div>
 </div>
 <div class="details-progress" style="margin:10px 0"><span>Details ${memberDetailsStatus(m).pct}% complete${memberDetailsStatus(m).complete?"":" · missing "+esc(memberDetailsStatus(m).missing.join(", "))}</span><span class="details-track"><i style="width:${memberDetailsStatus(m).pct}%"></i></span></div>
 ${isOwner()?`<div class="profile-creds">${credentialHtml(m)}</div>`:""}
 <div class="row" style="margin:14px 0">
  <button class="btn primary small" data-renew="${m.id}">Renew membership</button>
  ${isOwner()?(m.user_id?'<span class="pill">Login linked</span>':'<button class="btn small primary" data-nav="accounts">Create member login</button>'):""}
  ${m.status==="Frozen"?`<button class="btn small" data-unfreeze="${m.id}">Unfreeze (extend expiry)</button>`:`<button class="btn small" data-freeze="${m.id}">Freeze / Hold</button>`}
  <button class="btn small" data-add="payment" data-member="${m.id}">Record payment</button>
  <button class="btn small" data-download-qr="${m.id}">⬇ QR</button>
  <a class="btn small" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", message from "+(S.data.settings.gym_name||"7DaysFitness"))}">WhatsApp</a>
  <button class="btn small" data-edit="member" data-id="${m.id}">Edit</button></div>
 <h3 class="section-title">Membership history</h3><div class="list">${evs.map(e=>item(esc(e.event_type),`${esc(e.plan_name||"")} ${e.start_date?fmtD(e.start_date)+" → "+fmtD(e.expiry_date):""} ${e.amount?"· "+money(e.amount):""} ${e.note?"· "+esc(e.note):""}`)).join("")||empty("No membership events yet. Renewals/freezes will appear here.")}</div>
 <h3 class="section-title">Payment history</h3><div class="list">${pays.map(p=>item(money(p.amount)+" · "+esc(p.payment_type||"Fee"),`${fmtD(p.paid_on)} · ${esc(p.method)} · ${esc(p.receipt_no||"")}${Number(p.due_amount||0)?" · Due "+money(p.due_amount):""}`,`<button class="btn small" data-receipt="${p.id}">Receipt</button>`,statusPill(p.payment_status||"Full"))).join("")||empty("No payments yet.")}</div>
 <h3 class="section-title">Attendance history (${att.length})</h3><div class="list">${att.slice(0,15).map(a=>item(fmtD(a.checkin_date),esc(a.source||"Manual")+(a.checked_out_at?" · Checked out":""))).join("")||empty("No attendance yet.")}</div>
 <h3 class="section-title">Notifications (${nots.length})</h3><div class="list">${nots.slice(0,10).map(n=>item(esc(n.title),esc(n.message),"",statusPill(n.status))).join("")||empty("No notifications yet.")}</div>`);
}
// Expired members get a default login automatically on renewal (and
// new active members on joining) if they have none. Server creates
// name@last4 / name+first4 with must_change_password; owner can view
// it on the member card until the member sets their own.
async function ensureDefaultLogin(m){
 if(!m||m.user_id)return null;
 try{
  const r=await invokeFn("account-admin",{action:"regenerate_default",member_id:m.id});
  m.user_id=m.user_id||"linked";if(r?.username)m.username=r.username;
  clearMemberCreds();
  return r;
 }catch(err){return {error:err.message||"login could not be created"}}
}
function renewForm(id){
 const m=S.data.members.find(x=>x.id===id);if(!m)return;
 showModal("Renew membership — "+m.name,`<form id="renewForm" class="form-grid">
 <label class="field"><span>Plan</span><select name="plan_id" required>${S.data.plans.map(p=>`<option value="${p.id}" ${m.plan_id===p.id?"selected":""}>${esc(p.name)} — ${money(p.price)} / ${p.duration} days</option>`).join("")}</select></label>
 <label class="field"><span>Renewal start</span><input name="start_date" type="date" value="${isExpired(m)?today():(m.expiry_date||today())}" required></label>
 <label class="field"><span>Total fee (₹)</span><input name="total_fee" type="number" min="0" step="any" value="${S.data.plans.find(p=>p.id===m.plan_id)?.price||""}"></label>
 <label class="field"><span>Amount paid now (₹)</span><input name="amount" type="number" min="0" step="any" value="${S.data.plans.find(p=>p.id===m.plan_id)?.price||""}"></label>
 <label class="field"><span>Method</span><select name="method">${["Cash","UPI","Online","Card","Bank transfer"].map(v=>`<option>${v}</option>`).join("")}</select></label>
 <label class="field"><span>Note</span><input name="note" value="Membership renewal"></label>
 <p class="muted wide">Expiry auto-extends by plan duration. Partial payment creates pending fees + receipt.</p>
 <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" type="submit">Renew + receipt</button></div></form>`);
 $("renewForm").addEventListener("submit",async e=>{e.preventDefault();
  const v=Object.fromEntries(new FormData(e.target).entries()),plan=S.data.plans.find(p=>p.id===v.plan_id);
  const start=v.start_date,expiry=addDays(start,Number(plan.duration||30));
  try{
   await updateRow("members",m.id,{plan_id:plan.id,plan:plan.name,start_date:start,expiry_date:expiry,status:"Active",freeze_start:null,freeze_end:null},"members");
   const pay=await insertRow("payments",{member_id:m.id,payment_type:"Membership fee",total_fee:Number(v.total_fee||plan.price),amount:Number(v.amount||0),
    due_amount:Math.max(0,Number(v.total_fee||plan.price)-Number(v.amount||0)),
    payment_status:Number(v.amount||0)<=0?"Pending":Number(v.amount)<Number(v.total_fee||plan.price)?"Partial":"Full",
    method:v.method,paid_on:today(),period_start:start,period_end:expiry,note:v.note,receipt_no:"7DF-R-"+Date.now().toString(36).toUpperCase()},"payments");
   await insertRow("membership_events",{member_id:m.id,event_type:"Renewal",plan_id:plan.id,plan_name:plan.name,start_date:start,expiry_date:expiry,amount:Number(v.amount||0),note:v.note},"events").catch(()=>{});
   const login=await ensureDefaultLogin(m);
   closeModal();render();
   toast("Membership renewed till "+fmtD(expiry)+" ✓"+(login?.username?" Login created: "+login.username+" (default password — view on member card)":login?.error?" Login not created: "+login.error:""));
   showReceipt(pay.id);
  }catch(err){alert(err.message)}});
}
async function freezeMember(id,unfreeze=false){
 const m=S.data.members.find(x=>x.id===id);if(!m)return;
 try{
  if(unfreeze){const days=m.freeze_start?Math.max(0,Math.round((new Date(today())-new Date(m.freeze_start))/864e5)):0;
   const expiry=m.expiry_date?addDays(m.expiry_date,days):m.expiry_date;
   await updateRow("members",id,{status:"Active",freeze_end:today(),frozen_days:Number(m.frozen_days||0)+days,expiry_date:expiry},"members");
   await insertRow("membership_events",{member_id:id,event_type:"Unfreeze",plan_name:planName(m),expiry_date:expiry,note:days+" frozen days added to expiry"},"events").catch(()=>{});
   toast("Unfrozen ✓ expiry extended "+days+" days");
  }else{
   if(!confirm("Freeze / hold "+m.name+"'s membership from today?"))return;
   await updateRow("members",id,{status:"Frozen",freeze_start:today(),freeze_end:null},"members");
   await insertRow("membership_events",{member_id:id,event_type:"Freeze / Hold",plan_name:planName(m),start_date:today(),expiry_date:m.expiry_date},"events").catch(()=>{});
   toast("Membership frozen / on hold");
  }
  closeModal();render();
 }catch(err){alert(err.message)}
}
function receiptHTML(p){
 const m=S.data.members.find(x=>x.id===p.member_id)||{},gym=S.data.settings;
 return `<div class="receipt" id="receiptBox"><div class="receipt-head"><div class="brand-icon">7</div><div><strong>${esc(gym.gym_name||"7DaysFitness")}</strong><small>${esc(gym.address||"")} ${esc(gym.phone||"")}</small></div></div>
 <h3>${p.payment_type==="Refund"?"Refund Receipt":"Payment Receipt"}</h3>
 <table><tr><td>Receipt no</td><td><b>${esc(p.receipt_no||"—")}</b></td></tr>
 <tr><td>Date</td><td>${fmtD(p.paid_on)}</td></tr><tr><td>Member</td><td>${esc(m.name||memberName(p.member_id))} (${esc(memberCode(m.id?m:{id:p.member_id}))})</td></tr>
 <tr><td>Plan</td><td>${esc(planName(m.id?m:{}))}${p.period_end?" · till "+fmtD(p.period_end):""}</td></tr>
 <tr><td>Total fee</td><td>${money(p.total_fee??p.amount)}</td></tr>
 <tr><td>${p.payment_type==="Refund"?"Refunded":"Paid"} (${esc(p.method||"Cash")})</td><td><b>${money(p.amount)}</b></td></tr>
 <tr><td>Pending due</td><td>${money(p.due_amount||0)}</td></tr>
 <tr><td>Status</td><td>${esc(p.payment_status||"Full")}</td></tr>${p.note?`<tr><td>Note</td><td>${esc(p.note)}</td></tr>`:""}</table>
 <p class="muted">Thank you for training with us. Stay strong 💪</p></div>`;
}
function showReceipt(id){const p=S.data.payments.find(x=>x.id===id);if(!p)return;
 showModal("Receipt "+(p.receipt_no||""),receiptHTML(p)+`<div class="row" style="margin-top:14px">
 <button class="btn primary" data-print-receipt>🖨 Print receipt</button>
 <button class="btn" data-download-receipt="${p.id}">⬇ Download receipt</button>
 <a class="btn" target="_blank" rel="noopener" href="${waLink(S.data.members.find(m=>m.id===p.member_id)?.phone,"Receipt "+(p.receipt_no||"")+": "+money(p.amount)+" paid at "+(S.data.settings.gym_name||"7DaysFitness")+" on "+fmtD(p.paid_on)+". Pending: "+money(p.due_amount||0))}">WhatsApp receipt</a></div>`)}
function downloadFile(name,content,type="text/html"){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
async function attendanceToggle(memberId,source="Manual"){
 const m=S.data.members.find(x=>x.id===memberId);if(!m)throw new Error("Member not found");
 const existing=S.data.attendance.find(a=>a.member_id===memberId&&a.checkin_date===today());
 if(existing?.checked_out_at){toast(m.name+" already completed attendance today");return}
 const needsOverride=m.status!=="Active"||isExpired(m);
 const allowOverride=needsOverride&&source!=="Self";
 if(needsOverride){
  const reason=m.status==="Frozen"?"membership is frozen":isExpired(m)?"membership is expired":"membership is inactive";
  if(source==="Self")return;
  if(!isOwner()&&!hasPerm("can_override_attendance"))throw new Error("Your account can scan attendance but cannot override inactive or expired memberships. Ask the owner to enable override permission.");
  if(!confirm(m.name+"'s "+reason+". Record attendance anyway?"))return;
 }
 const {data,error}=await sb.rpc("attendance_toggle",{p_member_id:memberId,p_source:source,p_checkin_date:today(),p_allow_override:allowOverride});
 if(error)throw error;
 const i=S.data.attendance.findIndex(a=>a.id===data.id);
 if(i>=0)S.data.attendance[i]=data;else S.data.attendance.push(data);
 toast(m.name+(data.action==="checked_out"?" checked out ✓":" checked in ✓ ("+source+")"));
}
function findByCode(code){
 code=String(code||"").trim();const raw=code.replace(/^7DF:/i,"");
 return S.data.members.find(m=>m.qr_token===raw||memberCode(m).toLowerCase()===raw.toLowerCase()||memberCode(m).toLowerCase()===code.toLowerCase()||m.phone.replace(/\D/g,"")===raw.replace(/\D/g,""));
}
let qrStream=null,qrTimer=null;
async function startQrScan(){
 const box=$("qrScanner");if(!box)return;box.classList.remove("hidden");
 const msg=$("qrScanMsg"),video=$("qrVideo");
 if(!("BarcodeDetector" in window)){msg.textContent="Camera QR scan not supported in this browser. Type Member ID below — manual attendance works.";return}
 try{
  qrStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
  video.srcObject=qrStream;await video.play();
  const detector=new BarcodeDetector({formats:["qr_code"]});
  qrTimer=setInterval(async()=>{try{const codes=await detector.detect(video);
   if(codes.length){const m=findByCode(codes[0].rawValue);stopQrScan();
    if(m){await attendanceToggle(m.id,"QR");render()}else alert("QR not recognised: "+codes[0].rawValue)}}
  catch(e){}},450);
 }catch(err){msg.textContent="Camera permission denied/unavailable. Type Member ID below for manual attendance."}
}
function stopQrScan(){if(qrTimer)clearInterval(qrTimer);qrTimer=null;if(qrStream)qrStream.getTracks().forEach(t=>t.stop());qrStream=null;$("qrScanner")?.classList.add("hidden")}


/* ---------- Forms / CRUD ---------- */
let editing=null;
function openForm(type,record=null,prefill={}){
 editing=record?{type,id:record.id}:null;
 const cfg=ENT[type];$("modalTitle").textContent=(record?"Edit ":"Add ")+cfg.label;
 const val=n=>n.startsWith("perm_")?(record?(()=>{const k=n.slice(5),legacy={can_manage_enquiries:"leads",can_manage_members:"members",can_collect_fees:"payments",can_scan_attendance:"attendance",can_assign_plans:"plans",can_use_pos:"pos",can_view_financials:"reports",can_view_salary:"salary"};return record.permissions?.[k]===true||record.permissions?.[legacy[k]]===true})():false):(record?.[n]??prefill[n]??"");
 $("modalBody").innerHTML=`<form id="recordForm" class="form-grid">${cfg.fields.map(([n,l,t,req,opts,wide])=>{
  if(type==="member"&&n.startsWith("initial_")&&(editing||(!isOwner()&&!hasPerm("payments"))))return "";
  if(t==="photo")return `<label class="field ${wide||""}"><span>${l}</span><input name="photo_file" type="file" accept="image/*"><input name="${n}" type="hidden" value="${esc(val(n))}">${val(n)?`<img class="member-photo" style="width:64px;height:64px" src="${esc(val(n))}" alt="">`:"<small class=muted>Photo saved with member profile</small>"}</label>`;
  if(t==="checkbox")return `<label class="check ${wide||""}"><input type="checkbox" name="${n}" ${val(n)===true||val(n)==="true"||(!record&&["is_public","is_active","published"].includes(n))?"checked":""}> ${l}</label>`;
  if(t==="select"){const os=(opts?opts():[]);return `<label class="field ${wide||""}"><span>${l}</span><select name="${n}" ${req?"required":""}><option value="">— Select —</option>${os.map(o=>`<option value="${esc(o.v)}" ${String(val(n))===String(o.v)?"selected":""}>${esc(o.l)}</option>`).join("")}</select></label>`}
  if(t==="textarea")return `<label class="field ${wide||""}"><span>${l}</span><textarea name="${n}" rows="3" ${req?"required":""}>${esc(val(n))}</textarea></label>`;
  return `<label class="field ${wide||""}"><span>${l}</span><input name="${n}" type="${t}" value="${esc(String(val(n)).slice(0,t==="time"?5:100))}" ${req?"required":""} ${t==="number"?'step="any" min="0"':""}></label>`}).join("")}
  ${!record&&isOwner()&&(type==="member"||type==="staff")?`<div class="wide card" style="margin:4px 0;padding:14px"><h3 style="margin:0 0 6px">Login access (optional)</h3><p class="muted">Create their gym app login now. Leave both fields blank to add only the record.</p>${type==="staff"?'<label class="field"><span>Account access</span><select name="login_role"><option value="staff">Staff login</option><option value="owner">Owner login</option></select></label>':'<input type="hidden" name="login_role" value="member">'}<label class="field"><span>Login username</span><input name="login_username" type="text" autocomplete="off" placeholder="Choose username" maxlength="64"></label><label class="field"><span>Login password</span><input name="login_password" type="password" autocomplete="new-password" placeholder="At least 8 characters" minlength="8" maxlength="128"></label><small class="muted">Choose Member, Staff or Owner access. Password is securely stored and cannot be viewed later.</small></div>`:''}
  <div class="form-actions"><button type="button" class="btn" id="cancelForm">Cancel</button><button class="btn primary" type="submit">Save ${cfg.label}</button></div></form>`;
 $("modal").classList.remove("hidden");
 $("cancelForm").onclick=closeModal;
 $("recordForm").addEventListener("submit",e=>saveForm(e,type));
}
function closeModal(){$("modal").classList.add("hidden");editing=null}
function cleanValues(type,form){
 const cfg=ENT[type],raw=Object.fromEntries(new FormData(form).entries()),out={};
 for(const [n,,t] of cfg.fields){
  if(t==="checkbox")out[n]=!!form.elements[n]?.checked;
  else if(raw[n]===""||raw[n]===undefined)out[n]=null;
  else if(t==="number"||n==="weekday")out[n]=Number(raw[n]);
  else out[n]=String(raw[n]).trim();
 }
 if(type==="member"){const p=S.data.plans.find(x=>x.id===out.plan_id);
  if(!out.join_date)out.join_date=today(); if(!out.start_date)out.start_date=out.join_date;
  if(!out.member_code)out.member_code="7DF-"+out.join_date.slice(0,4)+"-"+Math.random().toString(36).slice(2,8).toUpperCase();
  if(!editing&&!out.qr_token)out.qr_token=Math.random().toString(36).slice(2)+Date.now().toString(36);
  if(p){out.plan=p.name;if(!out.category||out.category==="Regular")out.category=p.category||out.category||"Regular";if(!out.expiry_date)out.expiry_date=addDays(out.start_date,Number(p.duration||30))}}
 if(type==="staff"){out.permissions={};for(const [k] of PERMS){out.permissions[k]=!!out["perm_"+k];delete out["perm_"+k]}
  if(out.role==="Trainer")out.is_trainer=true}
 if(type==="salary"){if(!out.paid_on)out.paid_on=today();if(!out.salary_month)out.salary_month=today().slice(0,7);
  if(!editing)out.receipt_no="7DF-SAL-"+Date.now().toString(36).toUpperCase()}
 if(type==="expense"){if(!out.expense_date)out.expense_date=today()}
 if(type==="inventory"){out.stock_qty=Math.max(0,Number(out.stock_qty||0));out.low_stock_at=Math.max(0,Number(out.low_stock_at??5))}
 if(type==="payment"){
  if(!out.paid_on)out.paid_on=today();
  const member=S.data.members.find(m=>m.id===out.member_id);
  if(!out.period_start)out.period_start=member?.start_date||member?.join_date||null;
  if(!out.period_end)out.period_end=member?.expiry_date||null;
  if(out.payment_type==="Refund"){out.due_amount=0;out.payment_status="Full"}
  else if(out.payment_type==="Membership fee"){
   const previous=S.data.payments.filter(p=>p.member_id===out.member_id&&p.payment_type==="Membership fee"
    &&p.period_start===(out.period_start||null)&&p.period_end===(out.period_end||null)
    &&(!editing||editing.type!=="payment"||p.id!==editing.id));
   if(out.total_fee===null||out.total_fee===undefined||out.total_fee==="")
    out.total_fee=Number(previous[0]?.total_fee||S.data.plans.find(p=>p.id===member?.plan_id)?.price||out.amount||0);
   const previousPaid=S.role==="staff"&&member?.paid_amount!==null&&member?.paid_amount!==undefined
    ?Math.max(0,Number(member.paid_amount)-Number(editing?.type==="payment"?S.data.payments.find(p=>p.id===editing.id)?.amount||0:0))
    :previous.reduce((sum,p)=>sum+Number(p.amount||0),0);
   out.due_amount=Math.max(0,Number(out.total_fee||0)-previousPaid-Number(out.amount||0));
   out.payment_status=Number(out.amount||0)<=0?"Pending":out.due_amount>0?"Partial":"Full";
  }else{
   if(out.total_fee===null||out.total_fee===undefined)out.total_fee=out.amount;
   out.due_amount=0;out.payment_status="Full";
  }
  if(!editing)out.receipt_no="7DF-R-"+Date.now().toString(36).toUpperCase();
  const _plan=S.data.plans.find(p=>p.id===member?.plan_id);
  if(out.tax_amount===null||out.tax_amount===undefined)out.tax_amount=_plan?Math.round(Number(out.amount||0)*Number(_plan.tax_rate||0))/100:0;
  if(out.incentive_amount===null||out.incentive_amount===undefined)out.incentive_amount=_plan?Math.round(Number(out.amount||0)*Number(_plan.incentive_percent||0))/100:0;
  if(!out.sold_by_staff_id)out.sold_by_staff_id=myStaff()?.id||null;
  if(!out.payment_source)out.payment_source="Counter";
 }
 return out;
}
const COLLECTION={member:"members",staff:"staff",plan:"plans",payment:"payments",class:"classes",lead:"leads",notice:"notices",task:"tasks",salary:"salaryPayments",expense:"expenses",inventory:"inventoryItems",event:"events",notification:"notifications",dietTemplate:"dietTemplates",workoutTemplate:"workoutTemplates",gymEvent:"gymEvents",offer:"offersGallery",feedback:"feedback",purchase:"inventoryPurchases",classCategory:"classCategories",workout:"workoutPlans",diet:"dietPlans",measurement:"bodyMeasurements",progressPhoto:"progressPhotos"};
async function photoFromForm(form){
 const f=form.elements.photo_file?.files?.[0];if(!f)return null;
 const url=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)});
 const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});
 const scale=Math.min(1,512/Math.max(img.width,img.height)),c=document.createElement("canvas");
 c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
 c.getContext("2d").drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.82);
}
async function saveForm(e,type){
 e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;btn.textContent="Saving…";
 const formRaw=Object.fromEntries(new FormData(e.target).entries());const loginUsername=String(formRaw.login_username||"").trim().toLowerCase(),loginPassword=String(formRaw.login_password||"");const values=cleanValues(type,e.target),cfg=ENT[type],col=COLLECTION[type];
 const initialPayment=type==="member"&&!editing&&(isOwner()||hasPerm("payments"))?{total_fee:Number(values.initial_total_fee||S.data.plans.find(p=>p.id===values.plan_id)?.price||0),amount:Number(values.initial_paid_amount||0),method:values.initial_payment_method||"Cash"}:null;
 delete values.initial_total_fee;delete values.initial_paid_amount;delete values.initial_payment_method;
 if(type==="offer"){const ph=await photoFromForm(e.target);if(ph)values.image_url=ph;}
 if(type==="member"||type==="staff"||type==="progressPhoto"){const ph=await photoFromForm(e.target);if(ph)values.photo_url=ph;if(type==="progressPhoto"&&!ph)throw new Error("Choose a progress photo to upload.");}
  if(["workout","diet"].includes(type)&&!isOwner()){values.trainer_id=myStaff()?.id||null;if(!values.trainer_id)throw new Error("Your staff profile is not linked to a trainer record.")}
  if(type==="class"){const cf=e.target.elements.photo_file?.files?.[0];if(cf)values.image_url=await uploadWebsiteImage(cf,"classes")}
 try{
   if(type==="purchase"&&!editing){
     const {data:pdata,error:perr}=await sb.rpc("record_inventory_purchase",{p_item_id:values.item_id,p_supplier:values.supplier,p_quantity:values.quantity,p_unit_cost:values.unit_cost,p_purchased_on:values.purchased_on,p_note:values.note});
     if(perr)throw perr;
     const it=S.data.inventoryItems.find(x=>x.id===values.item_id);if(it)it.stock_qty=Number(it.stock_qty||0)+Number(values.quantity||0);
     S.data.inventoryPurchases.push(pdata);closeModal();render();toast("Purchase recorded · stock updated ✓");return;
   }
   if((type==="dietTemplate"||type==="workoutTemplate"||type==="gymEvent")&&!editing)values.created_by=S.user?.id||null;
   if(type==="payment"&&!editing)values.recorded_by=S.user?.id||null;
 if(type==="expense"&&!editing)values.created_by=S.user?.id||null;
 if(!editing&&S.gym?.id)values.gym_id=S.gym.id;
 const q=editing?sb.from(cfg.table).update(values).eq("id",editing.id).select(type==="staff"?"id":"*").single()
                  :sb.from(cfg.table).insert(values).select(type==="staff"?"id":"*").single();
   const {data,error}=await q;if(error)throw error;
   if(type==="staff"){const {data:all,error:allError}=await sb.rpc("owner_list_staff");if(allError)throw allError;S.data.staff=all||[];S.data.directory=S.data.staff}
   else if(editing){const i=S.data[col].findIndex(x=>x.id===editing.id);S.data[col][i]=data}
   else S.data[col].push(data);
  const savedId=editing?.id||data?.id||S.data[col][S.data[col].length-1]?.id;
  if(type==="member"&&!editing)await insertRow("membership_events",{member_id:savedId,event_type:"Joined",plan_id:values.plan_id,plan_name:values.plan,start_date:values.start_date,expiry_date:values.expiry_date},"events").catch(()=>{});
  let initialPaymentError=null;
  if(type==="member"&&!editing&&initialPayment&&initialPayment.total_fee>0){
   const due=Math.max(0,initialPayment.total_fee-initialPayment.amount);
   const {data:initialRow,error:initialError}=await sb.from("payments").insert({...(S.gym?.id?{gym_id:S.gym.id}:{}),member_id:savedId,total_fee:initialPayment.total_fee,amount:initialPayment.amount,due_amount:due,method:initialPayment.method,payment_type:"Membership fee",payment_status:initialPayment.amount<=0?"Pending":due>0?"Partial":"Full",paid_on:today(),period_start:values.start_date||values.join_date,period_end:values.expiry_date,recorded_by:S.user?.id||null,receipt_no:"7DF-R-"+Date.now().toString(36).toUpperCase(),note:"Initial payment at member registration"}).select().single();
   if(initialError)initialPaymentError=initialError;else S.data.payments.push(initialRow);
  }
  closeModal();render();toast(initialPaymentError?"Member saved; initial payment needs attention":"Member saved ✓");
  if(initialPaymentError)alert("Member was saved, but the initial payment could not be recorded: "+initialPaymentError.message+". Open Fee Collection and record it separately.");
  if(!editing&&(type==="member"||type==="staff")&&(loginUsername||loginPassword)){
   if(!loginUsername||!loginPassword){alert((type==="member"?"Member":"Staff")+" record saved, but login was not created. Enter both username and password when adding the record.");}
   else{
    try{
     await invokeFn("account-admin",{action:"create_account",username:loginUsername,password:loginPassword,role:(type==="member"?"member":(formRaw.login_role||"staff")),record_id:savedId,full_name:values.name});
     await loadAll(false);render();toast(type==="member"?"Member and login created ✓":"Staff and login created ✓");
    }catch(loginErr){alert("Record saved, but login creation failed: "+loginErr.message+". Create it from Accounts.");}
   }
  }
  if(type==="member"&&!(loginUsername||loginPassword)){
   const savedMember=S.data.members.find(x=>x.id===savedId);
   const becameActive=!editing||(editing.status!=="Active"&&values.status==="Active");
   if(savedMember&&becameActive&&values.status==="Active"&&!savedMember.user_id){
    const login=await ensureDefaultLogin(savedMember);
    if(login?.username){render();toast("Member saved ✓ Login created: "+login.username+" (default password — view on member card)")}
    else if(login?.error)toast("Member saved ✓ Login not created: "+login.error);
   }
  }
  if(type==="payment"&&!editing){
   const payMember=S.data.members.find(x=>x.id===values.member_id);
   if(payMember&&!payMember.user_id&&values.payment_type==="Membership fee"
      &&values.period_end&&values.period_end>=today()&&Number(values.amount||0)>0){
    const login=await ensureDefaultLogin(payMember);
    if(login?.username)toast("Payment saved ✓ Login created: "+login.username+" (default password — view on member card)");
    else if(login?.error)toast("Payment saved ✓ Login not created: "+login.error);
   }
  }
  if(type==="payment")showReceipt(savedId);
 }catch(err){alert("Could not save: "+err.message);btn.disabled=false;btn.textContent="Save "+cfg.label}
}
async function deleteRecord(type,id,name){
 if(type==="member"){
   if(!confirm(`Delete membership of ${name}? It moves to Deleted Memberships and can be restored by the owner.`))return;
   const {data,error}=await sb.rpc("soft_delete_member",{p_member_id:id});
   if(error)return alert("Could not delete: "+error.message);
   const i=S.data.members.findIndex(x=>x.id===id);if(i>=0)S.data.members[i]={...S.data.members[i],...data};
   render();toast("Membership deleted · restorable from Deleted tab");return;
 }
 if(!confirm(`Delete ${name}? This cannot be undone.`))return;
 const col=COLLECTION[type];
 const {error}=await sb.from(ENT[type].table).delete().eq("id",id);if(error)return alert("Could not delete: "+error.message);
  S.data[col]=S.data[col].filter(x=>x.id!==id);
 render();toast("Deleted");
}
async function insertRow(table,row,col){
 const payload={...(S.gym?.id?{gym_id:S.gym.id}:{}),...row};
 const {data,error}=await sb.from(table).insert(payload).select().single();if(error)throw error;S.data[col].push(data);return data;
}
async function updateRow(table,id,patch,col){
 const {data,error}=await sb.from(table).update(patch).eq("id",id).select().single();if(error)throw error;
 const i=S.data[col].findIndex(x=>x.id===id);if(i>=0)S.data[col][i]=data;
}
function exportCSV(kind){
 const rows=kind==="members"?[["Member ID","Name","Phone","Email","Age","Gender","Address","Plan","Joining","Start","Expiry","Status","Emergency","Last visit","Pending"],...S.data.members.map(m=>[memberCode(m),m.name,m.phone,m.email||"",ageOf(m)??"",m.gender||"",m.address||"",planName(m),m.join_date||"",m.start_date||"",m.expiry_date||"",m.status,(m.emergency_name||"")+" "+(m.emergency_phone||""),lastVisit(m.id)||"",pendingOf(m)])]
  :kind==="attendance"?[["Date","Member ID","Member","Source","Checked in","Checked out"],...S.data.attendance.map(a=>[a.checkin_date,memberCode(S.data.members.find(m=>m.id===a.member_id)||{id:a.member_id}),memberName(a.member_id),a.source||"",a.checked_in_at||"",a.checked_out_at||""])]
  :kind==="analytics"?[["Month","Collections received","New members","Attendance","Cumulative members","Pending fees","Expired members"],
    ...[...Array(12)].map((_,i)=>{const dt=new Date();dt.setMonth(dt.getMonth()-(11-i));const k=dt.toISOString().slice(0,7);return[k,
     collection(S.data.payments.filter(p=>(p.paid_on||"").slice(0,7)===k)),
     S.data.members.filter(m=>(m.join_date||"").slice(0,7)===k).length,
     S.data.attendance.filter(a=>a.checkin_date.slice(0,7)===k).length,
     S.data.members.filter(m=>(m.join_date||"9999").slice(0,7)<=k).length,totalPending(),S.data.members.filter(isExpired).length]})]
  :kind==="staff"?[["Name","Role","Phone","Email","Trainer","Specialty","Joining","Salary","Assigned members","Status"],...S.data.staff.map(x=>[x.name,x.role,x.phone,x.email||"",x.is_trainer?"Yes":"No",x.specialty||"",x.joining_date||"",x.salary||"",assignedMembers(x.id).length,x.status])]
  :kind==="staffAttendance"?[["Date","Staff","Source","Checked in","Checked out"],...S.data.staffAttendance.map(a=>[a.attendance_date,staffName(a.staff_id),a.source||"",a.checked_in_at||"",a.checked_out_at||""])]
  :kind==="salary"?[["Receipt","Month","Staff","Amount","Method","Paid on","Status","Note"],...S.data.salaryPayments.map(x=>[x.receipt_no||"",x.salary_month,staffName(x.staff_id),x.amount,x.method,x.paid_on,x.status,x.note||""])]
  :kind==="notifications"?[["Date","Member","Type","Channel","Status","Title","Message"],...S.data.notifications.map(n=>[String(n.created_at||"").slice(0,10),memberName(n.member_id),n.notification_type,n.channel,n.status,n.title,n.message])]
  :[["Receipt","Date","Member","Type","Total fee","Amount","Due","Status","Method","Period start","Period end","Note"],...S.data.payments.map(p=>[p.receipt_no||"",p.paid_on,memberName(p.member_id),p.payment_type||"",p.total_fee??"",p.amount,p.due_amount||0,p.payment_status||"",p.method,p.period_start||"",p.period_end||"",p.note||""])];
 const csv=rows.map(r=>r.map(c=>`"${String(c??"").replace(/"/g,'""')}"`).join(",")).join("\n");
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download=kind+".csv";a.click();
}
document.addEventListener("click",async e=>{
 const freezeReview=e.target.closest("[data-freeze-review]");if(freezeReview){const approved=freezeReview.dataset.approved==="true";const note=prompt(approved?"Optional approval note":"Reason for rejecting this freeze request")||null;const {error}=await sb.rpc("review_member_freeze_request",{p_request_id:freezeReview.dataset.freezeReview,p_approved:approved,p_note:note});if(error)throw error;await loadAll(false);render();toast(approved?"Freeze request approved ✓":"Freeze request rejected");return}
 const posAdd=e.target.closest("[data-pos-add]");
 if(posAdd){
  const product=S.data.inventoryItems.find(x=>x.id===posAdd.dataset.posAdd);
  if(!product)return;
  const line=S.posCart.find(x=>x.item_id===product.id),next=(line?.quantity||0)+1;
  if(next>Number(product.stock_qty||0))return toast("Not enough stock for "+product.name);
  if(line)line.quantity=next;else S.posCart.push({item_id:product.id,name:product.name,unit_price:Number(product.selling_price||0),quantity:1});
  render();return;
 }
 const posQty=e.target.closest("[data-pos-qty]");
 if(posQty){
  const line=S.posCart.find(x=>x.item_id===posQty.dataset.itemId);if(!line)return;
  const next=line.quantity+Number(posQty.dataset.posQty),product=S.data.inventoryItems.find(x=>x.id===line.item_id);
  if(next>Number(product?.stock_qty||0))return toast("Not enough stock");
  if(next<=0)S.posCart=S.posCart.filter(x=>x.item_id!==line.item_id);else line.quantity=next;
  render();return;
 }
 const posRemove=e.target.closest("[data-pos-remove]");
 if(posRemove){S.posCart=S.posCart.filter(x=>x.item_id!==posRemove.dataset.posRemove);render();return}
 if(e.target.closest("[data-close-sale]")){closeModal();return}
 if(e.target.closest("[data-open-menu]")){document.body.classList.add("nav-open");return}
 if(e.target.closest("[data-close-menu]")){document.body.classList.remove("nav-open");return}
 const navParent=e.target.closest("[data-navparent]");
 if(navParent){const id=navParent.dataset.navparent;S.ui.navOpen=S.ui.navOpen||{};
  const wasOpen=S.ui.navOpen[id]!==undefined?S.ui.navOpen[id]:navParent.getAttribute("aria-expanded")==="true";
  S.ui.navOpen[id]=!wasOpen;
  if(S.page!==navParent.dataset.page){S.page=navParent.dataset.page;S.search="";window.scrollTo(0,0)}
  render();return}
 const navDeepEl=e.target.closest("[data-navdeep]");
 if(navDeepEl){navDeep(navDeepEl.dataset.navdeep);return}
 const nav=e.target.closest("[data-nav]");if(nav){document.body.classList.remove("nav-open");S.page=nav.dataset.nav;S.search="";render();window.scrollTo(0,0);return}
 const refreshGyms=e.target.closest("[data-refresh-gyms]");if(refreshGyms){refreshGyms.disabled=true;await fetchGyms();render();return}
 const refreshAccounts=e.target.closest("[data-refresh-accounts]");if(refreshAccounts){refreshAccounts.disabled=true;await fetchAccounts();render();return}
 const enterGym=e.target.closest("[data-enter-gym]");if(enterGym){
  enterGym.disabled=true;enterGym.textContent="Entering…";
  try{
   await invokeFn("gym-admin",{action:"switch_gym",gym_id:enterGym.dataset.enterGym});
   const {error}=await sb.auth.refreshSession();if(error)throw error;
   stashLoginContext({gym:{id:enterGym.dataset.enterGym,code:enterGym.dataset.gymCode||"",name:enterGym.dataset.gymName||""},username:S.username,role:S.role,must_change_password:false});
   location.reload();
  }catch(err){reportErr(err);enterGym.disabled=false;enterGym.textContent="Enter gym"}
  return;
 }
 const gymToggle=e.target.closest("[data-gym-toggle]");if(gymToggle){
  const makeActive=gymToggle.dataset.gymActive!=="1";
  if(!confirm((makeActive?"Activate":"Deactivate")+" "+(gymToggle.dataset.gymName||"this gym")+"?"))return;
  gymToggle.disabled=true;
  try{
   await invokeFn("gym-admin",{action:"update_gym",gym_id:gymToggle.dataset.gymToggle,name:gymToggle.dataset.gymName||"",gym_code:gymToggle.dataset.gymCode||"",status:makeActive?"active":"suspended"});
   await fetchGyms();render();toast(makeActive?"Gym activated ✓":"Gym deactivated");
  }catch(err){reportErr(err);gymToggle.disabled=false}
  return;
 }
 const createGymOwner=e.target.closest("[data-create-gym-owner]");if(createGymOwner){
  showModal("Create owner — "+(createGymOwner.dataset.gymName||"gym"),`<form id="createGymOwnerForm" class="form-grid">
   <input type="hidden" name="gym_id" value="${esc(createGymOwner.dataset.createGymOwner)}">
   <label class="field wide"><span>Owner full name</span><input name="full_name" required maxlength="100" placeholder="Owner name"></label>
   <label class="field"><span>Username</span><input name="username" required minlength="3" maxlength="64" autocomplete="off" placeholder="Choose username"></label>
   <label class="field"><span>Password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">Passwords are stored securely and are never displayed later.</p>
   <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" type="submit">Create owner</button></div></form>`);
  return;
 }
 if(e.target.closest("[data-first-logout]")){
  clearMemberCreds();clearLoginContext();
  try{await sb.auth.signOut()}catch(_){}
  location.reload();return;
 }
 if(e.target.closest("[data-open-details]")){S.detailsFormOpen=true;render();window.scrollTo(0,0);return}
 if(e.target.closest("[data-skip-details]")){
  try{localStorage.setItem(detailsSkipKey(),"1")}catch(_){}
  S.detailsFormOpen=false;S.page="overview";render();
  toast("Skipped — complete your details anytime from your dashboard");return}
 if(e.target.closest("[data-incomplete-members]")){
  S.ui.memberTab="live";S.ui.memberDetails="incomplete";S.ui.memberShown=50;
  S.page="members";S.search="";render();window.scrollTo(0,0);return}
 const parseCredKey=key=>key.startsWith("staff:")?{type:"staff",id:key.slice(6)}:{type:"member",id:key};
 const credReveal=e.target.closest("[data-cred-reveal]");if(credReveal){
  const {type,id}=parseCredKey(credReveal.dataset.credReveal);
  credReveal.disabled=true;credReveal.textContent="Revealing…";
  try{await revealCredentials(id,type);refreshCredViews(id,type)}
  catch(err){reportErr(err);refreshCredViews(id,type)}
  return;
 }
 const credHide=e.target.closest("[data-cred-hide]");if(credHide){
  const key=credHide.dataset.credHide,{type,id}=parseCredKey(key);
  if(S.revealedCreds[key])S.revealedCreds[key]={...S.revealedCreds[key],password:""};
  refreshCredViews(id,type);return;
 }
 const credCopy=e.target.closest("[data-cred-copy]");if(credCopy){
  const key=credCopy.dataset.credCopy,{type,id}=parseCredKey(key);
  try{
   let pw=S.revealedCreds[key]?.password;
   if(!pw){pw=(await revealCredentials(id,type)).password;refreshCredViews(id,type)}
   if(pw)await copyText(pw,"Password copied ✓");else toast("No password to copy — set/reset a password first.");
  }catch(err){reportErr(err)}
  return;
 }
 const credFromDetail=()=>/profile/i.test($("modalTitle").textContent)&&!$("modal").classList.contains("hidden");
 const credUsername=e.target.closest("[data-cred-username]");if(credUsername){
  const [type,id]=credUsername.dataset.credUsername.split(/:(.+)/).filter(Boolean);
  S._credReturn={type,id:id||"",fromDetail:credFromDetail()};
  showModal("Edit username",`<form id="setUsernameForm" class="form-grid">
   <input type="hidden" name="account_id" value="${esc(credUsername.dataset.accountId||"")}">
   <input type="hidden" name="rec_type" value="${esc(type||"")}">
   <input type="hidden" name="rec_id" value="${esc(id||"")}">
   <label class="field wide"><span>New username</span>
    <input name="username" required minlength="3" maxlength="64" autocomplete="off" value="${esc(credUsername.dataset.currentUsername||"")}">
    <small class="muted">Must be unique in this gym. They log in with the new username from next time; current session stays valid.</small></label>
   <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button>
   <button class="btn primary" type="submit">Save username</button></div></form>`);
  return;
 }
 const credSetPw=e.target.closest("[data-cred-setpw]");if(credSetPw){
  const [type,id]=credSetPw.dataset.credSetpw.split(/:(.+)/).filter(Boolean);
  S._credReturn={type,id:id||"",fromDetail:credFromDetail()};
  showModal("Set password",`<form id="setPasswordForm" class="form-grid">
   <input type="hidden" name="account_id" value="${esc(credSetPw.dataset.accountId||"")}">
   <input type="hidden" name="rec_type" value="${esc(type||"")}">
   <input type="hidden" name="rec_id" value="${esc(id||"")}">
   <label class="field wide"><span>New password (your choice)</span>
    <input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters">
    <small class="muted">You can view this password later from the card, unless they change it themselves. Their current sessions are signed out.</small></label>
   <label class="check wide"><input type="checkbox" name="must_change" checked>
    <span>Force them to set their own username + password on next login</span></label>
   <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button>
   <button class="btn primary" type="submit">Set password</button></div></form>`);
  return;
 }
 const credRegen=e.target.closest("[data-cred-regen]");if(credRegen){
  const [type,id]=credRegen.dataset.credRegen.split(/:(.+)/).filter(Boolean);
  const rec=type==="staff"?S.data.staff.find(x=>x.id===id):S.data.members.find(x=>x.id===id);
  S._credReturn={type,id:id||"",fromDetail:credFromDetail()};
  showModal((rec?.user_id?"Regenerate default login":"Create default login")+" — "+(rec?.name||""),
   `<form id="regenDefaultForm" class="form-grid">
   <input type="hidden" name="rec_type" value="${esc(type||"")}">
   <input type="hidden" name="rec_id" value="${esc(id||"")}">
   <p class="muted wide">Username becomes <code>fullname@last4phone</code> and password <code>fullname+first4phone</code> (from ${esc(rec?.name||"")} · ${esc(rec?.phone||"no phone")}).<br>
   ${rec?.user_id?"Their current username/password stop working and sessions are signed out. ":""}On first login they must set their own username + password. You can view the default password on the card until they change it.</p>
   <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button>
   <button class="btn primary" type="submit">${rec?.user_id?"Regenerate default":"Create default login"}</button></div></form>`);
  return;
 }
 const credForce=e.target.closest("[data-cred-force]");if(credForce){
  const [type,id]=credForce.dataset.credForce.split(/:(.+)/).filter(Boolean);
  const flag=credForce.dataset.force==="1";
  S._credReturn={type,id:id||"",fromDetail:credFromDetail()};
  credForce.disabled=true;
  try{
   await invokeFn("account-admin",{action:"set_must_change",account_id:credForce.dataset.accountId,must_change_password:flag});
   await afterCredChange(type,id);
   toast(flag?"Force change ON — popup on their next login ✓":"Force change OFF");
  }catch(err){reportErr(err);credForce.disabled=false}
  return;
 }
 const bulkBtn=e.target.closest("[data-bulk-logins]");if(bulkBtn){
  if(!confirm("Create default logins for all live/active members without one?\n\nUsername: fullname@last4phone · Password: fullname+first4phone\nEach member sets their own on first login. Expired members are skipped."))return;
  bulkBtn.disabled=true;
  const progress=$("bulkProgress");
  let created=0,collisions=0,failed=0,invalid=0,notActive=0,guard=0;
  try{
   for(;;){
    if(++guard>60)throw new Error("Too many chunks — tap again to continue (safe to resume).");
    let r=null,lastErr=null;
    for(let attempt=0;attempt<3&&!r;attempt++){
     try{r=await invokeFn("account-admin",{action:"bulk_member_logins",limit:40})}
     catch(err){lastErr=err;await new Promise(res=>setTimeout(res,1200))}
    }
    if(!r)throw lastErr||new Error("Bulk create failed — tap again to resume.");
    created+=r.created||0;collisions+=r.collisions||0;failed+=r.failed||0;
    invalid=r.skipped_invalid_phone||0;notActive=r.skipped_not_active||0;
    if(progress)progress.textContent=`Creating logins… ${created} created · ${r.remaining_eligible||0} remaining`;
    bulkBtn.textContent=`Creating… ${created} done`;
    if(!r.remaining_eligible)break;
    if(!r.created&&r.failed)throw new Error("Some logins failed ("+(r.failed_codes||[]).join(", ")+"). Tap again to retry.");
   }
   clearMemberCreds();
   await loadAll(false);render();
   toast(`Bulk logins done ✓ ${created} created · ${collisions} username collisions suffixed · ${invalid} invalid phone skipped · ${notActive} expired skipped`);
  }catch(err){
   reportErr(err);
   if(progress)progress.textContent=`Stopped after ${created} created. Tap the button again to resume — existing logins are skipped.`;
   bulkBtn.disabled=false;bulkBtn.textContent="Resume creating member logins";
  }
  return;
 }
 const credCopyUser=e.target.closest("[data-cred-copy-user]");if(credCopyUser){
  await copyText(credCopyUser.dataset.credCopyUser,"Username copied ✓");return;
 }
 const credReset=e.target.closest("[data-cred-reset]");if(credReset){
  closeModal();document.body.classList.remove("nav-open");
  S.page="accounts";S.search=credReset.dataset.credReset||"";render();window.scrollTo(0,0);
  toast("Tap Reset password for this account, then view it on the member card.");
  return;
 }
 const credCreate=e.target.closest("[data-cred-create]");if(credCreate){
  closeModal();document.body.classList.remove("nav-open");
  S.page="accounts";S.search="";render();window.scrollTo(0,0);
  toast("Create the member login here — it will show on the member card.");
  return;
 }
 const resetAccount=e.target.closest("[data-reset-account]");if(resetAccount){
  showModal("Reset password — "+(resetAccount.dataset.accountLabel||"account"),`<form id="resetAccountPasswordForm" class="form-grid">
   <input type="hidden" name="account_id" value="${esc(resetAccount.dataset.resetAccount)}">
   <label class="field wide"><span>New password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">Share the new password with the account holder directly. You can view it later from the member card, unless the member changes it.</p>
   <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" type="submit">Reset password</button></div></form>`);
  return;
 }
 const accountToggle=e.target.closest("[data-account-toggle]");if(accountToggle){
  const makeActive=accountToggle.dataset.accountActive!=="1";
  if(!confirm((makeActive?"Activate":"Deactivate")+" account "+(accountToggle.dataset.accountLabel||"")+"?"))return;
  accountToggle.disabled=true;
  try{
   await invokeFn("account-admin",{action:"set_active",account_id:accountToggle.dataset.accountToggle,is_active:makeActive});
   await fetchAccounts();render();toast(makeActive?"Account activated ✓":"Account deactivated");
  }catch(err){reportErr(err);accountToggle.disabled=false}
  return;
 }
 const add=e.target.closest("[data-add]");if(add){openForm(add.dataset.add,null,add.dataset.member?{member_id:add.dataset.member}:add.dataset.staff?(()=>{const st=S.data.staff.find(x=>x.id===add.dataset.staff),c=st?salaryCalc(st):{};return{staff_id:add.dataset.staff,amount:c.net??"",gross_amount:c.gross??"",deduction_amount:c.deduction??"",half_days:c.half??"",absent_days:c.absent??"",salary_month:today().slice(0,7),paid_on:today()}})():S.prefill);S.prefill={};return}
 const ed=e.target.closest("[data-edit]");if(ed){const col=COLLECTION[ed.dataset.edit];openForm(ed.dataset.edit,S.data[col].find(x=>x.id===ed.dataset.id));return}
 const del=e.target.closest("[data-delete]");if(del)return deleteRecord(del.dataset.delete,del.dataset.id,del.dataset.name);
 const sdt=e.target.closest("[data-staff-day]");if(sdt){try{const rec=S.data.staffAttendance.find(a=>a.staff_id===sdt.dataset.staffDay&&a.attendance_date===today());
   if(rec)await updateRow("staff_attendance",rec.id,{day_type:sdt.dataset.dayType},"staffAttendance");
   else await insertRow("staff_attendance",{staff_id:sdt.dataset.staffDay,attendance_date:today(),day_type:sdt.dataset.dayType,source:"Owner marked"},"staffAttendance");
   closeModal();render();toast(sdt.dataset.dayType+" marked ✓")}catch(err){alert(err.message)}return}
 const wt=e.target.closest("[data-website-trainer]");if(wt)return websiteTrainerForm(wt.dataset.websiteTrainer);
 const sd=e.target.closest("[data-staff-detail]");if(sd)return staffDetail(sd.dataset.staffDetail);
 const md=e.target.closest("[data-member-detail]");if(md)return memberDetail(md.dataset.memberDetail);
 const rn=e.target.closest("[data-renew]");if(rn)return renewForm(rn.dataset.renew);
 const fz=e.target.closest("[data-freeze]");if(fz)return freezeMember(fz.dataset.freeze,false);
 const uf=e.target.closest("[data-unfreeze]");if(uf)return freezeMember(uf.dataset.unfreeze,true);
 const rc=e.target.closest("[data-receipt]");if(rc)return showReceipt(rc.dataset.receipt);
 const pp=e.target.closest("[data-plan-preset]");if(pp){openForm("plan",null,{plan_type:pp.dataset.planPreset,duration:Number(pp.dataset.days),name:pp.dataset.planPreset+" Plan"});return}
 const mf=e.target.closest("[data-member-filter]");if(mf){S.search=mf.dataset.memberFilter;render();return}
 if(e.target.closest("[data-scan-qr]"))return startQrScan();
 if(e.target.closest("[data-stop-scan]"))return stopQrScan();
 const dq=e.target.closest("[data-download-qr]");if(dq){const m=S.data.members.find(x=>x.id===dq.dataset.downloadQr);
  downloadFile(memberCode(m)+"-qr.html",`<html><body style="font-family:Arial;text-align:center"><h2>${esc(S.data.settings.gym_name||"7DaysFitness")}</h2>${qrSVG(m,320)}<h3>${esc(m.name)}</h3><p>${esc(memberCode(m))}</p></body></html>`);return}
 const cc=e.target.closest("[data-copy-code]");if(cc){navigator.clipboard?.writeText(cc.dataset.copyCode);return toast("Member ID copied")}
 if(e.target.closest("[data-print-receipt]")){window.print();return}
 const dr=e.target.closest("[data-download-receipt]");if(dr){const pay=S.data.payments.find(x=>x.id===dr.dataset.downloadReceipt);
  downloadFile((pay.receipt_no||"receipt")+".html",`<html><head><meta charset=utf-8><style>body{font-family:Arial;max-width:420px;margin:30px auto}.receipt table{width:100%;border-collapse:collapse}.receipt td{padding:8px;border-bottom:1px solid #ddd}</style></head><body>${receiptHTML(pay)}</body></html>`);return}
 try{
  const ci=e.target.closest("[data-checkin]");if(ci){await attendanceToggle(ci.dataset.checkin,"Manual");render();return}
  const sci=e.target.closest("[data-staff-checkin]");if(sci){
   if(S.data.staffAttendance.find(a=>a.staff_id===sci.dataset.staffCheckin&&a.attendance_date===today()))return toast("Already checked in today");
   await insertRow("staff_attendance",{staff_id:sci.dataset.staffCheckin,attendance_date:today(),source:"Manual"},"staffAttendance");
   closeModal();render();return toast(staffName(sci.dataset.staffCheckin)+" checked in ✓")}
  const sco=e.target.closest("[data-staff-checkout]");if(sco){
   await updateRow("staff_attendance",sco.dataset.staffCheckout,{checked_out_at:new Date().toISOString()},"staffAttendance");
   closeModal();render();return toast("Staff checked out ✓")}
  const co=e.target.closest("[data-checkout]");if(co){await updateRow("attendance",co.dataset.checkout,{checked_out_at:new Date().toISOString()},"attendance");render();return toast("Checked out ✓")}
  if(e.target.closest("[data-self-checkin]")){const m=myMember();if(!m)return toast("No member record linked yet");
   if(S.data.attendance.find(a=>a.member_id===m.id&&a.checkin_date===today()))return toast("Already checked in today ✓");
   await attendanceToggle(m.id,"Self");render();return}
  const bk=e.target.closest("[data-book]");if(bk){
   const {error}=await sb.rpc("book_class",{p_class_id:bk.dataset.book,p_date:bk.dataset.date});if(error)throw error;await loadAll(false);
   render();return toast("Class booked ✓")}
  const cb=e.target.closest("[data-cancel-booking]");if(cb){await updateRow("class_bookings",cb.dataset.cancelBooking,{status:"Cancelled"},"bookings");render();return toast("Booking cancelled")}
  const td=e.target.closest("[data-task-done]");if(td){await updateRow("tasks",td.dataset.taskDone,{status:"Done"},"tasks");render();return toast("Task done ✓")}
  const cv=e.target.closest("[data-convert-lead]");if(cv){if(!hasPerm("members"))return toast("Member-management permission is required to convert an enquiry.");const l=S.data.leads.find(x=>x.id===cv.dataset.convertLead);
   S.prefill={name:l.name,phone:l.phone,email:l.email||"",goal:l.interest||"",join_date:today()};
   await updateRow("leads",l.id,{status:"Converted"},"leads");openForm("member",null,S.prefill);S.prefill={};return}
  if(e.target.closest("[data-queue-notifs]")){const sugg=notifSuggestions();
   for(const n of sugg)await insertRow("notifications",{...n,channel:"WhatsApp",status:"Queued",scheduled_for:today()},"notifications");
   render();return toast(sugg.length+" reminders queued in log ✓")}
  const ns=e.target.closest("[data-notif-send]");if(ns){const n=notifSuggestions()[Number(ns.dataset.notifSend)];
   if(n)await insertRow("notifications",{...n,channel:ns.dataset.channel,status:"Opened",scheduled_for:today()},"notifications").catch(()=>{});return}
  const no=e.target.closest("[data-notif-open]");if(no){await updateRow("notifications",no.dataset.notifOpen,{status:"Opened"},"notifications");return}
  const nsd=e.target.closest("[data-notif-sent]");if(nsd){await updateRow("notifications",nsd.dataset.notifSent,{status:"Sent",sent_at:new Date().toISOString()},"notifications");render();return toast("Marked sent ✓")}
  const ex=e.target.closest("[data-export]");if(ex)return exportCSV(ex.dataset.export);
 }catch(err){alert(err.message)}
});
$("modalClose").onclick=closeModal;
$("modal").addEventListener("click",e=>{if(e.target.id==="modal")closeModal()});
document.addEventListener("change",e=>{if(e.target.id==="attMonth"){attMonth=e.target.value;render()}if(e.target.id==="repMonth"){repMonth=e.target.value;render()}});
document.addEventListener("submit",async e=>{
 if(e.target.id==="posCheckoutForm"){
  e.preventDefault();
  if(!S.posCart.length)return toast("Add a product first");
  const values=Object.fromEntries(new FormData(e.target).entries()),btn=e.target.querySelector('[type=submit]');
  btn.disabled=true;btn.textContent="Processing sale…";
  try{
   const {data,error}=await sb.rpc("record_pos_sale",{p_items:S.posCart.map(x=>({item_id:x.item_id,quantity:x.quantity})),p_payment_method:values.payment_method||"Cash",p_member_id:values.member_id||null,p_discount:Number(values.discount||0)});
   if(error)throw error;
   S.posCart=[];await loadAll(false);render();
   showModal("Sale completed",`<div class="hero-card"><span class="pill">PAID</span><h2>${esc(data.invoice_no)}</h2><p>Subtotal ${money(data.subtotal)} · Discount ${money(data.discount)} · <b>Total ${money(data.total)}</b></p><p>Payment: ${esc(data.payment_method)}</p></div><div class="form-actions"><button class="btn primary" type="button" data-close-sale>Done</button></div>`);
   toast("Sale completed · "+money(data.total));
  }catch(err){alert("Sale not completed: "+err.message);btn.disabled=false;btn.textContent="Complete sale"}
  return;
 }
 if(e.target.id==="ggmsImportForm"){e.preventDefault();const status=$("ggmsImportStatus"),file=e.target.elements.csv_file.files?.[0];if(!file)return;status.textContent="Validating CSV and checking existing mobile numbers…";const btn=e.target.querySelector('[type="submit"]');btn.disabled=true;try{const result=await importGgmsFile(file);if(result.cancelled){status.textContent="Import cancelled.";return}status.textContent="Imported "+result.imported+" members · skipped "+result.duplicates+" duplicates · "+result.invalid+" invalid rows · "+result.payments+" payment records."+(result.paymentError?" Payment import error: "+result.paymentError.message:"");render();toast("Imported "+result.imported+" members · "+result.duplicates+" duplicates skipped"+(result.paymentError?" · payment import needs attention":" ✓"));if(result.paymentError)alert("Members were imported, but payment history import failed: "+result.paymentError.message)}catch(err){status.textContent="Import failed: "+err.message;alert(err.message)}finally{btn.disabled=false}return}
 if(e.target.id==="manualQrForm"){e.preventDefault();const code=new FormData(e.target).get("code");const m=findByCode(code);
  if(!m)return alert("No member found for code: "+code);
  try{await attendanceToggle(m.id,"QR");render()}catch(err){alert(err.message)}return}
 if(e.target.id==="websiteSettingsForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries());delete v.hero_image_file;
   v.show_management_menu=!!e.target.elements.show_management_menu.checked;
   try{const hf=e.target.elements.hero_image_file?.files?.[0];if(hf)v.hero_image_url=await uploadWebsiteImage(hf,"hero");
    S.data.settings=await saveSettings(v);
    try{localStorage.setItem("7df_show_management_menu",v.show_management_menu?"1":"0")}catch(_){}
    render();toast("Website saved ✓ — public pages updated")}catch(err){alert(err.message+" — run updated supabase/schema.sql first.")}}
  if(e.target.id==="websiteTrainerForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries());
   try{const pf=e.target.elements.photo_file?.files?.[0];if(pf)v.photo_url=await uploadWebsiteImage(pf,"trainers");
    const {error}=await sb.rpc("save_website_trainer",{p_id:e.target.dataset.id||null,p_name:v.name,p_role:v.role||"Trainer",p_specialty:v.specialty||null,p_bio:v.bio||null,p_photo_url:v.photo_url||null,p_is_public:!!e.target.elements.is_public.checked,p_status:e.target.elements.is_active.checked?"Active":"Inactive",p_website_sort:v.website_sort?Number(v.website_sort):null});
    if(error)throw error;await loadAll(false);closeModal();render();toast("Trainer saved ✓ — website updated")}catch(err){alert(err.message+" — run updated supabase/schema.sql first.")}}
 if(e.target.id==="createGymForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Creating gym…";
  try{
   await invokeFn("gym-admin",{action:"create_gym",name:String(v.name||"").trim(),gym_code:String(v.gym_code||"").trim().toLowerCase(),
    owner:{username:String(v.owner_username||"").trim().toLowerCase(),password:String(v.owner_password||""),full_name:String(v.owner_full_name||"").trim()}});
   form.reset();await fetchGyms();render();toast("Gym and first owner created ✓");
  }catch(err){reportErr(err)}finally{btn.disabled=false;btn.textContent="Create gym + owner"}
  return;
 }
 if(e.target.id==="createGymOwnerForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Creating owner…";
  try{
   await invokeFn("gym-admin",{action:"create_owner",gym_id:v.gym_id,username:String(v.username||"").trim().toLowerCase(),password:String(v.password||""),full_name:String(v.full_name||"").trim()});
   closeModal();toast("Owner login created ✓ — username: "+String(v.username||"").trim().toLowerCase());
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Create owner"}
  return;
 }
 if(e.target.id==="createRecordLoginForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  const [recordRole,recordId]=String(v.record||"").split(/:(.+)/).filter(Boolean);
  const role=String(v.role||recordRole||"member");
  if(!recordId)return alert("Select a member or staff record first.");
  if(recordRole==="member"&&role!=="member")return alert("A member record can only get a Member login. Choose Member as the account role.");
  if(recordRole==="staff"&&role==="member")return alert("A staff record needs a Staff or Owner login. Choose Staff or Owner as the account role.");
  const record=recordRole==="member"?S.data.members.find(m=>String(m.id)===String(recordId)):S.data.staff.find(s=>String(s.id)===String(recordId));
  btn.disabled=true;btn.textContent="Creating login…";
  try{
   await invokeFn("account-admin",{action:"create_account",username:String(v.username||"").trim().toLowerCase(),password:String(v.password||""),full_name:record?.name||"",role,record_id:recordId});
   form.reset();clearMemberCreds();await loadAll(false);render();toast("Login created ✓ — Gym ID: "+(S.gym?.code||"")+" · username: "+String(v.username||"").trim().toLowerCase());
  }catch(err){reportErr(err)}finally{btn.disabled=false;btn.textContent="Create login"}
  return;
 }
 if(e.target.id==="createOwnerAccountForm"||e.target.id==="ownerAccountForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Creating owner login…";
  try{
   const username=String(v.username||"").trim().toLowerCase();
   await invokeFn("account-admin",{action:"create_account",username,password:String(v.password||""),full_name:String(v.full_name||"").trim()||((S.gym?.name||"Gym")+" Owner"),role:"owner",record_id:null});
   form.reset();await fetchAccounts();render();toast("Owner login created ✓ — username: "+username);
   alert("Owner login created successfully.\nGym ID: "+(S.gym?.code||"")+"\nUsername: "+username+"\nPassword: the one you entered");
  }catch(err){reportErr(err)}finally{btn.disabled=false;btn.textContent="Create owner login"}
  return;
 }
 if(e.target.id==="setUsernameForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Saving…";
  try{
   const username=String(v.username||"").trim().toLowerCase();
   await invokeFn("account-admin",{action:"set_username",account_id:v.account_id,username});
   closeModal();await afterCredChange(v.rec_type,v.rec_id);
   toast("Username saved ✓ New username: "+username);
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Save username"}
  return;
 }
 if(e.target.id==="setPasswordForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Setting…";
  try{
   await invokeFn("account-admin",{action:"reset_password",account_id:v.account_id,
    password:String(v.password||""),must_change_password:!!form.elements.must_change.checked});
   closeModal();await afterCredChange(v.rec_type,v.rec_id,true);
   toast("Password set ✓ View it on the card anytime");
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Set password"}
  return;
 }
 if(e.target.id==="regenDefaultForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Working…";
  try{
   const r=await invokeFn("account-admin",{action:"regenerate_default",
    [v.rec_type==="staff"?"staff_id":"member_id"]:v.rec_id});
   closeModal();
   // Refresh member/staff user_id linkage too.
   await loadAll(false);
   await afterCredChange(v.rec_type,v.rec_id,true);
   toast((r?.created?"Default login created ✓ Username: ":"Default login regenerated ✓ Username: ")+(r?.username||""));
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Try again"}
  return;
 }
 if(e.target.id==="resetAccountPasswordForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Resetting…";
  try{
   await invokeFn("account-admin",{action:"reset_password",account_id:v.account_id,password:String(v.password||"")});
   clearMemberCreds();
   closeModal();toast("Password reset ✓ — share the new password with the account holder");
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Reset password"}
  return;
 }
 if(e.target.id==="firstLoginForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=$("firstLoginBtn"),errBox=$("firstLoginError");
  const username=String(v.username||"").trim().toLowerCase(),password=String(v.password||""),confirm=String(v.confirm||"");
  const fail=msg=>{errBox.textContent=msg;errBox.classList.remove("hidden");btn.disabled=false;btn.textContent="Save & enter my dashboard"};
  errBox.classList.add("hidden");
  if(password!==confirm)return fail("Passwords do not match. Type the same password twice.");
  btn.disabled=true;btn.textContent="Saving your login…";
  try{
   const done=await invokeFn("account-admin",{action:"complete_first_login",username,password});
   if(done?.access_token&&done?.refresh_token){
    const {error:sessionError}=await sb.auth.setSession({access_token:done.access_token,refresh_token:done.refresh_token});
    if(sessionError)throw await sessionExpired();
   }else if(done?.session_expired){throw await sessionExpired()}
   S.username=done?.username||username;
   S.mustChangePassword=false;
   stashLoginContext({gym:S.gym,username:S.username,role:S.role,must_change_password:false});
   S.page="overview";
   await loadAll(false);
   const me=myMember();
   if(S.role==="member"&&me&&!memberDetailsStatus(me).complete)S.detailsFormOpen=true;
   render();
   toast("Your login is set ✓ Welcome to your dashboard");
  }catch(err){if(!err?.sessionExpired)fail(err.message||"Could not save. Please try again.")}
  return;
 }
 if(e.target.id==="changeUsernameForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Changing username…";
  try{
   const username=String(v.username||"").trim().toLowerCase();
   const done=await invokeFn("account-admin",{action:"change_own_username",username,current_password:String(v.current_password||"")});
   if(done?.access_token&&done?.refresh_token){
    const {error:sessionError}=await sb.auth.setSession({access_token:done.access_token,refresh_token:done.refresh_token});
    if(sessionError)throw await sessionExpired();
   }else if(done?.session_expired){throw await sessionExpired()}
   S.username=done?.username||username;
   const ctx=readLoginContext();if(ctx)stashLoginContext({...ctx,username:S.username});
   await sb.auth.refreshSession().catch(()=>null);
   form.reset();render();toast("Username changed ✓ Use "+S.username+" from your next login");
  }catch(err){reportErr(err)}finally{btn.disabled=false;btn.textContent="Change my username"}
  return;
 }
 if(e.target.id==="changeOwnPasswordForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Changing password…";
  try{
   const changed=await invokeFn("account-admin",{action:"change_own_password",current_password:String(v.current_password||""),password:String(v.password||"")});
   if(changed?.access_token&&changed?.refresh_token){
    const {error:sessionError}=await sb.auth.setSession({access_token:changed.access_token,refresh_token:changed.refresh_token});
    if(sessionError)throw await sessionExpired();
   }else if(changed?.session_expired){throw await sessionExpired()}
   S.mustChangePassword=false;
   const ctx=readLoginContext();if(ctx)stashLoginContext({...ctx,must_change_password:false});
   form.reset();render();toast("Password changed ✓");
  }catch(err){reportErr(err)}finally{btn.disabled=false;btn.textContent=S.mustChangePassword?"Change password & continue":"Change my password"}
  return;
 }
 if(e.target.id==="settingsForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries());
  try{
   S.data.settings=await saveSettings(v);
   render();toast("Settings saved ✓ — website updated")}catch(err){alert(err.message)}}
 if(e.target.id==="managementMenuForm"){e.preventDefault();const show=new FormData(e.target).get("show_management_menu")==="on";
  try{
   S.data.settings=await saveSettings({show_management_menu:show});
   try{localStorage.setItem("7df_show_management_menu",show?"1":"0")}catch(_){}
   render();toast(show?"Website Menu button visible ✓":"Website Menu button hidden ✓")}catch(err){alert(err.message+" — run updated supabase/schema.sql first.")}}
 if(e.target.id==="detailsForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=$("detailsBtn"),errBox=$("detailsError");
  const m=myMember(),p=S.profile||{};
  btn.disabled=true;btn.textContent="Saving your details…";errBox.classList.add("hidden");
  try{
   const photo=await photoFromForm(form);
   const {data,error}=await sb.rpc("update_my_profile",{
    p_name:m?.name||p.full_name||S.username,p_phone:m?.phone||p.phone||"",
    p_contact_email:v.contact_email||null,p_photo_url:photo||null,
    p_date_of_birth:v.date_of_birth||null,p_gender:v.gender||null,
    p_address:v.address||null,p_emergency_name:v.emergency_name||null,
    p_emergency_phone:v.emergency_phone||null});
   if(error)throw error;
   S.profile={...S.profile,...data};
   S.detailsFormOpen=false;S.page="overview";
   await loadAll(false);render();
   const st=memberDetailsStatus(myMember());
   toast(st.complete?"Details complete ✓ Thank you!":"Details saved ✓ Profile "+st.pct+"% complete");
  }catch(err){errBox.textContent=err.message||"Could not save. Please try again.";errBox.classList.remove("hidden");btn.disabled=false;btn.textContent="Save my details"}
  return;
 }
 if(e.target.id==="profileSetupForm"){e.preventDefault();
  const v=Object.fromEntries(new FormData(e.target).entries()),btn=e.target.querySelector('[type=submit]');
  btn.disabled=true;btn.textContent="Saving profile…";
  try{
   const photo=await photoFromForm(e.target);
   const payload={full_name:String(v.full_name||"").trim(),phone:String(v.phone||"").trim(),date_of_birth:v.date_of_birth||null,gender:v.gender||null,address:String(v.address||"").trim()||null,profile_completed:true,profile_updated_at:new Date().toISOString()};
   if(photo)payload.photo_url=photo;
   const {data,error}=await sb.from("profiles").update(payload).eq("id",S.user.id).select().single();
   if(error)throw error;
   S.profile=data;S.mustCompleteProfile=false;S.page="overview";
   await loadAll(false);render();toast("Profile saved ✓ — the gym owner can now review your details.");
  }catch(err){alert("Could not save your profile: "+err.message);btn.disabled=false;btn.textContent="Save my profile"}
  return;
 }
 if(e.target.id==="freezeRequestForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries());if(v.requested_end<v.requested_start)return alert("End date must be on or after start date.");try{const {error}=await sb.rpc("request_member_freeze",{p_start:v.requested_start,p_end:v.requested_end,p_reason:v.reason||null});if(error)throw error;await loadAll(false);render();toast("Freeze request sent ✓")}catch(err){alert(err.message)}return}
 if(e.target.id==="memberContactForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries()),btn=e.target.querySelector('[type="submit"]');btn.disabled=true;btn.textContent="Saving…";try{const photo=await photoFromForm(e.target);const {error}=await sb.rpc("update_my_member_contact_and_measurement",{p_emergency_name:v.emergency_name||null,p_emergency_phone:v.emergency_phone||null,p_photo_url:photo,p_height_cm:v.height_cm?Number(v.height_cm):null,p_weight_kg:v.weight_kg?Number(v.weight_kg):null});if(error)throw error;await loadAll(false);render();toast("Emergency contact and photo saved ✓")}catch(err){alert(err.message)}finally{btn.disabled=false;btn.textContent="Save contact & photo"}return}
 if(e.target.id==="staffProfileForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries()),btn=e.target.querySelector('[type="submit"]');btn.disabled=true;btn.textContent="Saving…";try{const photo=await photoFromForm(e.target);const {error}=await sb.rpc("update_my_staff_profile",{p_photo_url:photo,p_emergency_name:v.emergency_name||null,p_emergency_phone:v.emergency_phone||null,p_address:v.address||null});if(error)throw error;await loadAll(false);render();toast("Staff profile saved ✓")}catch(err){alert(err.message)}finally{btn.disabled=false;btn.textContent="Save my profile"}return}
 if(e.target.id==="profileForm"){e.preventDefault();const v=Object.fromEntries(new FormData(e.target).entries());
  const ph=await photoFromForm(e.target);if(ph)v.photo_url=ph;
  try{
   const {error}=await sb.rpc("update_my_member_profile_v2",{p_name:v.name,p_phone:v.phone,p_goal:v.goal,p_emergency_name:v.emergency_name,p_emergency_phone:v.emergency_phone,p_photo_url:v.photo_url||null,p_date_of_birth:v.date_of_birth||null,p_age:v.age?Number(v.age):null,p_gender:v.gender||null,p_address:v.address||null});if(error)throw error;await loadAll(false);
   render();toast("Profile saved ✓")}catch(err){alert(err.message)}}
});

async function saveSettings(values){
 if(!S.gym?.id)throw new Error("No gym is selected. Enter a gym first, then save settings.");
 const {data:updated,error:updateError}=await sb.from("settings").update(values).eq("gym_id",S.gym.id).select().maybeSingle();
 if(updateError)throw updateError;
 if(updated)return updated;
 const {data:inserted,error:insertError}=await sb.from("settings").insert({gym_id:S.gym.id,...values}).select().single();
 if(insertError)throw insertError;
 return inserted;
}
/* ---------- Loading / auth ---------- */
async function loadAll(show=true){
 if(S.role==="gate"){if(show)render();return}
 if(isSuper()&&!S.gym?.id){await fetchGyms();if(show)render();return}
 // PostgREST caps a single response at 1000 rows, so page through
 // every table in 1000-row ranges until a short page comes back.
 // Without this, dashboard/member counts silently stop at 1000.
 const fetchAllRows=async(makeQuery)=>{
  const PAGE=1000;let rows=[],from=0;
  for(;;){
   const {data,error}=await makeQuery().range(from,from+PAGE-1);
   if(error)return{data:null,error};
   rows=rows.concat(data||[]);
   if(!data||data.length<PAGE)break;
   from+=PAGE;
  }
  return{data:rows,error:null};
 };
 const q=(t,order="created_at")=>fetchAllRows(()=>sb.from(t).select("*").order(order,{ascending:true}));
 const qRpc=(fn)=>fetchAllRows(()=>sb.rpc(fn));
 const jobs={settings:S.gym?.id?sb.from("settings").select("*").eq("gym_id",S.gym.id).maybeSingle():Promise.resolve({data:null,error:null})};
 if(isOwner()){
  Object.assign(jobs,{
   plans:q("plans"),classes:q("classes"),notices:q("notices"),
   workoutPlans:q("workout_plans"),dietPlans:q("diet_plans"),
   bodyMeasurements:q("body_measurements","measured_on"),progressPhotos:q("progress_photos","taken_on"),
   directory:qRpc("member_assigned_trainer"),members:q("members"),payments:q("payments","paid_on"),attendance:q("attendance","checkin_date"),
   bookings:q("class_bookings","booking_date"),leads:q("leads"),tasks:q("tasks"),
   events:q("membership_events"),notifications:q("notifications"),freezeRequests:q("member_freeze_requests"),
   staffAttendance:q("staff_attendance","attendance_date"),salaryPayments:q("salary_payments","paid_on"),
   expenses:q("expenses","expense_date"),inventoryItems:q("inventory_items"),
   posSales:q("pos_sales"),posSaleItems:q("pos_sale_items","id"),
   staff:sb.rpc("owner_list_staff"),
   dietTemplates:q("diet_templates"),workoutTemplates:q("workout_templates"),
   gymEvents:q("gym_events","event_date"),offersGallery:q("offers_gallery"),
   feedback:q("feedback"),inventoryPurchases:q("inventory_purchases","purchased_on"),
   communicationLog:q("communication_log"),classCategories:q("class_categories"),
   waTemplates:q("wa_templates"),waRules:q("wa_rules"),waMessages:sb.from("wa_messages").select("*").order("created_at",{ascending:false}).limit(300)
  });
 }else if(S.role==="staff"){
  jobs.staff=sb.rpc("my_staff_profile");
  if(hasPerm("members"))jobs.members=q("members");
  if(hasPerm("members"))jobs.freezeRequests=q("member_freeze_requests");
  if(hasPerm("payments")||hasPerm("attendance")||hasPerm("notifications")||hasPerm("reports")||hasPerm("plans"))
   jobs.memberSummary=qRpc("staff_visible_members");
  if(hasPerm("payments")||hasPerm("reports"))jobs.payments=q("payments","paid_on");
  if(hasPerm("attendance"))jobs.attendance=q("attendance","checkin_date");
  if(hasPerm("classes")){jobs.classes=q("classes");jobs.bookings=q("class_bookings","booking_date")}
  if(hasPerm("leads"))jobs.leads=q("leads");
  if(hasPerm("tasks"))jobs.tasks=q("tasks");
  if(hasPerm("members")||hasPerm("payments")||hasPerm("reports"))jobs.events=q("membership_events");
  if(hasPerm("notifications")){jobs.notifications=q("notifications");jobs.waTemplates=q("wa_templates");jobs.waRules=q("wa_rules");jobs.waMessages=sb.from("wa_messages").select("*").order("created_at",{ascending:false}).limit(300)}
  if(hasPerm("members")||hasPerm("plans"))jobs.plans=q("plans");
  if(hasPerm("plans")){
   jobs.workoutPlans=q("workout_plans");jobs.dietPlans=q("diet_plans");
   jobs.bodyMeasurements=q("body_measurements","measured_on");jobs.progressPhotos=q("progress_photos","taken_on");
  }
  if(hasPerm("plans")){jobs.dietTemplates=q("diet_templates");jobs.workoutTemplates=q("workout_templates")}
  if(hasPerm("classes")||hasPerm("notices")||hasPerm("website")){jobs.gymEvents=q("gym_events","event_date");jobs.classCategories=q("class_categories")}
  if(hasPerm("notices")||hasPerm("website"))jobs.offersGallery=q("offers_gallery");
  if(hasPerm("leads"))jobs.feedback=q("feedback");
  if(hasPerm("members")||hasPerm("leads")||hasPerm("notifications"))jobs.communicationLog=q("communication_log");
  if(hasPerm("can_use_pos"))jobs.inventoryPurchases=q("inventory_purchases","purchased_on");
  if(hasPerm("can_view_financials")&&!jobs.posSales)Object.assign(jobs,{posSales:q("pos_sales"),posSaleItems:q("pos_sale_items","id"),inventoryItems:q("inventory_items")});
  if(hasPerm("classes")&&!jobs.directory)jobs.directory=sb.rpc("staff_directory_for_app");
  if(hasPerm("plans")&&!jobs.directory)jobs.directory=sb.rpc("staff_directory_for_app");
  jobs.staffAttendance=q("staff_attendance","attendance_date");
  if(hasPerm("can_view_salary"))jobs.salaryPayments=q("salary_payments","paid_on");
  if(hasPerm("can_view_financials"))jobs.expenses=q("expenses","expense_date");
  if(hasPerm("can_use_pos"))Object.assign(jobs,{inventoryItems:q("inventory_items"),posSales:q("pos_sales"),posSaleItems:q("pos_sale_items","id")});
  if(hasPerm("classes"))jobs.directory=sb.rpc("staff_directory_for_app");
  if(hasPerm("website"))jobs.plans=q("plans");
  if(hasPerm("notices"))jobs.notices=q("notices");
 }else if(S.role==="member"){
  Object.assign(jobs,{
   plans:q("plans"),classes:q("classes"),notices:q("notices"),
   workoutPlans:q("workout_plans"),dietPlans:q("diet_plans"),
   bodyMeasurements:q("body_measurements","measured_on"),progressPhotos:q("progress_photos","taken_on"),
   members:q("members"),payments:q("payments","paid_on"),
   attendance:q("attendance","checkin_date"),bookings:q("class_bookings","booking_date"),
   events:q("membership_events"),notifications:q("notifications"),
   dietTemplates:q("diet_templates"),workoutTemplates:q("workout_templates"),
   gymEvents:q("gym_events","event_date"),offersGallery:q("offers_gallery"),
   classCategories:q("class_categories"),communicationLog:q("communication_log"),waMessages:q("wa_messages")
  });
 }
 const entries=Object.entries(jobs),results=await Promise.all(entries.map(([,p])=>p));
 const errors=[];
 entries.forEach(([k],i)=>{const r=results[i];if(r.error){errors.push(k+": "+r.error.message);return}
  if(k==="memberSummary"){
   const summaries=r.data||[];
   if(S.data.members.length){
    const byId=new Map(summaries.map(m=>[m.id,m]));
    S.data.members=S.data.members.map(m=>({...m,total_fee:byId.get(m.id)?.total_fee??null,paid_amount:byId.get(m.id)?.paid_amount??null,due_amount:byId.get(m.id)?.due_amount??null}));
   }else S.data.members=summaries;
   return
  }
  S.data[k]=k==="settings"?(r.data||{gym_name:S.gym?.name||"7DaysFitness",show_management_menu:true}):k==="staff"&&S.role==="staff"?(r.data?[r.data]:[]):(r.data||[])});
 if(S.role==="staff"&&hasPerm("can_view_salary")&&S.data.staff[0]){
  const {data:ownSalary,error:salaryError}=await sb.rpc("my_staff_salary");
  if(!salaryError)S.data.staff[0].salary=ownSalary;
  else errors.push("salary permission: "+salaryError.message);
 }
 if(isOwner()){S.data.directory=S.data.staff;await fetchAccounts();await waFetchStatus();if(isSuper())await fetchGyms()}
 if(S.role==="staff"&&hasPerm("website")){const wt=await sb.rpc("list_website_trainers");if(!wt.error)S.data.websiteTrainers=wt.data||[]}
 if(errors.length){$("setupBanner").innerHTML="<b>Database setup incomplete.</b> Run <code>supabase/schema.sql</code> in Supabase SQL Editor, then sign in again.<br>"+esc(errors.join(" · "));
  $("setupBanner").classList.remove("hidden")}else $("setupBanner").classList.add("hidden");
 if(S.data.settings?.gym_name&&S.gym)S.gym={...S.gym,name:S.data.settings.gym_name};
 if((S.role==="member"&&myMember())||(S.role==="staff"&&myStaff()))S.mustCompleteProfile=false;
 if(show)render();
}
async function enterApp(){
 $("loginScreen").classList.add("hidden");$("appShell").classList.remove("hidden");render();
}
function showLogin(message=""){
 $("appShell").classList.add("hidden");$("loginScreen").classList.remove("hidden");
 if(message){$("loginError").textContent=message;$("loginError").classList.remove("hidden")}
}
function applyPhoneLayout(){try{const coarse=window.matchMedia&&matchMedia("(pointer:coarse)").matches;const sw=Math.min(screen.width||9999,screen.availWidth||9999);const phone=window.innerWidth<=1024||(coarse&&sw<=1024);document.body.classList.toggle("phone-layout",!!phone)}catch(e){}}
applyPhoneLayout();window.addEventListener("resize",applyPhoneLayout);window.addEventListener("keydown",e=>{if(e.key==="Escape")document.body.classList.remove("nav-open")});window.addEventListener("orientationchange",applyPhoneLayout);
async function init(){
 if(!sb){showLogin("Could not load the sign-in library. Check internet and refresh.");return}
 sb.auth.onAuthStateChange(event=>{
  if(event==="SIGNED_OUT"){clearLoginContext();S.user=null;S.profile=null;S.gym=null;S.username=null;showLogin()}
 });
 let {data:{session},error}=await sb.auth.getSession();
 if(error){showLogin(error.message);return}
 if(!session){showLogin();return}
 // A persisted pre-takeover session lacks the gym_id/role app_metadata
 // that gym-login stamps into the JWT. RLS current_gym_id() then filters
 // every tenant table to 0 rows while the UI looks logged in. Refresh
 // once (picks up metadata stamped server-side since issue); if the
 // claims are still missing, sign out cleanly instead of showing an
 // empty dashboard. A super admin without a gym may still open the
 // global dashboard, where no tenant data is loaded.
 const sessionClaims=ses=>{const m=ses?.user?.app_metadata||{};return{gymId:/^[0-9a-fA-F-]{36}$/.test(m.gym_id||"")?m.gym_id:null,role:m.super_admin===true?"super_admin":(m.role||null)}};
 let claims=sessionClaims(session);
 if(!claims.role||(!claims.gymId&&claims.role!=="super_admin")){
  const refreshed=await sb.auth.refreshSession().catch(()=>null);
  if(refreshed?.data?.session){session=refreshed.data.session;claims=sessionClaims(session)}
 }
 if(!claims.role||(!claims.gymId&&claims.role!=="super_admin")){
  clearLoginContext();
  await sb.auth.signOut().catch(()=>{});
  S.user=null;S.profile=null;S.gym=null;S.username=null;
  showLogin("Please log in again to load your gym data.");
  return;
 }
 S.user=session.user;
 const meta=session.user.app_metadata||{};
 const ctx=readLoginContext()||{};
 const {data:profile,error:profileError}=await sb.from("profiles").select("*").eq("id",S.user.id).maybeSingle();
 const metaRole=meta.super_admin===true?"super_admin":(meta.role||null);
 if((profileError||!profile)&&!metaRole){
  showLogin(profileError?.message||"Your account profile was not created. Please contact the gym owner.");return;
 }
 S.profile=profile||null;
 S.role=metaRole||ctx.role||profile?.role||"member";
 const metaGymId=meta.gym_id||null;
 const ctxGym=ctx.gym&&(!metaGymId||String(ctx.gym.id)===String(metaGymId))?ctx.gym:null;
 S.gym=(metaGymId||meta.gym_code||ctxGym)?{
  id:metaGymId||ctxGym?.id||profile?.gym_id||null,
  code:meta.gym_code||ctxGym?.code||ctxGym?.gym_code||"",
  name:ctxGym?.name||ctxGym?.gym_name||profile?.gym_name||""
 }:null;
 S.username=meta.username||ctx.username||profile?.username||null;
 S.mustChangePassword=meta.must_change_password===true||profile?.must_change_password===true||(meta.must_change_password===undefined&&profile?.must_change_password===undefined&&ctx.must_change_password===true);
 S.page=isSuper()&&!S.gym?.id?"global":"overview";
 S.mustCompleteProfile=!!profile&&!profile.profile_completed&&!isOwner();
 // Re-check login state server-side on every open: a forced first-login
 // change (bulk/default/reset) must show the popup even after the PWA
 // was closed (sessionStorage is gone) or the owner toggled it later.
 try{
  const state=await invokeFn("account-admin",{action:"my_login_state"});
  if(state?.username)S.username=state.username;
  if(state?.role)S.role=state.role;
  S.mustChangePassword=state?.must_change_password===true;
  stashLoginContext({gym:S.gym,username:S.username,role:S.role,must_change_password:S.mustChangePassword});
 }catch(_){/* keep metadata/context values */}
 await enterApp();
 if(!S.mustChangePassword)await loadAll();
}
$("passwordLoginForm").addEventListener("submit",async e=>{
 e.preventDefault();
 const form=e.currentTarget,fd=new FormData(form),gymId=String(fd.get("gym_id")||"").trim().toLowerCase(),username=String(fd.get("username")||"").trim().toLowerCase(),password=String(fd.get("password")||"");
 const btn=$("passwordLoginBtn");btn.disabled=true;btn.textContent="Signing in…";$("loginError").classList.add("hidden");
 try{
  if(!gymId||!username||!password)throw new Error("Enter your gym ID, username and password.");
  const data=await invokeFn("gym-login",{gym_id:gymId,username,password});
  if(!data?.access_token||!data?.refresh_token)throw new Error(data?.error||"Sign-in could not be completed.");
  S.gym=data.gym?{id:gymIdOf(data.gym),code:gymCodeOf(data.gym)||gymId,name:gymNameOf(data.gym)}:{id:null,code:gymId,name:""};
  S.username=data.username||username;
  S.role=data.role||"member";
  S.mustChangePassword=data.must_change_password===true;
  stashLoginContext({gym:S.gym,username:S.username,role:S.role,must_change_password:S.mustChangePassword});
  const {error:sessionError}=await sb.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
  if(sessionError)throw sessionError;
  location.reload();
 }catch(err){$("loginError").textContent=err.message||"Sign-in failed. Check your details and try again.";$("loginError").classList.remove("hidden");btn.disabled=false;btn.textContent="Sign in"}
});
$("signOutBtn").onclick=async()=>{clearMemberCreds();clearLoginContext();await sb.auth.signOut();location.reload()};


/* ================= GGMS-equivalent module (2026-12-30) =================
   Functional equivalents of the GGMS tree in our own UI/branding.
   Everything below computes from real loaded rows; empty states are
   honest. SMS/WhatsApp auto-send, biometric and payment gateway need
   external providers: queue/templates/records are built, sends are
   never faked. */
const ggmsTabs=(key,items)=>`<div class="ggms-tabs">${items.map(([v,l])=>`<button class="btn small ${S.ui[key]===v?"primary":""}" data-ggms-tab="${key}:${v}">${l}</button>`).join("")}</div>`;
const liveMembers=()=>S.data.members.filter(m=>!m.deleted_at&&!m.is_blocked);
const inRange=(d)=>{if(!d)return false;if(S.ui.repFrom&&d<S.ui.repFrom)return false;if(S.ui.repTo&&d>S.ui.repTo)return false;return true};
function ggmsCSV(name,cols,rows){
 const csv=[cols,...rows].map(r=>r.map(c=>`"${String(c??"").replace(/"/g,'""')}"`).join(",")).join("\n");
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
 a.download=name+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
const memberCols=["Member ID","Name","Phone","Plan","Category","Joining","Expiry","Status","Due ₹"];
const memberRow=m=>[memberCode(m),m.name,m.phone,planName(m),m.category||"Regular",m.join_date||"",m.expiry_date||"",m.is_blocked?"Blocked":m.deleted_at?"Deleted":m.status,pendingOf(m)];
function reportTable(cols,rows,emptyMsg){
 if(!rows.length)return empty(emptyMsg||"No records for the selected period. Nothing is shown because there is no data yet.");
 return `<div class="ggms-table-wrap"><table class="ggms-table"><thead><tr>${cols.map(c=>`<th>${esc(c)}</th>`).join("")}</tr></thead>
 <tbody>${rows.slice(0,300).map(r=>`<tr>${r.map(c=>`<td>${esc(c??"—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
 ${rows.length>300?`<p class="muted">Showing first 300 of ${rows.length} rows · export has all filtered rows.</p>`:""}`;
}
const sumBy=(list,fn)=>list.reduce((a,x)=>a+Number(fn(x)||0),0);
/* ---- Smart Filters + export (design9) ---- */
function presetRange(preset){
 const t=today(),d=new Date(t+"T00:00:00");
 const iso=x=>x.toISOString().slice(0,10);
 if(preset==="today")return[t,t];
 if(preset==="yesterday"){const y=addDays(t,-1);return[y,y]}
 if(preset==="week"){const dow=(d.getDay()+6)%7;return[addDays(t,-dow),t]}
 if(preset==="month")return[t.slice(0,7)+"-01",t];
 if(preset==="last-month"){const f=new Date(d.getFullYear(),d.getMonth()-1,1),l=new Date(d.getFullYear(),d.getMonth(),0);return[iso(f),iso(l)]}
 if(preset==="30d")return[addDays(t,-29),t];
 if(preset==="90d")return[addDays(t,-89),t];
 if(preset==="year")return[t.slice(0,4)+"-01-01",t];
 return["",""];
}
const DATE_PRESETS=[["all","All dates"],["today","Today"],["yesterday","Yesterday"],["week","This week"],["month","This month"],["last-month","Last month"],["30d","Last 30 days"],["90d","Last 90 days"],["year","This year"],["custom","Custom range…"]];
function exportBar(kind){
 return `<div class="export-bar">
  <button class="btn small export-excel" data-smart-export="${kind}:excel">Excel</button>
  <button class="btn small export-pdf" data-smart-export="${kind}:pdf">PDF</button>
  <button class="btn small export-print" data-smart-export="${kind}:print">Print</button></div>`;
}
function entriesSelect(key,val){
 return `<label class="smart-field"><span>Show</span><select class="search" data-ggms-change="${key}">
  ${["10","25","50","100","all"].map(v=>`<option value="${v}" ${String(val)===v?"selected":""}>${v==="all"?"All":v}</option>`).join("")}
  </select><span>entries</span></label>`;
}
function printTable(title,cols,rows,foot,mode){
 const gym=S.data.settings.gym_name||S.gym?.name||"7DaysFitness";
 const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)} — ${esc(gym)}</title>
 <style>body{font-family:Arial,sans-serif;padding:28px;color:#1c2733}h1{font-size:20px;margin:0}h2{font-size:14px;color:#555;margin:4px 0 16px}
 table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccd4dd;padding:7px 8px;text-align:left}
 th{background:#141a2e;color:#fff}tr:nth-child(even) td{background:#f4f6fa}.foot{margin-top:14px;font-weight:bold}
 @media print{body{padding:8px}}</style></head><body>
 <h1>${esc(gym)}</h1><h2>${esc(title)} · ${rows.length} row(s) · ${fmtD(today())}</h2>
 <table><thead><tr>${cols.map(c=>`<th>${esc(c)}</th>`).join("")}</tr></thead>
 <tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${esc(c??"—")}</td>`).join("")}</tr>`).join("")}</tbody></table>
 ${foot?`<p class="foot">${esc(foot)}</p>`:""}
 <script>window.onload=()=>window.print()<\/script></body></html>`;
 if(mode==="pdf"){downloadFile(title.replace(/[^a-z0-9]+/gi,"-").toLowerCase()+"-print.html",html);
  toast("PDF print file downloaded — open it and Save as PDF");return}
 const w=window.open("","_blank");
 if(w){w.document.write(html);w.document.close()}
 else{downloadFile(title.replace(/[^a-z0-9]+/gi,"-").toLowerCase()+"-print.html",html);
  toast("Popup blocked — print file downloaded instead")}
}

/* ---------- Dashboard: Overview + Profit & Loss ---------- */
function dashGroups(){
 const d=S.data,t=today(),ms=liveMembers();
 const exp=n=>ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=n}).length;
 const expRange=(lo,hi)=>ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=lo&&x<=hi}).length;
 const expiredTotal=ms.filter(m=>isExpired(m)).length;
 const coll=(from,to)=>collection(d.payments.filter(p=>p.paid_on>=from&&p.paid_on<=to));
 const expn=(from,to)=>sumBy(d.expenses.filter(x=>x.expense_date>=from&&x.expense_date<=to),x=>x.amount);
 const joined=(from,to)=>ms.filter(m=>(m.join_date||"")>=from&&(m.join_date||"")<=to).length;
 const left=(from,to)=>d.events.filter(e=>["Left","Deleted","Expired"].includes(e.event_type)&&String(e.created_at||"").slice(0,10)>=from&&String(e.created_at||"").slice(0,10)<=to).length;
 const enq=(from,to)=>d.leads.filter(l=>String(l.created_at||"").slice(0,10)>=from&&String(l.created_at||"").slice(0,10)<=to).length;
 const mStart=t.slice(0,8)+"01",yStart=t.slice(0,4)+"-01-01",wStart=addDays(t,-6);
 const bday=ms.filter(m=>m.date_of_birth&&m.date_of_birth.slice(5)===t.slice(5)).length;
 const anniv=ms.filter(m=>m.join_date&&m.join_date.slice(5)===t.slice(5)&&m.join_date.slice(0,4)!==t.slice(0,4)).length;
 const irregular=ms.filter(m=>isActiveMember(m)&&(!lastVisit(m.id)||lastVisit(m.id)<addDays(t,-14))).length;
 const card=(label,value,page,extra="")=>({label,value,page,extra});
 return [
  ["All Report",[
   card("Total Members",ms.length,"dash","members-all"),card("Live Memberships",ms.filter(isActiveMember).length,"dash","members-live"),
   card("Total Collection",money(collection(d.payments)),"dash","collection-all"),card("Total Joining",ms.length,"dash","joined-all"),
   card("Gym Due Amount",money(totalPending()),"dash","members-due"),card("Total Enquiries",d.leads.length,"dash","leads-all"),
   card("Checked In Today",d.attendance.filter(a=>a.checkin_date===t).length,"dash","checkin-today"),
   card("Birthday Today",bday,"dash","members-birthday"),card("Anniversary Today",anniv,"dash","members-anniversary"),
   card("Irregular Members",irregular,"dash","members-irregular"),card("Members Left",expiredTotal,"dash","members-expired"),
   card("PT / GroupX Members",ms.filter(m=>["PT","GroupX"].includes(m.category)&&isActiveMember(m)).length,"dash","members-ptgroupx-live")]],
  ["Expiring Membership",[
   card("Expiring Today",exp(0),"dash","exp-0"),card("Expiring 1–7 Days",expRange(1,7),"dash","exp-1-7"),
   card("Expiring 1–30 Days",expRange(1,30),"dash","exp-1-30")]],
  ["Collection Report",[
   card("Today Collection",money(coll(t,t)),"dash","collection-today"),card("Week Collection",money(coll(wStart,t)),"dash","collection-week"),
   card("Month Collection",money(coll(mStart,t)),"dash","collection-month"),card("Year Collection",money(coll(yStart,t)),"dash","collection-year")]],
  ["Expense Report",[
   card("Today Expense",money(expn(t,t)),"dash","expense-today"),card("Week Expense",money(expn(wStart,t)),"dash","expense-week"),
   card("Month Expense",money(expn(mStart,t)),"dash","expense-month"),card("Year Expense",money(expn(yStart,t)),"dash","expense-year")]],
  ["Joining Members",[
   card("Today Joining",joined(t,t),"dash","joined-today"),card("Week Joining",joined(wStart,t),"dash","joined-week"),
   card("Month Joining",joined(mStart,t),"dash","joined-month"),card("Year Joining",joined(yStart,t),"dash","joined-year")]],
  ["Members Left Report",[
   card("Left Today",left(t,t),"dash","left-today"),card("Left This Week",left(wStart,t),"dash","left-week"),
   card("Left This Month",left(mStart,t),"dash","left-month"),card("Left This Year",left(yStart,t),"dash","left-year")]],
  ["Enquiry Report",[
   card("Today Enquiry",enq(t,t),"dash","leads-today"),card("Week Enquiry",enq(wStart,t),"dash","leads-week"),
   card("Month Enquiry",enq(mStart,t),"dash","leads-month"),card("Year Enquiry",enq(yStart,t),"dash","leads-year")]],
  ["Reminder and Followups",[
   card("Today Due",d.leads.filter(l=>l.follow_up_date===t&&!["Converted","Lost","Uninterested"].includes(l.status)).length,"dash","leads-follow-today"),
   card("Due Reminder 1–3 Days",ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=1&&x<=3}).length,"dash","exp-1-3"),
   card("Due Reminder 4–7 Days",ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=4&&x<=7}).length,"dash","exp-4-7"),
   card("Due Reminder 8–30 Days",ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=8&&x<=30}).length,"dash","exp-8-30"),
   card("Due Amount",ms.filter(m=>pendingOf(m)>0).length,"dash","members-due"),
   card("Delayed Followups",d.leads.filter(l=>l.follow_up_date&&l.follow_up_date<t&&!["Converted","Lost","Uninterested"].includes(l.status)).length,"dash","leads-delayed"),
   card("Fresh Followups",d.leads.filter(l=>l.status==="New").length,"dash","leads-fresh")]],
  ["Extra",[
   card("Total Trainers",d.staff.filter(x=>x.is_trainer).length,"dash","staff-trainers"),card("Total Events",d.gymEvents.length,"dash","events-all"),
   card("Renewed Members",d.events.filter(e=>e.event_type==="Renewed").length,"dash","renewed-all"),
   card("PT Expiring 1–7 Days",ms.filter(m=>m.category==="PT"&&daysLeft(m.expiry_date)>=0&&daysLeft(m.expiry_date)<=7).length,"dash","members-pt-exp-0-7"),
   card("Weekly Visits",d.attendance.filter(a=>a.checkin_date>=wStart).length,"dash","checkin-week"),
   card("Monthly Visits",d.attendance.filter(a=>a.checkin_date.slice(0,7)===t.slice(0,7)).length,"dash","checkin-month"),
   card("Frozen Members",ms.filter(m=>m.status==="Frozen").length,"dash","members-frozen")]]
 ];
}
/* design5: GGMS plate colours — uniform per report group, varied in All Report */
const GGMS_GROUP_TONE={"Expiring Membership":"candy-rose","Collection Report":"candy-teal",
 "Expense Report":"candy-red","Joining Members":"candy-blue","Members Left Report":"candy-orange",
 "Enquiry Report":"candy-purple","Reminder and Followups":"candy-amber","Extra":"candy-slate"};
const groupSlug=t=>String(t).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
function allReportTone(label,i){
 const L=String(label||"").toUpperCase();
 if(/DUE/.test(L))return"candy-rose";
 if(/COLLECTION/.test(L))return"candy-teal";
 if(/ENQUIR/.test(L))return"candy-purple";
 if(/CHECKED/.test(L))return"candy-teal";
 if(/BIRTHDAY/.test(L))return"candy-pink";
 if(/ANNIVERSARY/.test(L))return"candy-purple";
 if(/IRREGULAR/.test(L))return"candy-amber";
 if(/LEFT/.test(L))return"candy-orange";
 if(/PT|GROUPX/.test(L))return"candy-purple";
 if(/LIVE/.test(L))return"candy-green";
 if(/JOINING/.test(L))return"candy-blue";
 if(/TOTAL MEMBERS/.test(L))return"candy-blue";
 return["candy-blue","candy-green","candy-teal","candy-purple","candy-yellow","candy-pink","candy-orange"][i%7];
}
function pageDashboardGGMS(){
 const d=S.data,t=today(),ms=liveMembers();
 const mStart=t.slice(0,8)+"01";
 const lastMStart=addDays(mStart,-1).slice(0,8)+"01",lastMEnd=addDays(mStart,-1);
 const collMonth=collection(d.payments.filter(p=>p.paid_on>=mStart&&p.paid_on<=t));
 const collLast=collection(d.payments.filter(p=>p.paid_on>=lastMStart&&p.paid_on<=lastMEnd));
 const joinMonth=ms.filter(m=>(m.join_date||"")>=mStart&&(m.join_date||"")<=t).length;
 const live=ms.filter(isActiveMember).length;
 const headHtml=head("Dashboard","Collections, attendance, leads and expiring memberships — live from your gym data.",
  `<div class="row"><button class="btn" data-ggms-tab="dashTab:overview">Overview</button>
   <button class="btn ${S.ui.dashTab==="pl"?"primary":""}" data-ggms-tab="dashTab:pl">Profit &amp; Loss</button></div>`);
 if(S.ui.dashTab==="pl"){
  const months=[...Array(6)].map((_,i)=>{const dt=new Date();dt.setMonth(dt.getMonth()-(5-i));return dt.toISOString().slice(0,7)});
  const rows=months.map(k=>{
   const rev=collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===k))
     +sumBy(d.posSales.filter(x=>String(x.created_at||"").slice(0,7)===k),x=>x.total);
   const exp=sumBy(d.expenses.filter(x=>(x.expense_date||"").slice(0,7)===k),x=>x.amount)
     +sumBy(d.salaryPayments.filter(x=>(x.paid_on||"").slice(0,7)===k),x=>x.amount);
   return [k,money(rev),money(exp),money(rev-exp)];
  });
  const totRev=collection(d.payments)+sumBy(d.posSales,x=>x.total);
  const totExp=sumBy(d.expenses,x=>x.amount)+sumBy(d.salaryPayments,x=>x.amount);
  return headHtml+`<div class="stats">${stat("Total income",money(totRev),"Membership + POS sales","navy")}
   ${stat("Total expenses",money(totExp),"Expenses + salary paid","navy")}
   ${stat("Net profit / loss",money(totRev-totExp),totRev>=totExp?"In profit":"In loss","navy")}
   ${stat("Pending dues",money(totalPending()),"Still to collect","navy")}</div>
   <div class="card"><div class="card-head"><div><h2>Profit &amp; Loss — last 6 months</h2>
   <p>Income = membership collections + POS. Expenses = operating expenses + salary payments.</p></div>
   <button class="btn small" data-ggms-report="profit-loss">Full P&amp;L report</button></div>
   ${reportTable(["Month","Income","Expenses","Net"],rows)}</div>`;
 }
 const groups=dashGroups();
 const dayNum=Number(t.slice(8,10));
 const sameDaysEnd=lastMStart.slice(0,8)+String(Math.min(dayNum,Number(lastMEnd.slice(8,10)))).padStart(2,"0");
 const collSame=collection(d.payments.filter(p=>p.paid_on>=lastMStart&&p.paid_on<=sameDaysEnd));
 const joinSame=ms.filter(m=>(m.join_date||"")>=lastMStart&&(m.join_date||"")<=sameDaysEnd).length;
 const pct=(a,b)=>b?((a>=b?"▲ ":"▼ ")+Math.abs(Math.round((a-b)*100/b))+"% vs same days last month"):(a?"▲ new vs last month":"— vs same days last month");
 const dueMembers=ms.filter(m=>pendingOf(m)>0).length;
 const now=new Date(),days=["sun","mon","tue","wed","thu","fri","sat"];
 const clockStrip=`<div class="dash-strip"><span class="dash-clock" id="dashClock">${now.toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"})}</span>
  <span class="dash-days">${days.map((x,i)=>`<i class="${i===now.getDay()?"on":""}">${x}</i>`).join("")}</span>
  <span class="dash-date">${now.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})}</span>
  <span class="dash-strip-btns"><button class="btn small" data-nav="whatsapp">✉ Messages ${d.waMessages.filter(x=>x.status==="queued").length?`<b class="strip-badge">${d.waMessages.filter(x=>x.status==="queued").length}</b>`:""}</button>
  <button class="btn small" data-nav="notices">🔔 Updates ${d.notices.length?`<b class="strip-badge">${d.notices.length}</b>`:""}</button></span></div>`;
 // GGMS report groups are always open (user decision 2027-01-02):
 // no collapse option, plates show directly like GGMS.

 // ---- Owner cockpit: precise today numbers + who to call/collect ----
 const todayColl=collection(d.payments.filter(x=>x.paid_on===t));
 const dueList=ms.map(m=>({m,amount:pendingOf(m)})).filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount);
 const expToday=ms.filter(m=>daysLeft(m.expiry_date)===0);
 const exp7=ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=7})
  .sort((a,b)=>String(a.expiry_date).localeCompare(String(b.expiry_date)));
 const checkedToday=d.attendance.filter(a=>a.checkin_date===t);
 const newEnq=d.leads.filter(l=>String(l.created_at||"").slice(0,10)===t);
 const followDue=d.leads.filter(l=>!["Converted","Lost","Uninterested"].includes(l.status)&&l.follow_up_date&&l.follow_up_date<=t)
  .sort((a,b)=>String(a.follow_up_date).localeCompare(String(b.follow_up_date)));
 const waQueued=d.waMessages.filter(x=>x.status==="queued").length;
 const incompleteLive=ms.filter(m=>isActiveMember(m)&&!m.deleted_at&&!memberDetailsStatus(m).complete);
 const staffPresent=d.staffAttendance.filter(a=>a.attendance_date===t&&!a.checked_out_at).length;
 const tile=(label,value,note,nav,cls)=>`<button type="button" class="cockpit-tile ${cls||""}" data-dash-nav="${nav}"><small>${label}</small><strong>${value}</strong><em>${note}</em><span class="plate-go" aria-hidden="true">›</span></button>`;
 const actionRows=[
  ...dueList.slice(0,3).map(({m,amount})=>item("💰 Collect "+money(amount)+" — "+esc(m.name),
   esc(m.phone)+" · "+planName(m)+" · due amount",
   `<button class="btn small primary" data-add="payment" data-member="${m.id}">Collect</button><a class="btn small" href="tel:${esc(m.phone)}">Call</a>`,
   '<span class="pill warn">Due</span>')),
  ...exp7.slice(0,3).map(m=>item("⏳ Renew — "+esc(m.name),
   esc(m.phone)+" · "+planName(m)+" · expires "+fmtD(m.expiry_date),
   `<button class="btn small primary" data-renew="${m.id}">Renew</button><a class="btn small" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", your membership expires on "+fmtD(m.expiry_date)+". Please contact "+(S.data.settings.gym_name||"7DaysFitness")+" for renewal.")}">WhatsApp</a>`,
   expiryPill(m))),
  ...followDue.slice(0,2).map(l=>item("📞 Follow up — "+esc(l.name),
   esc(l.phone)+" · "+esc(l.interest||"Enquiry")+" · due "+fmtD(l.follow_up_date),
   `<a class="btn small primary" href="tel:${esc(l.phone)}">Call</a><button class="btn small" data-nav="leads">Open</button>`,
   statusPill(l.status)))
 ];
 const cockpit=`<section class="cockpit">
  <div class="cockpit-head"><h2>🎯 Today cockpit</h2><span>${new Date(t+"T00:00:00").toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"short"})}</span></div>
  <div class="cockpit-grid">
   ${tile("Today collection",money(todayColl),d.payments.filter(x=>x.paid_on===t).length+" payments today","collection-today","ck-teal")}
   ${tile("Due to collect",money(totalPending()),dueList.length+" members with dues","members-due","ck-rose")}
   ${tile("Expiring today",expToday.length,"Renew these first","exp-0",expToday.length?"ck-red":"ck-green")}
   ${tile("Expiring in 7 days",exp7.length,"Renewal pipeline","exp-0-7","ck-amber")}
   ${tile("Checked in today",checkedToday.length,checkedToday.filter(a=>!a.checked_out_at).length+" inside now","checkin-today","ck-green")}
   ${tile("New enquiries",newEnq.length,followDue.length+" follow-ups due","leads-today","ck-purple")}
   ${tile("WhatsApp queue",waQueued,waQueued?"Messages waiting":"Queue clear","whatsapp-queue",waQueued?"ck-amber":"ck-green")}
   ${tile("Staff present",staffPresent+" / "+d.staff.length,"On duty now","staff-present","ck-blue")}
   <button type="button" class="cockpit-tile ${incompleteLive.length?"ck-orange":"ck-green"}" data-incomplete-members><small>Details incomplete</small><strong>${incompleteLive.length}</strong><em>${incompleteLive.length?"Live members · tap to fill details":"All live members complete"}</em></button>
  </div>
  <div class="cockpit-actions">
   <h3>Who to call / collect now</h3>
   <div class="list">${actionRows.join("")||empty("Nothing urgent — no dues, no expiries this week, no follow-ups due. 🎉")}</div>
  </div>
 </section>`;
 const months6=[...Array(6)].map((_,i)=>{const n=new Date(),tot=n.getFullYear()*12+n.getMonth()-(5-i);return Math.floor(tot/12)+"-"+String(tot%12+1).padStart(2,"0")});
 const chartRows=months6.map(k=>({k,label:new Date(k+"-02T00:00:00").toLocaleDateString("en-IN",{month:"short"}),
  coll:collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===k)),
  join:ms.filter(m=>(m.join_date||"").slice(0,7)===k).length,
  exp:sumBy(d.expenses.filter(x=>(x.expense_date||"").slice(0,7)===k),x=>x.amount)}));
 const chartMax=Math.max(1,...chartRows.flatMap(x=>[x.coll,x.exp]));
 const joinMax=Math.max(1,...chartRows.map(x=>x.join));
 const enqRows=months6.map(k=>({label:new Date(k+"-02T00:00:00").toLocaleDateString("en-IN",{month:"short"}),
  n:d.leads.filter(l=>String(l.created_at||"").slice(0,7)===k).length}));
 const enqMax=Math.max(1,...enqRows.map(x=>x.n));
 const expiredN=ms.filter(isExpired).length;
 const livePct=ms.length?Math.round(live*100/ms.length):0;
 const barChart=(title,rows,key,fmt,cls)=>`<h3 class="section-title">${title}</h3>
  <div class="join-chart">${rows.map(x=>`<div class="join-col"><b>${fmt(x[key])}</b><span class="${cls}" style="height:${Math.max(4,Math.round(x[key]/Math.max(1,...rows.map(r=>r[key]))*70))}px"></span><small>${x.label}</small></div>`).join("")}</div>`;
 const charts=S.ui.dashCharts?`<div class="card dash-charts"><div class="card-head"><div><h2>Charts &amp; Graphs</h2><p>Last 6 months · real gym data only.</p></div></div>
  ${barChart("Collection by month (₹)",chartRows,"coll",v=>money(v),"bar-teal")}
  <h3 class="section-title">Collection vs Expense (₹)</h3>
  <div class="pulse-chart">${chartRows.map(x=>`<div class="pulse-month"><div class="pulse-bars"><span class="pulse-collection" style="height:${Math.max(3,Math.round(x.coll/chartMax*100))}%"></span><span class="pulse-expense" style="height:${Math.max(3,Math.round(x.exp/chartMax*100))}%"></span></div><small>${x.label}</small><b>${money(x.coll)}</b><small class="muted">Exp. ${money(x.exp)}</small></div>`).join("")}</div>
  <div class="pulse-legend"><span><i class="pulse-collection"></i> Collections</span><span><i class="pulse-expense"></i> Expenses</span></div>
  ${barChart("Joining by month (members)",chartRows,"join",v=>v,"bar-blue")}
  ${barChart("Enquiry trend (enquiries)",enqRows,"n",v=>v,"bar-purple")}
  <h3 class="section-title">Members — Live vs Expired</h3>
  <div class="donut-wrap"><div class="donut" style="background:conic-gradient(#12a06e 0 ${livePct}%,#e0654f ${livePct}% 100%)"><span>${livePct}%<small>live</small></span></div>
  <div class="donut-legend"><p><i class="dot-live"></i> Live — <b>${live}</b></p><p><i class="dot-exp"></i> Expired — <b>${expiredN}</b></p><p class="muted">Total ${ms.length} members</p></div></div></div>`:"";
 return headHtml+clockStrip+cockpit+`<div class="stats dash-kpis">
  ${stat("Live Memberships",live,ms.length?Math.round(live*100/ms.length)+"% of "+ms.length+" total members":"No members yet","navy","members-live")}
  ${stat("Collection Month",money(collMonth),pct(collMonth,collSame),"navy","collection-month")}
  ${stat("Joining Month",joinMonth,pct(joinMonth,joinSame),"navy","joined-month")}
  ${stat("Expiring 1–7 Days",ms.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=1&&x<=7}).length,ms.filter(m=>daysLeft(m.expiry_date)===0).length+" expiring today","navy","exp-1-7")}
  ${stat("Gym Due Amount",money(totalPending()),dueMembers+" members with dues","navy","members-due")}
  </div>
  <div class="dash-controls"><button class="btn small ${S.ui.dashCharts?"primary":""}" data-dash-charts>📊 Charts</button>
  <span class="dash-controls-right muted">Tap any plate to open its exact list ›</span></div>
  ${charts}
  <div class="card"><div class="card-head"><div><h2>Quick actions</h2></div>
  <div class="row">${addBtn("member","Add Member")}${addBtn("lead","Add Enquiry")}
  <button class="btn" data-nav="checkin">Attendance</button><button class="btn" data-nav="ggmsreports">All Reports</button></div></div>
  <div class="row"><input class="search" id="globalSearchDash" placeholder="Search by name or mobile…" style="max-width:340px">
  <span id="globalSearchDashResults"></span></div></div>
  ${groups.map(([title,cards])=>{const slug=groupSlug(title);
   return `<section class="ggms-group ggms-group-${slug}"><div class="ggms-group-head">
   <span class="ggms-group-dot ${title==="All Report"?"candy-blue":(GGMS_GROUP_TONE[title]||"candy-blue")}"></span>${title.toUpperCase()}
   <span class="ggms-group-count">${cards.length}</span></div>
   <div class="ggms-cards">${cards.map((c,i)=>`<button type="button" class="ggms-card ${title==="All Report"?allReportTone(c.label,i):(GGMS_GROUP_TONE[title]||toneOf(c.label))}" data-dash-nav="${esc(c.extra)}" title="Tap to open exact list"><span class="plate-chip" aria-hidden="true">${plateIcon(c.label)}</span><span class="plate-body"><span class="plate-label">${esc(c.label)}</span><strong>${esc(c.value)}</strong></span><span class="plate-go" aria-hidden="true">›</span></button>`).join("")}</div></section>`}).join("")}
  <div class="card"><div class="card-head"><div><h2>Insights</h2><p>Computed from real data only.</p></div></div>
  <div class="list">
   ${item("Retention signal",live+" live of "+ms.length+" members ("+(ms.length?Math.round(live*100/ms.length):0)+"%). Expired: "+ms.filter(isExpired).length+".")}
   ${item("Collection signal","This month "+money(collMonth)+" ("+pct(collMonth,collSame)+"). Pending dues "+money(totalPending())+" from "+dueMembers+" members.")}
   ${item("Engagement signal","Attendance this month: "+d.attendance.filter(a=>a.checkin_date.slice(0,7)===t.slice(0,7)).length+" visits. Diet plans assigned: "+d.dietPlans.length+" · Workout plans: "+d.workoutPlans.length+".")}
  </div></div>`;
}

/* ---------- Members hub ---------- */
function memberActions(m){
 return `<button class="btn small primary" data-member-detail="${m.id}">👤 Profile</button>
  <details class="more-actions"><summary class="btn small">⋯ More</summary><div class="more-actions-menu">
  <button class="btn small" data-ggms-thread="${m.id}">Thread</button>
  <a class="btn small" href="tel:${esc(m.phone)}">Call</a>
  ${hasPerm("members")?`<button class="btn small" data-renew="${m.id}">Renew</button>
  <button class="btn small" data-ggms-upgrade="${m.id}">Upgrade</button>
  <button class="btn small" data-ggms-gift="${m.id}">Gift days</button>
  <button class="btn small" data-ggms-block="${m.id}">${m.is_blocked?"Unblock":"Block"}</button>
  ${editBtn("member",m.id)}`:""}
  ${m.deleted_at&&isOwner()?`<button class="btn small primary" data-ggms-restore="${m.id}">Restore</button>`:delBtn("member",m.id,m.name)}</div></details>`;
}
function memberRowHtml(m,showCreds){
  const live=isActiveMember(m)&&!m.is_blocked&&!m.deleted_at,due=pendingOf(m);
  return `<tr>
   <td class="mt-id"><strong>${esc(memberCode(m))}</strong></td>
   <td class="mt-photo">${memberAvatar(m,34)}</td>
   <td class="mt-name"><strong>${esc(m.name)}</strong>
    <small>${live?'<span class="pill live-pill">Live</span>':expiryPill(m)}${m.category&&m.category!=="Regular"?` <span class="pill grey">${esc(m.category)}</span>`:""}${m.is_blocked?' <span class="pill bad">Blocked</span>':""}${m.deleted_at?' <span class="pill grey">Deleted</span>':""}${memberDetailsStatus(m).complete?'':' <span class="pill warn">Details '+memberDetailsStatus(m).pct+'%</span>'}</small></td>
   <td class="mt-plan">${esc(planName(m))}</td>
   <td class="mt-expiry"><strong>${fmtD(m.expiry_date)}</strong><small>${expiryPill(m)}</small></td>
   <td class="mt-contact"><a href="tel:${esc(m.phone)}">${esc(m.phone||"—")}</a>${m.email?`<small>${esc(m.email)}</small>`:""}</td>
   <td class="mt-address">${esc(m.address||"—")}</td>
   <td class="mt-due">${due?`<span class="due-text">${money(due)}</span>`:"—"}</td>
   ${showCreds?`<td class="mt-login">${credentialHtml(m)}</td>`:""}
   <td class="mt-actions"><div class="item-actions">${memberActions(m)}</div></td>
  </tr>`;
}
const MEMBER_CHUNK=50;
function memberListHtml(list){
 if(!list.length)return empty("No members in this list yet.");
 const showCreds=isOwner();
 S._memberList=list;S._memberShowCreds=showCreds;
 {const chunk=S.ui.memberEntries==="all"?list.length:Number(S.ui.memberEntries)||MEMBER_CHUNK;
  if(!S.ui.memberShown)S.ui.memberShown=chunk}
 const shown=Math.min(S.ui.memberShown,list.length);
 const rows=list.slice(0,shown).map(m=>memberRowHtml(m,showCreds)).join("");
 return `<div class="mtable-wrap member-scroll" id="memberScrollWrap"><table class="mtable ${showCreds?"with-creds":""}">
   <thead><tr><th>ID</th><th>Photo</th><th>Name</th><th>Plan</th><th>Expiry</th><th>Contact</th><th>Address</th><th>Due</th>${showCreds?"<th>Login · Username / Password</th>":""}<th>Actions</th></tr></thead>
   <tbody id="memberTbody">${rows}</tbody></table></div>
  <p class="muted mt-hint">← Swipe the table sideways to see all columns · scroll down for more members ↓</p>
  <div class="row member-scroll-foot" style="margin-top:10px;align-items:center;gap:10px">
  <span class="muted" id="memberScrollCount">Showing ${shown} of ${list.length} member(s)${shown<list.length?" · scroll down to load more":""}</span>
  ${shown<list.length?`<button class="btn small" data-member-more>Load more ↓</button>`:""}</div>`;
}
function loadMoreMembers(){
 const list=S._memberList||[],tbody=$("memberTbody");
 if(!tbody||!list.length)return;
 const from=Math.min(S.ui.memberShown||MEMBER_CHUNK,list.length);
 if(from>=list.length)return;
 const chunk=S.ui.memberEntries==="all"?list.length:Number(S.ui.memberEntries)||MEMBER_CHUNK;
 const to=Math.min(from+chunk,list.length);
 S.ui.memberShown=to;
 tbody.insertAdjacentHTML("beforeend",list.slice(from,to).map(m=>memberRowHtml(m,S._memberShowCreds)).join(""));
 const count=$("memberScrollCount");
 if(count)count.textContent=`Showing ${to} of ${list.length} member(s)`+(to<list.length?" · scroll down to load more":"");
 const btn=document.querySelector("[data-member-more]");
 if(btn&&to>=list.length)btn.remove();
}
function bindMemberScroll(){
 const wrap=$("memberScrollWrap");if(!wrap)return;
 wrap.addEventListener("scroll",()=>{
  if(wrap.scrollTop+wrap.clientHeight>=wrap.scrollHeight-320)loadMoreMembers();
 },{passive:true});
}
function pageMembersGGMS(){
 if(isOwner()&&S.memberCreds===null)fetchMemberCredentials();
 const tab=S.ui.memberTab;
 let list=[...S.data.members];
 const titles={view:"View Members",live:"Live Memberships",vip:"VIP Memberships",pt:"PT Subscriptions",
  groupx:"GroupX Subscriptions",sports:"Sports Subscriptions",expired:"Expired Memberships",
  upgrade:"Upgrade Plan",blocked:"Blocked Memberships",deleted:"Deleted Memberships"};
 if(tab==="live")list=list.filter(m=>!m.deleted_at&&!m.is_blocked&&isActiveMember(m));
 else if(tab==="vip")list=list.filter(m=>!m.deleted_at&&m.category==="VIP");
 else if(tab==="pt")list=list.filter(m=>!m.deleted_at&&m.category==="PT");
 else if(tab==="groupx")list=list.filter(m=>!m.deleted_at&&m.category==="GroupX");
 else if(tab==="sports")list=list.filter(m=>!m.deleted_at&&m.category==="Sports");
 else if(tab==="expired")list=list.filter(m=>!m.deleted_at&&isExpired(m));
 else if(tab==="blocked")list=list.filter(m=>!m.deleted_at&&m.is_blocked);
 else if(tab==="deleted")list=list.filter(m=>m.deleted_at);
 else list=list.filter(m=>!m.deleted_at);
 if(S.ui.memberPlan)list=list.filter(m=>planName(m)===S.ui.memberPlan||m.plan_id===S.ui.memberPlan);
 if(S.ui.memberGender)list=list.filter(m=>(m.gender||"")===S.ui.memberGender);
 {const t=today(),mp=S.ui.memberPreset;
  if(mp==="joined-today")list=list.filter(m=>m.join_date===t);
  else if(mp==="joined-month")list=list.filter(m=>(m.join_date||"").slice(0,7)===t.slice(0,7));
  else if(mp==="joined-30d")list=list.filter(m=>m.join_date&&m.join_date>=addDays(t,-29));
  else if(mp==="expiring-7")list=list.filter(m=>{const d=daysLeft(m.expiry_date);return d!==null&&d>=0&&d<=7});
  else if(mp==="expiring-30")list=list.filter(m=>{const d=daysLeft(m.expiry_date);return d!==null&&d>=0&&d<=30});
  else if(/^exp-\d+-\d+$/.test(mp)){const[,lo,hi]=mp.split("-").map(Number);
   list=list.filter(m=>{const d=daysLeft(m.expiry_date);return d!==null&&d>=lo&&d<=hi})}
  else if(mp==="joined-week")list=list.filter(m=>m.join_date&&m.join_date>=addDays(t,-6)&&m.join_date<=t);
  else if(mp==="joined-year")list=list.filter(m=>(m.join_date||"").slice(0,4)===t.slice(0,4)&&m.join_date<=t);
  else if(mp==="birthday-today")list=list.filter(m=>m.date_of_birth&&m.date_of_birth.slice(5)===t.slice(5));
  else if(mp==="anniversary-today")list=list.filter(m=>m.join_date&&m.join_date.slice(5)===t.slice(5)&&m.join_date.slice(0,4)!==t.slice(0,4));
  else if(mp==="irregular")list=list.filter(m=>isActiveMember(m)&&(!lastVisit(m.id)||lastVisit(m.id)<addDays(t,-14)));
  else if(mp==="ptgroupx-live")list=list.filter(m=>["PT","GroupX"].includes(m.category)&&isActiveMember(m));
  else if(mp==="pt-exp-0-7")list=list.filter(m=>m.category==="PT"&&daysLeft(m.expiry_date)!==null&&daysLeft(m.expiry_date)>=0&&daysLeft(m.expiry_date)<=7);
  else if(mp==="frozen")list=list.filter(m=>m.status==="Frozen");
  else if(mp==="due")list=list.filter(m=>pendingOf(m)>0);
  else if(mp==="custom"){if(S.ui.memberFrom)list=list.filter(m=>(m.join_date||"")>=S.ui.memberFrom);
   if(S.ui.memberTo)list=list.filter(m=>(m.join_date||"9999")<=S.ui.memberTo)}}
 if(S.ui.memberDetails==="incomplete")list=list.filter(m=>!memberDetailsStatus(m).complete);
 else if(S.ui.memberDetails==="complete")list=list.filter(m=>memberDetailsStatus(m).complete);
 if(S.ui.memberDue==="due")list=list.filter(m=>pendingOf(m)>0);
 else if(S.ui.memberDue==="clear")list=list.filter(m=>pendingOf(m)<=0);
 list=list.filter(m=>match(m.name,m.phone,m.email,memberCode(m),planName(m),m.status,m.category,m.address));
 const sort=S.ui.memberSort;
 list.sort((a,b)=>sort==="expiry"?String(a.expiry_date||"9999").localeCompare(String(b.expiry_date||"9999"))
  :sort==="joined"?String(b.join_date||"").localeCompare(String(a.join_date||""))
  :sort==="due"?pendingOf(b)-pendingOf(a):a.name.localeCompare(b.name));
 S._memberFiltered=list;
 const freeze=S.data.freezeRequests.filter(r=>r.status==="Pending");
 return head("Members",S.ui.memberTitle||titles[tab]||"View Members",
   `<div class="row">${hasPerm("members")?addBtn("member","Add Member"):""}</div>`)
 + ggmsTabs("memberTab",[["view","Member Profile / View"],["live","Live"],["vip","VIP"],["pt","PT"],
    ["groupx","GroupX"],["sports","Sports"],["expired","Expired"],["upgrade","Upgrade Plan"],
    ["blocked","Blocked"],["deleted","Deleted"]])
 + `<div class="stats">${stat("Total",liveMembers().length,"Member records","lime")}
    ${stat("Live",liveMembers().filter(isActiveMember).length,"Currently valid")}
    ${stat("Expired",liveMembers().filter(isExpired).length,"Need renewal","orange")}
    ${stat("Blocked / Deleted",S.data.members.filter(m=>m.is_blocked&&!m.deleted_at).length+" / "+S.data.members.filter(m=>m.deleted_at).length,"Restorable by owner")}</div>`
 + (tab==="upgrade"?`<div class="card"><div class="card-head"><div><h2>Upgrade Plan</h2>
     <p>Pick a member below and tap Upgrade — choose the new plan, amount paid and gift days. Expiry extends from the later of today / current expiry.</p></div></div></div>`:"")
 + `<div class="card smart-card"><div class="smart-head"><span class="smart-pill">Smart Filters</span>
    <span class="muted">${list.length} member(s) match</span></div>
    <div class="smart-grid">
     <label class="smart-field grow"><span>Search</span>${searchBox("Search by name or mobile…")}</label>
     <label class="smart-field"><span>Plan</span><select class="search" data-ggms-change="memberPlan">
      <option value="">All Plans</option>
      ${[...new Set(S.data.members.map(m=>planName(m)))].map(p=>`<option ${S.ui.memberPlan===p?"selected":""}>${esc(p)}</option>`).join("")}</select></label>
     <label class="smart-field"><span>Gender</span><select class="search" data-ggms-change="memberGender">
      <option value="">All Gender</option>
      ${["Female","Male","Other"].map(g=>`<option ${S.ui.memberGender===g?"selected":""}>${g}</option>`).join("")}</select></label>
     <label class="smart-field"><span>Date filter</span><select class="search" data-ggms-change="memberPreset">
      ${[["all","All dates"],["joined-today","Joined today"],["joined-month","Joined this month"],["joined-30d","Joined last 30 days"],["expiring-7","Expiring in 0–7 days"],["exp-0-0","Expiring today"],["exp-1-7","Expiring in 1–7 days"],["exp-1-30","Expiring in 1–30 days"],["exp-1-3","Expiring in 1–3 days"],["exp-4-7","Expiring in 4–7 days"],["exp-8-30","Expiring in 8–30 days"],["joined-week","Joined last 7 days"],["joined-year","Joined this year"],["birthday-today","Birthday today"],["anniversary-today","Anniversary today"],["irregular","Irregular (no visit 14d)"],["ptgroupx-live","PT/GroupX live"],["pt-exp-0-7","PT expiring 0–7 days"],["frozen","Frozen"],["due","Due pending"],["custom","Joined custom range…"]].map(([v,l])=>`<option value="${v}" ${S.ui.memberPreset===v?"selected":""}>${l}</option>`).join("")}</select></label>
     ${S.ui.memberPreset==="custom"?`<label class="smart-field"><span>Joined from</span><input type="date" class="search" data-ggms-change="memberFrom" value="${esc(S.ui.memberFrom)}"></label>
     <label class="smart-field"><span>Joined to</span><input type="date" class="search" data-ggms-change="memberTo" value="${esc(S.ui.memberTo)}"></label>`:""}
     <label class="smart-field"><span>Due</span><select class="search" data-ggms-change="memberDue">
      ${[["","All"],["due","Due pending"],["clear","No due"]].map(([v,l])=>`<option value="${v}" ${S.ui.memberDue===v?"selected":""}>${l}</option>`).join("")}</select></label>
     <label class="smart-field"><span>Sort</span><select class="search" data-ggms-change="memberSort">
      ${[["name","Name"],["expiry","Expiry"],["joined","Recently joined"],["due","Due amount"]].map(([v,l])=>`<option value="${v}" ${sort===v?"selected":""}>${l}</option>`).join("")}</select></label>
     <label class="smart-field"><span>Details</span><select class="search" data-ggms-change="memberDetails">
      ${[["","All"],["incomplete","Details incomplete"],["complete","Details complete"]].map(([v,l])=>`<option value="${v}" ${S.ui.memberDetails===v?"selected":""}>${l}</option>`).join("")}</select></label>
     ${entriesSelect("memberEntries",S.ui.memberEntries)}
    </div>
    <div class="smart-foot">${exportBar("members")}
     <button class="btn small" data-clear-member-filters>Clear filters</button></div></div>`
 + `<div class="card"><div class="card-head"><div><h2>${esc(S.ui.memberTitle||titles[tab]||"View Members")}</h2><p>${list.length} member(s)${S.ui.memberTitle?" · exactly the members behind the plate you tapped":""} · scroll the table for more</p></div>${S.ui.memberTitle?`<button class="btn small" data-clear-member-filters>Show all members</button>`:""}</div>${memberListHtml(list)}</div>`
 + (freeze.length?`<div class="card"><div class="card-head"><div><h2>Pending freeze requests</h2></div></div>
    <div class="list">${freeze.map(r=>item(esc(memberName(r.member_id)),fmtD(r.requested_start)+" – "+fmtD(r.requested_end)+(r.reason?" · "+esc(r.reason):""),
     `<button class="btn small primary" data-freeze-review="${r.id}" data-approved="true">Approve</button>
      <button class="btn small danger" data-freeze-review="${r.id}" data-approved="false">Reject</button>`)).join("")}</div></div>`:"");
}

/* ---------- Enquiry hub ---------- */
function leadActions(l){
 return `<a class="btn small" href="tel:${esc(l.phone)}">Call</a>
  <a class="btn small" target="_blank" rel="noopener" href="${waLink(l.phone,"Hi "+l.name+", thanks for enquiring at "+(S.data.settings.gym_name||"our gym")+". When would you like to visit?")}">WhatsApp</a>
  <button class="btn small" data-ggms-followup="${l.id}">Follow-up</button>
  ${hasPerm("members")&&l.status!=="Converted"?`<button class="btn small primary" data-convert-lead="${l.id}">Convert</button>`:""}
  ${editBtn("lead",l.id)}${delBtn("lead",l.id,l.name)}`;
}
function leadListHtml(list){
 if(!list.length)return empty("No enquiries in this list yet.");
 return `<div class="list">${list.map(l=>item(esc(l.name),
  `${esc(l.phone)}${l.category?" · "+esc(l.category):""}${l.interest?" · "+esc(l.interest):""}
   ${l.booking_date?"<br>Booking: "+fmtD(l.booking_date)+(l.booking_time?" "+esc(l.booking_time):""):""}
   ${l.preferred_date?"<br>Trial: "+fmtD(l.preferred_date):""}
   <br>Source: ${esc(l.source||"Website")} · Assigned: ${esc(staffName(l.assigned_to))}
   <br>${l.follow_up_date?"Follow-up: "+fmtD(l.follow_up_date):"No follow-up scheduled"}${l.message?"<br>"+esc(l.message):""}`,
  leadActions(l),statusPill(l.status))).join("")}</div>`;
}
function pageLeadsGGMS(){
 const tab=S.ui.leadTab,t=today();
 const open=S.data.leads.filter(l=>!["Converted","Lost","Uninterested"].includes(l.status));
 let list=[...S.data.leads],title="View Enquiry";
 if(tab==="booking"){list=list.filter(l=>l.booking_date||l.preferred_date||l.status==="Trial booked");title="View Booking"}
 else if(tab==="today"){list=open.filter(l=>l.follow_up_date===t);title="Today's Followups"}
 else if(tab==="delayed"){list=open.filter(l=>l.follow_up_date&&l.follow_up_date<t);title="Delayed Followup"}
 else if(tab==="uninterested"){list=list.filter(l=>l.status==="Uninterested"||l.status==="Lost");title="Uninterested Enquiry"}
 else if(tab==="category"){title="Category Wise Enquiry"}
 else if(tab==="fresh"){list=list.filter(l=>l.status==="New");title="Fresh Followups"}
 if(S.ui.leadPreset&&S.ui.leadPreset!=="all"){const[lf,lt]=S.ui.leadPreset==="custom"&&S.ui.leadFrom?[S.ui.leadFrom,S.ui.leadTo]:presetRange(S.ui.leadPreset);
  list=list.filter(l=>{const cd=String(l.created_at||"").slice(0,10);return cd>=lf&&cd<=lt});
  title=S.ui.leadTitle||title}
 list=list.filter(l=>match(l.name,l.phone,l.interest,l.status,l.source,l.category,staffName(l.assigned_to)))
   .sort((a,b)=>(a.follow_up_date||"9999").localeCompare(b.follow_up_date||"9999"));
 let body="";
 if(tab==="bulk"){
  body=`<div class="card"><div class="card-head"><div><h2>Bulk Enquiry Upload</h2>
   <p>CSV with header row: name, phone, email, interest, category, source, follow_up_date, message.
   Duplicate mobile numbers already in this gym are skipped.</p></div></div>
   <form id="bulkEnquiryForm" class="form-grid">
    <label class="field wide"><span>CSV file</span><input type="file" name="csv_file" accept=".csv,text/csv" required></label>
    <div class="form-actions"><button class="btn primary" type="submit">Upload enquiries</button></div>
   </form><p class="muted" id="bulkEnquiryStatus"></p></div>`;
 }else if(tab==="category"){
  const cats=[...new Set(S.data.leads.map(l=>l.category||"General"))];
  body=cats.length?cats.map(c=>{const rows=list.filter(l=>(l.category||"General")===c);
   return `<div class="card"><div class="card-head"><div><h2>${esc(c)}</h2><p>${rows.length} enquiries · ${rows.filter(l=>l.status==="Converted").length} converted</p></div></div>${leadListHtml(rows)}</div>`}).join("")
   :`<div class="card">${empty("No enquiries yet. Add one or bulk-upload a CSV.")}</div>`;
 }else{
  body=`<div class="card"><div class="card-head"><div><h2>${title}</h2><p>${list.length} enquiries</p></div>
   ${searchBox("Search name / mobile…")}</div>${leadListHtml(list)}</div>`;
 }
 return head("Enquiries","Add, follow up, book trials and convert enquiries to members.",
   hasPerm("leads")?addBtn("lead","Add Enquiry"):"")
  + ggmsTabs("leadTab",[["view","View Enquiry"],["booking","View Booking"],["today","Today's Followups"],
     ["delayed","Delayed Followup"],["uninterested","Uninterested"],["category","Category Wise"],["bulk","Bulk Upload"]])
  + `<div class="stats">${stat("New",S.data.leads.filter(l=>l.status==="New").length,"Waiting for a call","orange")}
     ${stat("Today's followups",open.filter(l=>l.follow_up_date===t).length,"Due today")}
     ${stat("Delayed",open.filter(l=>l.follow_up_date&&l.follow_up_date<t).length,"Overdue follow-up","orange")}
     ${stat("Converted",S.data.leads.filter(l=>l.status==="Converted").length,"Became members","lime")}</div>`
  + body;
}


/* ---------- Reports (23) ---------- */
const REPORTS=[
 ["all-membership","All Membership Reports"],["freeze","Freeze Member Report"],
 ["irregular","Irregular Report"],["gift-days","Gift Days Report"],
 ["pt-expiring","PT/Groupx Expiring"],["joined","Joined Memberships"],
 ["left","Left Memberships"],["renewed","Renewed Memberships"],
 ["expired","Expired Memberships"],["referred","Referred Memberships"],
 ["collection","Collection Report"],["collection-pos","Collection Report POS"],
 ["collection-all","Collection Report All"],["today-events","Today's Events"],
 ["sales-tracker","Sales Tracker"],["incentive","Incentive Report"],
 ["promotion-event","Promotion Event"],["plan","Plan Report"],
 ["batch","Batch Report"],["tax","Tax Report"],["trainer-pt","Trainer PT Report"],
 ["due","Due Amount"],["profit-loss","Profit Loss Report"]];
function reportData(key){
 const d=S.data,t=today(),ms=S.data.members.filter(m=>!m.deleted_at);
 const payCols=["Receipt","Date","Member","Type","Total ₹","Paid ₹","Due ₹","Method","Source","Tax ₹","Incentive ₹"];
 const payRow=p=>[p.receipt_no||"",p.paid_on,memberName(p.member_id),p.payment_type,p.total_fee??"",payNet(p),p.due_amount||0,p.method,p.payment_source||"Counter",p.tax_amount||0,p.incentive_amount||0];
 const pays=d.payments.filter(p=>inRange(p.paid_on));
 switch(key){
  case "all-membership": return {cols:memberCols,rows:ms.map(memberRow)};
  case "freeze": return {cols:[...memberCols,"Freeze start","Freeze end","Frozen days"],
    rows:ms.filter(m=>m.status==="Frozen"||m.frozen_days>0).map(m=>[...memberRow(m),m.freeze_start||"",m.freeze_end||"",m.frozen_days||0])};
  case "irregular": return {cols:[...memberCols,"Last visit","Visits (30d)"],
    rows:ms.filter(m=>isActiveMember(m)&&(!lastVisit(m.id)||lastVisit(m.id)<addDays(t,-14)))
      .map(m=>[...memberRow(m),lastVisit(m.id)||"Never",d.attendance.filter(a=>a.member_id===m.id&&a.checkin_date>=addDays(t,-30)).length])};
  case "gift-days": return {cols:["Date","Member","Gift days","Note"],
    rows:d.events.filter(e=>e.event_type==="Gift days"&&inRange(String(e.created_at||"").slice(0,10)))
      .map(e=>[String(e.created_at||"").slice(0,10),memberName(e.member_id),
        (String(e.note||"").match(/^(\d+)/)||[])[1]||"",e.note||""])
      .concat(ms.filter(m=>m.gift_days>0).map(m=>["Total",m.name,m.gift_days,"Lifetime gift days"]))};
  case "pt-expiring": return {cols:memberCols,
    rows:ms.filter(m=>["PT","GroupX"].includes(m.category)&&daysLeft(m.expiry_date)!==null&&daysLeft(m.expiry_date)<=30).map(memberRow)};
  case "joined": return {cols:memberCols,rows:ms.filter(m=>inRange(m.join_date)).map(memberRow)};
  case "left": return {cols:["Date","Member","Event","Plan","Note"],
    rows:d.events.filter(e=>["Left","Deleted","Expired","Blocked"].includes(e.event_type)&&inRange(String(e.created_at||"").slice(0,10)))
      .map(e=>[String(e.created_at||"").slice(0,10),memberName(e.member_id),e.event_type,e.plan_name||"",e.note||""])
      .concat((S.ui.repFrom||S.ui.repTo)?[]:ms.filter(isExpired).map(m=>[m.expiry_date,m.name,"Expired (current)",planName(m),""]))};
  case "renewed": return {cols:["Date","Member","Plan","Start","Expiry","Amount ₹"],
    rows:d.events.filter(e=>["Renewed","Upgraded"].includes(e.event_type)&&inRange(String(e.created_at||"").slice(0,10)))
      .map(e=>[String(e.created_at||"").slice(0,10),memberName(e.member_id),e.plan_name||"",e.start_date||"",e.expiry_date||"",e.amount??""])};
  case "expired": return {cols:memberCols,rows:ms.filter(isExpired).map(memberRow)};
  case "referred": return {cols:[...memberCols,"Referred by"],
    rows:ms.filter(m=>m.referred_by_name||m.referred_by_member_id)
      .map(m=>[...memberRow(m),m.referred_by_name||memberName(m.referred_by_member_id)])};
  case "collection": return {cols:payCols,rows:pays.map(payRow),
    foot:"Total collected: "+money(collection(pays))};
  case "collection-pos": {const sales=d.posSales.filter(x=>inRange(String(x.created_at||"").slice(0,10)));
    return {cols:["Invoice","Date","Member","Subtotal ₹","Discount ₹","Total ₹","Method"],
     rows:sales.map(x=>[x.invoice_no,String(x.created_at||"").slice(0,10),x.member_id?memberName(x.member_id):"Walk-in",x.subtotal,x.discount,x.total,x.payment_method]),
     foot:"POS total: "+money(sumBy(sales,x=>x.total))};}
  case "collection-all": {const sales=d.posSales.filter(x=>inRange(String(x.created_at||"").slice(0,10)));
    return {cols:["Source","Count","Amount ₹"],
     rows:[["Membership collections",pays.length,collection(pays)],
           ["POS sales",sales.length,sumBy(sales,x=>x.total)],
           ["Total",pays.length+sales.length,collection(pays)+sumBy(sales,x=>x.total)]]};}
  case "today-events": return {cols:["Type","Name / Title","Detail"],
    rows:[...d.gymEvents.filter(e=>e.event_date===t).map(e=>["Gym event",e.title,(e.event_time||"")+" "+(e.location||"")]),
          ...ms.filter(m=>m.date_of_birth&&m.date_of_birth.slice(5)===t.slice(5)).map(m=>["Birthday",m.name,m.phone]),
          ...ms.filter(m=>m.join_date&&m.join_date.slice(5)===t.slice(5)&&m.join_date.slice(0,4)!==t.slice(0,4)).map(m=>["Anniversary",m.name,"Joined "+m.join_date]),
          ...ms.filter(m=>m.expiry_date===t).map(m=>["Expiring today",m.name,planName(m)]),
          ...d.leads.filter(l=>l.follow_up_date===t).map(l=>["Follow-up due",l.name,l.phone])]};
  case "sales-tracker": {const byStaff={};
    pays.forEach(p=>{const k=p.sold_by_staff_id?staffName(p.sold_by_staff_id):(p.recorded_by?"Staff (login)":"Counter");
      byStaff[k]=byStaff[k]||{n:0,amt:0,inc:0};byStaff[k].n++;byStaff[k].amt+=payNet(p);byStaff[k].inc+=Number(p.incentive_amount||0)});
    return {cols:["Sold by","Payments","Collection ₹","Incentive ₹"],
     rows:Object.entries(byStaff).map(([k,v])=>[k,v.n,v.amt,v.inc])};}
  case "incentive": return {cols:["Date","Member","Sold by","Paid ₹","Incentive ₹"],
    rows:pays.filter(p=>Number(p.incentive_amount||0)>0)
      .map(p=>[p.paid_on,memberName(p.member_id),p.sold_by_staff_id?staffName(p.sold_by_staff_id):"—",payNet(p),p.incentive_amount]),
    foot:"Set incentive % on a plan (Plans → Edit) and it is calculated on every payment/upgrade."};
  case "promotion-event": return {cols:["Date","Event","Location","Description"],
    rows:d.gymEvents.filter(e=>e.is_promotion&&inRange(e.event_date))
      .map(e=>[e.event_date,e.title,e.location||"",e.description||""])};
  case "plan": return {cols:["Plan","Category","Price ₹","Days","Members","Live members"],
    rows:d.plans.map(p=>[p.name,p.category||"Regular",p.price,p.duration,
      ms.filter(m=>m.plan_id===p.id).length,ms.filter(m=>m.plan_id===p.id&&isActiveMember(m)).length])
      .concat([...new Set(ms.filter(m=>!m.plan_id).map(m=>planName(m)))].map(n=>
        [n+" (imported text)","Regular","","",ms.filter(m=>!m.plan_id&&planName(m)===n).length,
         ms.filter(m=>!m.plan_id&&planName(m)===n&&isActiveMember(m)).length]))};
  case "batch": {const by={};ms.forEach(m=>{const k=m.batch||"No batch";by[k]=(by[k]||0)+1});
    return {cols:["Batch","Members"],rows:Object.entries(by).map(([k,v])=>[k,v]),
     foot:"Set a member's batch in Members → Edit."};}
  case "tax": return {cols:["Date","Member","Paid ₹","Tax ₹","Receipt"],
    rows:pays.filter(p=>Number(p.tax_amount||0)>0)
      .map(p=>[p.paid_on,memberName(p.member_id),payNet(p),p.tax_amount,p.receipt_no||""]),
    foot:"Total tax: "+money(sumBy(pays,p=>p.tax_amount))+" · Set tax % on a plan (Plans → Edit)."};
  case "trainer-pt": return {cols:["Trainer","Assigned members","PT members","Diet plans","Workout plans"],
    rows:d.staff.filter(x=>x.is_trainer).map(x=>[x.name,
      ms.filter(m=>m.trainer_id===x.id).length,
      ms.filter(m=>m.trainer_id===x.id&&m.category==="PT").length,
      d.dietPlans.filter(p=>p.trainer_id===x.id).length,
      d.workoutPlans.filter(p=>p.trainer_id===x.id).length])};
  case "expense": {const ex=d.expenses.filter(x=>inRange(x.expense_date));
    return {cols:["Date","Category","Amount ₹","Note"],rows:ex.map(x=>[x.expense_date,x.category||"",x.amount,x.note||""]),
     foot:"Total expense: "+money(sumBy(ex,x=>x.amount))};}
  case "due": return {cols:memberCols,rows:ms.filter(m=>pendingOf(m)>0).map(memberRow),
    foot:"Total due: "+money(totalPending())};
  case "profit-loss": {const months=[...Array(12)].map((_,i)=>{const dt=new Date();dt.setMonth(dt.getMonth()-(11-i));return dt.toISOString().slice(0,7)});
    return {cols:["Month","Membership ₹","POS ₹","Expenses ₹","Salary ₹","Net ₹"],
     rows:months.map(k=>{const mem=collection(d.payments.filter(p=>(p.paid_on||"").slice(0,7)===k));
       const pos=sumBy(d.posSales.filter(x=>String(x.created_at||"").slice(0,7)===k),x=>x.total);
       const exp=sumBy(d.expenses.filter(x=>(x.expense_date||"").slice(0,7)===k),x=>x.amount);
       const sal=sumBy(d.salaryPayments.filter(x=>(x.paid_on||"").slice(0,7)===k),x=>x.amount);
       return [k,mem,pos,exp,sal,mem+pos-exp-sal]})};}
  default: return {cols:memberCols,rows:ms.map(memberRow)};
 }
}
function pageReportsGGMS(){
 const key=S.ui.report,label=(REPORTS.find(r=>r[0]===key)||[])[1]||"Report";
 const {cols,rows:allRows,foot}=reportData(key);
 const q=(S.ui.repSearch||"").toLowerCase();
 const rows=q?allRows.filter(r=>r.join(" ").toLowerCase().includes(q)):allRows;
 const entries=S.ui.repEntries==="all"?rows.length:Number(S.ui.repEntries)||100;
 const shown=rows.slice(0,entries);
 S._reportExport={label,cols,rows,foot};
 const expenses=[...S.data.expenses].sort((a,b)=>String(b.expense_date).localeCompare(String(a.expense_date)));
 return head("Reports & Analytics","Every report is a real query over your gym data. Filter, then export Excel / PDF / Print.",
   isOwner()?addBtn("expense","Add Expense"):"")
 + `<div class="card smart-card"><div class="smart-head"><span class="smart-pill">Smart Filters</span>
    <span class="muted">${rows.length} of ${allRows.length} row(s)${S.ui.repFrom||S.ui.repTo?" · "+(S.ui.repFrom?fmtD(S.ui.repFrom):"…")+" → "+(S.ui.repTo?fmtD(S.ui.repTo):"…"):""}</span></div>
    <div class="smart-grid">
     <label class="smart-field grow"><span>Report</span>
      <select class="search" data-ggms-change="report">
       ${REPORTS.map(([v,l])=>`<option value="${v}" ${key===v?"selected":""}>${l}</option>`).join("")}</select></label>
     <label class="smart-field grow"><span>Search in report</span>
      <input class="search" id="repSearch" placeholder="Name, phone, plan…" value="${esc(S.ui.repSearch||"")}"></label>
     <label class="smart-field"><span>Date filter</span>
      <select class="search" data-date-preset="report">
       ${DATE_PRESETS.map(([v,l])=>`<option value="${v}" ${S.ui.repPreset===v?"selected":""}>${l}</option>`).join("")}</select></label>
     ${S.ui.repPreset==="custom"?`<label class="smart-field"><span>From</span><input type="date" class="search" data-ggms-change="repFrom" value="${esc(S.ui.repFrom)}"></label>
     <label class="smart-field"><span>To</span><input type="date" class="search" data-ggms-change="repTo" value="${esc(S.ui.repTo)}"></label>`:""}
     ${entriesSelect("repEntries",S.ui.repEntries)}
    </div>
    <div class="smart-foot">${exportBar("report")}
     <button class="btn small" data-ggms-clear-range>Clear filters</button></div></div>`
 + `<div class="card"><div class="card-head"><div><h2>${esc(label)}</h2><p>Showing ${shown.length} of ${rows.length} row(s) · export includes all filtered rows</p></div></div>
    ${reportTable(cols,shown)}${foot?`<p class="muted"><strong>${esc(foot)}</strong></p>`:""}</div>`
 + `<div class="card"><div class="card-head"><div><h2>Operating expenses</h2>
    <p>${expenses.length} entries · total ${money(sumBy(expenses,x=>x.amount))}</p></div>
    ${isOwner()?addBtn("expense","Add Expense"):""}</div>
    <div class="list">${expenses.slice(0,50).map(x=>item(esc(x.category)+" · "+money(x.amount),
      fmtD(x.expense_date)+" · "+esc(x.description)+(x.vendor?" · "+esc(x.vendor):"")+" · "+esc(x.payment_method||""),
      isOwner()?editBtn("expense",x.id)+delBtn("expense",x.id,x.category):"")).join("")||empty("No expenses recorded yet.")}</div></div>`;
}

/* ---------- Engagement: diet / workout / measurement ---------- */
const DIET_GUIDE_DEFAULT="FOOD GUIDE\n\nProtein first (every meal): dal, chana, soya, paneer, curd, milk, eggs, chicken, fish. Target roughly 1.6–2.2 g protein per kg bodyweight for muscle gain, 1.2–1.6 g for general fitness.\n\nSmart carbs: roti, rice, oats, poha, upma, banana, potato — portion by goal (less for weight loss, more around workouts for gain).\n\nVegetables & fibre: 2–3 servings daily (sabzi, salad, sprouts) for digestion and fullness.\n\nHealthy fats: mustard/olive oil in moderation, nuts, seeds, peanut butter.\n\nHydration: 2.5–3.5 litres water daily; more in summer / heavy training.\n\nAvoid: crash diets, skipping protein, sugary drinks, deep-fried snacks daily. Edit this text in Settings.";
const DIET_TIPS_DEFAULT="DIET TIPS\n\n1. Eat on time — 3 meals + 1–2 snacks, protein in each.\n2. Track portions for 2 weeks before judging a plan.\n3. Pre-workout (60–90 min): banana / oats / toast. Post-workout: protein + carbs within 2 hours.\n4. Sleep 7–8 hours — poor sleep increases hunger and slows recovery.\n5. Weigh weekly (same time), measure monthly; adjust calories by ±150–200 kcal only.\n6. One cheat meal a week is fine; a cheat weekend is not. Edit this text in Settings.";
const WORKOUT_GUIDE_DEFAULT="WORKOUT GUIDE\n\nWarm up 5–10 minutes (cycle/treadmill + mobility) before lifting.\n\nTrain each muscle group about 2x per week; beginners start full-body 3 days.\n\nForm before weight: full range, controlled tempo (2 sec up, 2–3 sec down).\n\nProgressive overload: add reps first, then small weight jumps, and log every session.\n\nRest 60–90 sec (isolation) to 2–3 min (heavy compounds).\n\nCool down + stretch 5 minutes. Edit this text in Settings.";
const WORKOUT_TIPS_DEFAULT="WORKOUT TIPS\n\n1. Log weights/reps — what gets measured improves.\n2. Rest each muscle ~48 hours before training it hard again.\n3. Increase reps before increasing weight.\n4. Sleep and protein decide recovery more than supplements.\n5. Sore ≠ effective; consistent progressive training is.\n6. Deload every 6–8 weeks if performance stalls. Edit this text in Settings.";
/* Default (sample) plan catalogue — seeded templates, labelled Default.
   Assigning or "Use this plan" copies the template into this gym's saved
   plans first, so assignments always reference real gym rows. */
const DEFAULT_DIET_PLANS=[
 {id:"def-diet-1",name:"Weight Loss — Vegetarian",diet_type:"Vegetarian",calories:1600,remark:"Sample plan · Default · Fast results, high protein, low oil",details:"Breakfast: oats + milk + banana. Mid-morning: sprouts chaat. Lunch: 2 roti, dal, sabzi, salad, curd. Evening: roasted chana + green tea. Dinner: paneer/soya sabzi + 1 roti + salad. Water 3L."},
 {id:"def-diet-2",name:"Weight Loss — Egg",diet_type:"Eggetarian",calories:1650,remark:"Sample plan · Default · Egg protein, controlled carbs",details:"Breakfast: 3 egg whites + 1 whole egg + 1 toast. Mid: fruit. Lunch: rice (1 cup), dal, sabzi, salad. Evening: whey/curd. Dinner: egg curry + 1 roti + salad."},
 {id:"def-diet-3",name:"Weight Loss — Non-Veg",diet_type:"Non-Vegetarian",calories:1700,remark:"Sample plan · Default · Lean chicken/fish based",details:"Breakfast: eggs + oats. Mid: buttermilk. Lunch: grilled chicken, rice, salad. Evening: sprouts. Dinner: fish/chicken + sabzi + 1 roti."},
 {id:"def-diet-4",name:"Weight Loss — Vegan",diet_type:"Vegan",calories:1550,remark:"Sample plan · Default · Plant protein focused",details:"Breakfast: soya milk oats + peanut butter. Mid: fruit + nuts. Lunch: chana/rajma, rice, salad. Evening: roasted makhana. Dinner: tofu/soya sabzi + roti + salad."},
 {id:"def-diet-5",name:"Muscle Gain — Vegetarian",diet_type:"Vegetarian",calories:2800,remark:"Sample plan · Default · Surplus + high protein",details:"Breakfast: paneer paratha + curd + banana shake. Mid: peanut butter sandwich. Lunch: rice, dal, paneer, sabzi. Pre-workout: banana + coffee. Post: whey/milk + dates. Dinner: soya curry + 3 roti + salad."},
 {id:"def-diet-6",name:"Muscle Gain — Egg",diet_type:"Eggetarian",calories:2900,remark:"Sample plan · Default · Egg + dairy protein",details:"Breakfast: 4 eggs + oats + milk. Mid: banana shake. Lunch: rice, dal, sabzi, curd. Post-workout: whey + banana. Dinner: egg curry + 3 roti."},
 {id:"def-diet-7",name:"Muscle Gain — Non-Veg",diet_type:"Non-Vegetarian",calories:3000,remark:"Sample plan · Default · Chicken/egg surplus plan",details:"Breakfast: eggs + oats + milk. Mid: chicken sandwich. Lunch: chicken, rice, dal, salad. Post: whey + banana. Dinner: fish/chicken + roti + sabzi."},
 {id:"def-diet-8",name:"Muscle Gain — Vegan",diet_type:"Vegan",calories:2750,remark:"Sample plan · Default · Soya/tofu surplus",details:"Breakfast: tofu scramble + toast + soya milk. Mid: peanut butter banana shake. Lunch: soya chunks curry, rice, dal. Post: plant protein + banana. Dinner: chana + roti + salad."},
 {id:"def-diet-9",name:"Pure Veg Muscle Diet (50–60 kg)",diet_type:"Vegetarian",calories:2400,remark:"Sample plan · Default · For 50–60 kg beginners",details:"Breakfast: milk + oats + banana. Mid: sprouts. Lunch: 3 roti, dal, paneer/soya, salad. Evening: curd + fruit. Dinner: 2 roti, sabzi, dal. Add 200 kcal if weight stalls 2 weeks."},
 {id:"def-diet-10",name:"Maintenance — Balanced Veg",diet_type:"Vegetarian",calories:2100,remark:"Sample plan · Default · Stay lean, stay strong",details:"Breakfast: poha/upma + curd. Lunch: roti, dal, sabzi, salad. Evening: fruit + roasted chana. Dinner: paneer/soya + roti + salad."},
 {id:"def-diet-11",name:"Maintenance — Non-Veg",diet_type:"Non-Vegetarian",calories:2200,remark:"Sample plan · Default · Balanced with chicken/egg",details:"Breakfast: eggs + toast. Lunch: chicken, rice, salad. Evening: curd/fruit. Dinner: dal, sabzi, 2 roti."},
 {id:"def-diet-12",name:"High Protein — Eggetarian",diet_type:"Eggetarian",calories:2300,remark:"Sample plan · Default · Protein-first recomp",details:"Breakfast: 4 eggs + oats. Mid: whey/curd. Lunch: dal, paneer, rice, salad. Evening: sprouts. Dinner: egg bhurji + 2 roti + salad."}];
const DEFAULT_WORKOUT_PLANS=[
 {id:"def-wo-1",name:"Beginner Workout Plan (3 Days/Week)",days_per_week:3,remark:"Sample plan · Default · Most important for beginners — form is priority, then weight",details:"Day 1 Full body: squat, bench press, lat pulldown, shoulder press, plank. Day 2: deadlift (light), incline DB press, seated row, leg press, curls. Day 3: repeat Day 1 with small progress. 3 sets x 10–12 reps."},
 {id:"def-wo-2",name:"Lean / Muscle Gain Plan (5 Days Split)",days_per_week:5,remark:"Sample plan · Default · Progressive overload every week",details:"Mon Chest+Triceps, Tue Back+Biceps, Wed Legs, Thu Shoulders+Abs, Fri Arms+Weak points. 4 exercises/muscle, 3–4 sets, 8–12 reps, log weights."},
 {id:"def-wo-3",name:"General Fitness (Maintain Body)",days_per_week:4,remark:"Sample plan · Default · Form is more important than weight",details:"Upper/Lower x2. Compounds first, 3 sets x 10 reps, 20 min cardio finisher twice a week, core twice a week."},
 {id:"def-wo-4",name:"Weight Loss",days_per_week:5,remark:"Sample plan · Default · Strength + conditioning",details:"3 days full-body strength, 2 days intervals (cycle/treadmill 30 min), daily 8–10k steps. Keep protein high to protect muscle."},
 {id:"def-wo-5",name:"Weight Gain",days_per_week:4,remark:"Sample plan · Default · Heavy compounds + surplus diet",details:"Push/Pull/Legs/Upper. Squat, bench, deadlift, overhead press heavy 4x6–8, accessories 3x10. Minimal cardio, eat in surplus."},
 {id:"def-wo-6",name:"Stay Active",days_per_week:3,remark:"Sample plan · Default · Light, sustainable routine",details:"Full-body machines + mobility + 20 min walk/cycle. Ideal for busy schedules and returning members."},
 {id:"def-wo-7",name:"Muscle Gain (6 Days PPL)",days_per_week:6,remark:"Sample plan · Default · Push/Pull/Legs x2 for advanced members",details:"Push: bench, incline, shoulder press, lateral raise, triceps. Pull: deadlift/row, pulldown, face pull, curls. Legs: squat, leg press, RDL, calf. Repeat with variation."},
 {id:"def-wo-8",name:"Strength Basics (4 Days)",days_per_week:4,remark:"Sample plan · Default · Squat/Bench/Deadlift/OHP focus",details:"Day1 Squat, Day2 Bench, Day3 Deadlift, Day4 OHP + accessories. Main lift 5x5 progressive, accessories 3x10."}];
function assignForm(kind,templates,defaults){
 const savedOpts=templates.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("");
 const defOpts=(defaults||[]).map(t=>`<option value="default:${t.id}">★ Default · ${esc(t.name)}</option>`).join("");
 const members=(isOwner()?liveMembers():liveMembers().filter(m=>m.trainer_id===myStaff()?.id));
 return `<div class="card"><div class="card-head"><div><h2>New Assignment</h2>
  <p>${isOwner()?"Assign to any member.":"You can assign to members assigned to you as trainer."} ★ Default plans are copied into your saved plans when assigned.</p></div></div>
  <form id="assign${kind}Form" class="form-grid">
   <label class="field"><span>Member *</span><select name="member_id" required>
    <option value="">— Select member —</option>
    ${members.map(m=>`<option value="${m.id}">${esc(m.name)} · ${esc(m.phone)}</option>`).join("")}</select></label>
   <label class="field"><span>${kind} plan *</span><select name="template_id" required>
    <option value="">— Select ${kind.toLowerCase()} plan —</option>
    ${savedOpts?`<optgroup label="Saved Plans">${savedOpts}</optgroup>`:""}
    ${defOpts?`<optgroup label="Default Plans">${defOpts}</optgroup>`:""}</select></label>
   <label class="field"><span>Start date</span><input type="date" name="starts_on" value="${today()}"></label>
   <label class="field"><span>End date</span><input type="date" name="ends_on"></label>
   <div class="form-actions"><button type="button" class="btn" data-ggms-tab="engTab:${kind==="Diet"?"diet":"workout"}">Cancel</button>
   <button class="btn primary" type="submit">Assign ${kind==="Diet"?"Diet":"Exercise"}</button></div>
  </form></div>`;
}
function assignTable(kind,rows){
 const isDiet=kind==="diet";
 const list=[...rows].reverse().filter(x=>match(memberName(x.member_id),
   S.data.members.find(m=>m.id===x.member_id)?.phone,x.title,x.diet_type));
 if(!list.length)return empty("No "+kind+" assignments yet. Use New Assignment above.");
 return `<div class="ggms-table-wrap"><table class="ggms-table assign-table"><thead><tr>
  <th>#</th><th>Member</th><th>Phone</th><th>${isDiet?"Diet":"Workout"}</th>${isDiet?"<th>Diet Type</th>":""}<th>Date</th><th>Actions</th></tr></thead>
  <tbody>${list.map((x,i)=>{const m=S.data.members.find(mm=>mm.id===x.member_id);
   return `<tr><td>${i+1}</td><td><strong>${esc(memberName(x.member_id))}</strong></td>
   <td>${m?.phone?`<a href="tel:${esc(m.phone)}">${esc(m.phone)}</a>`:"—"}</td>
   <td>${esc(x.title)}</td>${isDiet?`<td>${esc(x.diet_type||"—")}</td>`:""}
   <td>${fmtD(x.starts_on)}${x.ends_on?" – "+fmtD(x.ends_on):""}</td>
   <td><div class="item-actions"><button class="btn small" data-assign-view="${kind}:${x.id}">View</button>
   ${editBtn(kind,x.id)}${delBtn(kind,x.id,x.title)}</div></td></tr>`}).join("")}</tbody></table></div>`;
}
function planBand(kind){
 const d=S.data,gym=esc(d.settings.gym_name||S.gym?.name||"Your gym");
 if(kind==="diet")return `<div class="plan-band band-diet"><div>
   <h2>Diet Plan Adv</h2><p>View, edit, or remove saved diet plans created from the planner.</p></div>
   <div class="row"><span class="gym-pill">${gym}</span>
   <button class="btn small band-btn" data-ggms-guide="food">Food Guide</button>
   <button class="btn small band-btn" data-ggms-guide="diettips">Tips</button></div></div>`;
 return `<div class="plan-band band-workout"><div>
   <h2>Workout Plan Adv</h2><p>View, edit, or remove saved weekly exercise plans.</p></div>
   <div class="row"><span class="gym-pill">${gym}</span>
   <button class="btn small band-btn" data-plan-view="workout:default">Default Plans (${DEFAULT_WORKOUT_PLANS.length})</button>
   <button class="btn small band-btn" data-ggms-guide="workout">Workout Guide</button>
   <button class="btn small band-btn" data-ggms-guide="workouttips">Tips</button></div></div>`;
}
function pageEngagement(){
 const tab=S.ui.engTab,d=S.data;
 const tabs=ggmsTabs("engTab",[["diet","Diet Plan Adv"],["assign-diet","Assign Diet"],
  ["workout","Workout Plan Adv"],["assign-workout","Assign Workout"],
  ["measurement","Measurement Adv"],["photos","Progress Photos"],["old","Old"]]);
 let body="";
 if(tab==="diet"){
  const view=S.ui.dietView||"saved";
  const source=view==="default"?DEFAULT_DIET_PLANS:d.dietTemplates;
  const types=[["All","All Plans","plate-all"],["Vegan","Vegan","plate-vegan"],
   ["Vegetarian","Vegetarian","plate-veg"],["Non-Vegetarian","Non-Veg","plate-nonveg"],
   ["Eggetarian","Eggetarian","plate-egg"]];
  const list=source.filter(x=>S.ui.dietType==="All"||x.diet_type===S.ui.dietType)
    .filter(x=>match(x.name,x.diet_type,x.remark));
  body=planBand("diet")+`<div class="card">
   <div class="plan-counts">
    <button class="btn ${view==="saved"?"primary":""}" data-plan-view="diet:saved">Saved Plans <span class="count-badge">${d.dietTemplates.length}</span></button>
    <button class="btn ${view==="default"?"primary":""}" data-plan-view="diet:default">Default Plans <span class="count-badge">${DEFAULT_DIET_PLANS.length}</span></button>
    <span class="spacer"></span>${addBtn("dietTemplate","Add Diet Plan")}</div>
   <div class="filter-plates">${types.map(([v,l,cls])=>
    `<button class="filter-plate ${cls} ${S.ui.dietType===v?"active":""}" data-ggms-diet-type="${v}">
     <small>${l}</small><strong>${v==="All"?source.length:source.filter(x=>x.diet_type===v).length}</strong></button>`).join("")}</div>
   ${searchBox("Search diet plans…")}
   ${list.length?`<div class="ggms-table-wrap" style="margin-top:12px"><table class="ggms-table plan-table">
    <thead><tr><th>Diet Plan</th><th>Assigned Gyms</th><th>Type</th><th>Remark</th><th>Actions</th></tr></thead>
    <tbody>${list.map(x=>{const assigned=d.dietPlans.filter(a=>a.template_id===x.id).length;
     return `<tr><td><strong>${esc(x.name)}</strong>${x.calories?`<small>${x.calories} kcal/day</small>`:""}
      ${view==="default"?'<small><span class="pill grey">Default / Sample plan</span></small>':""}</td>
     <td>${view==="default"?"Sample plan · Visible in assign":esc(d.settings.gym_name||"This gym")+" · Visible in assign"+(assigned?`<small>Assigned ${assigned} time(s)</small>`:"")}</td>
     <td><span class="pill type-${esc(String(x.diet_type).toLowerCase().replace(/[^a-z]/g,""))}">${esc(x.diet_type)}</span></td>
     <td class="remark-cell">${esc(x.remark||"—")}</td>
     <td><div class="item-actions">
      <button class="btn small" data-plan-detail="diet:${view}:${x.id}">View</button>
      ${view==="default"
        ?`<button class="btn small" data-use-default="diet:${x.id}">Use this plan</button>
          <button class="btn small primary" data-assign-default="diet:${x.id}">Assign</button>`
        :`${editBtn("dietTemplate",x.id)}${delBtn("dietTemplate",x.id,x.name)}
          <button class="btn small primary" data-ggms-tab="engTab:assign-diet">Assign</button>`}
     </div></td></tr>`}).join("")}</tbody></table></div>`
    :empty(view==="default"?"No default plans match this filter.":"No saved diet plans yet. Use a Default Plan above or tap Add Diet Plan.")}
   </div>`;
 }else if(tab==="assign-diet"){
  body=`<div class="plan-band band-diet"><div><h2>Assign Diet Plan</h2><p>Assign diet plans to gym members.</p></div></div>`
   +assignForm("Diet",d.dietTemplates,DEFAULT_DIET_PLANS)
   +`<div class="card"><div class="card-head"><div><h2>Assignments <span class="count-badge">${d.dietPlans.length}</span></h2></div>${searchBox("Search assignments…")}</div>
     ${assignTable("diet",d.dietPlans)}</div>`;
 }else if(tab==="workout"){
  const view=S.ui.workoutView||"saved";
  const source=view==="default"?DEFAULT_WORKOUT_PLANS:d.workoutTemplates;
  const list=source.filter(x=>match(x.name,x.remark));
  body=planBand("workout")+`<div class="card">
   <div class="plan-counts">
    <button class="btn ${view==="saved"?"primary":""}" data-plan-view="workout:saved">Saved Plans <span class="count-badge">${d.workoutTemplates.length}</span></button>
    <button class="btn ${view==="default"?"primary":""}" data-plan-view="workout:default">Default Plans <span class="count-badge">${DEFAULT_WORKOUT_PLANS.length}</span></button>
    <span class="spacer"></span>${addBtn("workoutTemplate","Add Workout Plan")}</div>
   ${searchBox("Search workout plans…")}
   ${list.length?`<div class="ggms-table-wrap" style="margin-top:12px"><table class="ggms-table plan-table">
    <thead><tr><th>Workout Plan</th><th>Assigned Gyms</th><th>Days</th><th>Remark</th><th>Actions</th></tr></thead>
    <tbody>${list.map(x=>{const assigned=d.workoutPlans.filter(a=>a.template_id===x.id).length;
     return `<tr><td><strong>${esc(x.name)}</strong>
      ${view==="default"?'<small><span class="pill grey">Default / Sample plan</span></small>':""}</td>
     <td>${view==="default"?"Sample plan · Visible in assign":esc(d.settings.gym_name||"This gym")+" · Visible in assign"+(assigned?`<small>Assigned ${assigned} time(s)</small>`:"")}</td>
     <td>${x.days_per_week?`<span class="pill">${x.days_per_week} Days</span>`:"—"}</td>
     <td class="remark-cell">${esc(x.remark||"—")}</td>
     <td><div class="item-actions">
      <button class="btn small" data-plan-detail="workout:${view}:${x.id}">View</button>
      ${view==="default"
        ?`<button class="btn small" data-use-default="workout:${x.id}">Use this plan</button>
          <button class="btn small primary" data-assign-default="workout:${x.id}">Assign</button>`
        :`${editBtn("workoutTemplate",x.id)}${delBtn("workoutTemplate",x.id,x.name)}
          <button class="btn small primary" data-ggms-tab="engTab:assign-workout">Assign</button>`}
     </div></td></tr>`}).join("")}</tbody></table></div>`
    :empty(view==="default"?"No default plans match your search.":"No saved workout plans yet. Use a Default Plan above or tap Add Workout Plan.")}
   </div>`;
 }else if(tab==="assign-workout"){
  body=`<div class="plan-band band-workout"><div><h2>Assign Workout Plan</h2><p>Assign workout exercises to gym members.</p></div></div>`
   +assignForm("Workout",d.workoutTemplates,DEFAULT_WORKOUT_PLANS)
   +`<div class="card"><div class="card-head"><div><h2>Assignments <span class="count-badge">${d.workoutPlans.length}</span></h2></div>${searchBox("Search table…")}</div>
     ${assignTable("workout",d.workoutPlans)}</div>`;
 }else if(tab==="measurement"){
  const byMember={};d.bodyMeasurements.forEach(x=>{(byMember[x.member_id]=byMember[x.member_id]||[]).push(x)});
  const ids=Object.keys(byMember).filter(id=>match(memberName(id)));
  body=`<div class="plan-band band-measure"><div><h2>Measurement Adv</h2>
    <p>View, inspect, and remove saved measurement logs by member.</p></div></div>
   <div class="card"><div class="card-head"><div><h2>Saved Measurements <span class="count-badge">${ids.length} members</span></h2>
    <p>${d.bodyMeasurements.length} log(s) total</p></div>
    <div class="row">${searchBox("Search member…")}${addBtn("measurement","Add Measurement")}</div></div>
    ${ids.length?ids.map(id=>`<h3 style="margin:14px 0 8px">${esc(memberName(id))}</h3><div class="list">
      ${[...byMember[id]].sort((a,b)=>String(b.measured_on).localeCompare(String(a.measured_on)))
        .map(x=>item(fmtD(x.measured_on),
         [x.weight_kg?x.weight_kg+" kg":"",x.height_cm?x.height_cm+" cm":"",
          x.weight_kg&&x.height_cm?"BMI "+(x.weight_kg/Math.pow(x.height_cm/100,2)).toFixed(1):"",
          x.body_fat_pct?x.body_fat_pct+"% fat":"",x.chest_cm?"Chest "+x.chest_cm:"",
          x.waist_cm?"Waist "+x.waist_cm:"",x.hips_cm?"Hips "+x.hips_cm:"",
          x.biceps_cm?"Biceps "+x.biceps_cm:"",x.thighs_cm?"Thighs "+x.thighs_cm:"",
          x.notes?esc(x.notes):""].filter(Boolean).join(" · "),
         `${editBtn("measurement",x.id)}${delBtn("measurement",x.id,"measurement")}`)).join("")}</div>`).join("")
     :empty("No measurement logs found for this gym.")}</div>`;
 }else if(tab==="photos"){
  body=`<div class="card"><div class="card-head"><div><h2>Progress Photos</h2><p>${d.progressPhotos.length} photo(s)</p></div>
    ${addBtn("progressPhoto","Add Progress Photo")}</div>
    <div class="ggms-photos">${[...d.progressPhotos].reverse().map(x=>`<figure>
      <img src="${esc(x.photo_url)}" alt=""><figcaption>${esc(memberName(x.member_id))} · ${esc(x.photo_type)} · ${fmtD(x.taken_on)}
      <br>${delBtn("progressPhoto",x.id,"photo")}</figcaption></figure>`).join("")||empty("No progress photos yet.")}</div></div>`;
 }else{ /* Old: Diet Plan / Measurement / Workout Plan legacy views, same live data */
  const old=S.ui.oldTab||"diet";
  const sub=ggmsTabs("oldTab",[["diet","Diet Plan"],["measurement","Measurement"],["workout","Workout Plan"]]);
  let inner="";
  if(old==="diet")inner=`<h3>Diet assignments (${d.dietPlans.length})</h3>${assignTable("diet",d.dietPlans)}
   <p class="muted">Saved diet templates: ${d.dietTemplates.length} · <button class="btn small" data-ggms-tab="engTab:diet">Open Diet Plan Adv</button></p>`;
  else if(old==="measurement")inner=`<h3>Measurements (${d.bodyMeasurements.length})</h3><div class="list">
   ${[...d.bodyMeasurements].reverse().map(x=>item(esc(memberName(x.member_id)),fmtD(x.measured_on)+(x.weight_kg?" · "+x.weight_kg+" kg":"")+(x.waist_cm?" · Waist "+x.waist_cm:""),
     `${editBtn("measurement",x.id)}${delBtn("measurement",x.id,"measurement")}`)).join("")||empty("No measurement logs found for this gym.")}</div>
   <p class="muted"><button class="btn small" data-ggms-tab="engTab:measurement">Open Measurement Adv</button></p>`;
  else inner=`<h3>Workout assignments (${d.workoutPlans.length})</h3>${assignTable("workout",d.workoutPlans)}
   <p class="muted">Saved workout templates: ${d.workoutTemplates.length} · <button class="btn small" data-ggms-tab="engTab:workout">Open Workout Plan Adv</button></p>`;
  body=`<div class="card"><div class="card-head"><div><h2>Old</h2>
    <p>Legacy Diet / Measurement / Workout views over the same live data — nothing is stored twice.</p></div></div>
    ${sub}${inner}</div>`;
 }
 return head("Engagement","Diet plans, workout plans, measurements and progress photos.", "")+tabs+body;
}

/* ---------- Classes & booking hub ---------- */
function pageClassesGGMS(){
 const d=S.data,tab=S.ui.classTab;
 if(S.role==="member"){
  const m=myMember();
  const cards=d.classes.filter(c=>c.is_active!==false).sort((a,b)=>a.weekday-b.weekday||String(a.starts_at).localeCompare(String(b.starts_at)));
  const mine=d.bookings.filter(b=>b.member_id===m?.id).sort((a,b)=>String(b.booking_date).localeCompare(String(a.booking_date)));
  return head("Classes & Booking","Book your spot. Capacity is checked when you book.")
   +`<div class="card"><div class="card-head"><div><h2>Booking Calendar — next classes</h2><p>${cards.length} classes</p></div></div>
     <div class="list">${cards.map(c=>{const dates=nextClassDates(c);
       const actions=dates.map(dt=>{const b=d.bookings.find(x=>x.class_id===c.id&&x.member_id===m?.id&&x.booking_date===dt&&x.status==="Booked");
        const count=d.bookings.filter(x=>x.class_id===c.id&&x.booking_date===dt&&x.status==="Booked").length;
        return b?`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel ${fmtD(dt)}</button>`
          :`<button class="btn primary small" data-book="${c.id}" data-date="${dt}">Book ${fmtD(dt)}${c.capacity?` (${count}/${c.capacity})`:""}</button>`}).join("");
       return item(esc(c.name),`${DAYS[c.weekday]} · ${String(c.starts_at||"").slice(0,5)}${c.ends_at?"–"+String(c.ends_at).slice(0,5):""}${c.category?" · "+esc(c.category):""}${c.trainer_id?" · "+esc(staffName(c.trainer_id)):""}${c.description?"<br>"+esc(c.description):""}`,actions)}).join("")
       ||empty("No classes scheduled yet. Ask the gym to add classes.")}</div></div>
     <div class="card"><div class="card-head"><div><h2>My bookings</h2></div></div>
     <div class="list">${mine.map(b=>{const c=d.classes.find(x=>x.id===b.class_id);
       return item(esc(c?.name||"Class"),fmtD(b.booking_date)+" · "+esc(b.status),
        b.status==="Booked"&&b.booking_date>=today()?`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel</button>`:"")}).join("")
       ||empty("No bookings yet.")}</div></div>`;
 }
 let body="";
 if(tab==="category"){
  body=`<div class="card"><div class="card-head"><div><h2>Scheduling Category</h2><p>${d.classCategories.length} categories</p></div>
    ${hasPerm("classes")?addBtn("classCategory","Add Category"):""}</div>
    <div class="list">${d.classCategories.map(c=>item(esc(c.name),
      `${esc(c.description||"")} · ${d.classes.filter(x=>x.category===c.name).length} class(es)`,
      `${editBtn("classCategory",c.id)}${delBtn("classCategory",c.id,c.name)}`)).join("")
      ||empty("No scheduling categories yet (e.g. Yoga, Zumba, CrossFit, PT).")}</div></div>`;
 }else if(tab==="plan"||tab==="manage"){
  const cards=[...d.classes].sort((a,b)=>a.weekday-b.weekday||String(a.starts_at).localeCompare(String(b.starts_at)));
  body=`<div class="card"><div class="card-head"><div><h2>${tab==="plan"?"Scheduling Plan — weekly timetable":"Manage Class"}</h2>
    <p>${cards.length} classes</p></div>${hasPerm("classes")?addBtn("class","Add Class"):""}</div>
    <div class="list">${cards.map(c=>item(esc(c.name),
      `${DAYS[c.weekday]} · ${String(c.starts_at||"").slice(0,5)}${c.ends_at?"–"+String(c.ends_at).slice(0,5):""}
       ${c.category?" · "+esc(c.category):""}${c.trainer_id?" · "+esc(staffName(c.trainer_id)):""}
       ${c.capacity?" · Capacity "+c.capacity:""} · Booked today ${d.bookings.filter(b=>b.class_id===c.id&&b.booking_date===today()&&b.status==="Booked").length}
       ${c.is_active===false?" · Inactive":""}${c.is_public?" · On website":""}`,
      `${hasPerm("classes")?editBtn("class",c.id):""}${delBtn("class",c.id,c.name)}`)).join("")
      ||empty("No classes yet. Add a scheduling category, then add classes.")}</div></div>`;
 }else if(tab==="calendar"){
  const days=[...Array(14)].map((_,i)=>addDays(today(),i));
  body=`<div class="card"><div class="card-head"><div><h2>Booking Calendar — next 14 days</h2></div></div>
   ${days.map(dt=>{const wd=new Date(dt+"T00:00:00").getDay();
     const cs=d.classes.filter(c=>c.is_active!==false&&Number(c.weekday)===wd);
     if(!cs.length)return "";
     return `<h3 style="margin:14px 0 8px">${fmtD(dt)} · ${DAYS[wd]}</h3><div class="list">
      ${cs.map(c=>{const booked=d.bookings.filter(b=>b.class_id===c.id&&b.booking_date===dt&&b.status==="Booked");
        return item(esc(c.name),`${String(c.starts_at||"").slice(0,5)} · Booked ${booked.length}${c.capacity?"/"+c.capacity:""}${booked.length?"<br>"+booked.map(b=>esc(memberName(b.member_id))).join(", "):""}`,
         hasPerm("classes")?`<button class="btn small" data-ggms-book-for="${c.id}" data-date="${dt}">Book member</button>`:"")}).join("")}</div>`}).join("")
     ||empty("No classes in the next 14 days.")}</div>`;
 }else if(tab==="booking"){
  const rows=[...d.bookings].sort((a,b)=>String(b.booking_date).localeCompare(String(a.booking_date)))
    .filter(b=>match(memberName(b.member_id),d.classes.find(c=>c.id===b.class_id)?.name,b.status));
  body=`<div class="card"><div class="card-head"><div><h2>Manage Booking</h2><p>${rows.length} bookings</p></div>
    ${searchBox("Search member / class…")}</div>
    <div class="list">${rows.slice(0,100).map(b=>{const c=d.classes.find(x=>x.id===b.class_id);
      return item(esc(memberName(b.member_id)),`${esc(c?.name||"Class")} · ${fmtD(b.booking_date)} · ${esc(b.status)}`,
       b.status==="Booked"?`<button class="btn small danger" data-cancel-booking="${b.id}">Cancel booking</button>`
        :`<button class="btn small" data-ggms-rebook="${b.id}">Re-book</button>`)}).join("")
      ||empty("No bookings yet. Members book from their Classes page, or use Booking Calendar → Book member.")}</div></div>`;
 }else{ /* report */
  const rows=d.classes.map(c=>[c.name,c.category||"",DAYS[c.weekday],
    d.bookings.filter(b=>b.class_id===c.id&&b.status==="Booked").length,
    d.bookings.filter(b=>b.class_id===c.id&&b.status==="Cancelled").length,c.capacity||""]);
  body=`<div class="card"><div class="card-head"><div><h2>Booking Report</h2></div>
    <button class="btn small primary" data-ggms-export-bookings>⬇ CSV export</button></div>
    ${reportTable(["Class","Category","Day","Booked","Cancelled","Capacity"],rows,"No classes yet.")}</div>`;
 }
 return head("Classes & Booking","Scheduling categories, weekly plan, bookings and reports.",
   hasPerm("classes")?addBtn("class","Add Class"):"")
  + ggmsTabs("classTab",[["category","Scheduling Category"],["plan","Scheduling Plan"],
     ["manage","Manage Class"],["calendar","Booking Calendar"],["booking","Manage Booking"],
     ["report","Booking Report"]]) + body;
}

/* ---------- General: inventory / QR / offers / feedback / events ---------- */
function qrBlock(value,label){
 try{if(typeof qrcode==="undefined")throw 0;const q=qrcode(0,"M");q.addData(value);q.make();
  return q.createSvgTag({cellSize:6,margin:8,scalable:true})}
 catch(e){return `<div class="qr-fallback">${esc(label)}<small>QR library offline</small></div>`}
}
function pageGeneral(){
 const d=S.data,tab=S.ui.generalTab,g=d.settings;
 let body="";
 if(tab==="inventory"){
  const inv=S.ui.invTab;
  const sub=ggmsTabs("invTab",[["product","Manage Product"],["purchase","Manage Purchase"],
    ["sale","Manage Sale"],["reports","Reports"]]);
  if(inv==="product"){
   body=sub+`<div class="card"><div class="card-head"><div><h2>Manage Product</h2><p>${d.inventoryItems.length} products</p></div>
     <div class="row">${isOwner()?addBtn("inventory","Add Product"):""}<button class="btn" data-nav="store">Open POS</button></div></div>
     <div class="list">${d.inventoryItems.map(p=>item(esc(p.name),
       `${esc(p.category||"")} · SKU ${esc(p.sku||"—")} · Stock ${p.stock_qty} · Buy ${money(p.purchase_price)} · Sell ${money(p.selling_price)}${Number(p.stock_qty)<=Number(p.low_stock_at||0)?" · ⚠ Low stock":""}${p.is_active===false?" · Inactive":""}`,
       `${isOwner()?editBtn("inventory",p.id):""}${delBtn("inventory",p.id,p.name)}`)).join("")
       ||empty("No products yet.")}</div></div>`;
  }else if(inv==="purchase"){
   body=sub+`<div class="card"><div class="card-head"><div><h2>Manage Purchase</h2>
     <p>Stock-in entries. Recording a purchase increases product stock automatically.</p></div>
     ${addBtn("purchase","Add Purchase")}</div>
     <div class="list">${[...d.inventoryPurchases].reverse().map(x=>{const it=d.inventoryItems.find(i=>i.id===x.item_id);
       return item(esc(it?.name||"Product"),`${fmtD(x.purchased_on)} · Qty ${x.quantity} × ${money(x.unit_cost)} = ${money(x.total)}${x.supplier?" · "+esc(x.supplier):""}${x.note?"<br>"+esc(x.note):""}`,
        delBtn("purchase",x.id,"purchase"))}).join("")||empty("No purchases recorded yet.")}</div></div>`;
  }else if(inv==="sale"){
   body=sub+`<div class="card"><div class="card-head"><div><h2>Manage Sale</h2><p>${d.posSales.length} bills</p></div>
     <button class="btn primary" data-nav="store">New sale (POS)</button></div>
     <div class="list">${[...d.posSales].reverse().slice(0,100).map(x=>item(esc(x.invoice_no),
       `${String(x.created_at||"").slice(0,10)} · ${x.member_id?esc(memberName(x.member_id)):"Walk-in"} · ${money(x.total)} · ${esc(x.payment_method||"")}<br>
        ${d.posSaleItems.filter(i=>i.sale_id===x.id).map(i=>esc(i.item_name)+" ×"+i.quantity).join(", ")}`)).join("")
       ||empty("No sales yet.")}</div></div>`;
  }else{
   const stockValue=sumBy(d.inventoryItems,p=>Number(p.stock_qty||0)*Number(p.purchase_price||0));
   const purchTotal=sumBy(d.inventoryPurchases,x=>x.total);
   const salesTotal=sumBy(d.posSales,x=>x.total);
   body=sub+`<div class="stats">${stat("Stock value (cost)",money(stockValue),"Current inventory","lime")}
     ${stat("Purchases total",money(purchTotal),d.inventoryPurchases.length+" entries")}
     ${stat("Sales total",money(salesTotal),d.posSales.length+" bills")}
     ${stat("Low stock",d.inventoryItems.filter(p=>Number(p.stock_qty)<=Number(p.low_stock_at||0)).length,"Need reorder","orange")}</div>
     <div class="card"><div class="card-head"><div><h2>Inventory Report</h2></div>
     <button class="btn small primary" data-ggms-export-inventory>⬇ CSV export</button></div>
     ${reportTable(["Product","Category","Stock","Buy ₹","Sell ₹","Stock value ₹"],
       d.inventoryItems.map(p=>[p.name,p.category||"",p.stock_qty,p.purchase_price,p.selling_price,
         Number(p.stock_qty||0)*Number(p.purchase_price||0)]),"No products yet.")}</div>`;
  }
 }else if(tab==="attendance-qr"){
  const token=g.attendance_token||"";
  body=`<div class="plan-band band-qr"><div><h2>Attendance QR Code</h2>
    <p>This QR is for attendance marking inside the app. Members log in with their username and password first, then scan/enter this code to mark attendance for the selected gym.</p></div>
    <div class="row"><button class="btn small band-btn" data-ggms-print-qr="attendance">Print QR</button>
    <span class="gym-pill">Attendance Use Only</span></div></div>
   <div class="card qr-card">
    <p class="qr-gym"><strong>${esc(g.gym_name||"")}</strong><small>${esc(S.gym?.code||"")}</small></p>
    <div class="qr-layout">
     <div><div class="qr-box" id="attendanceQrBox">${token?qrBlock(token,token):empty("Token not generated yet.")}</div>
      <p class="muted" style="text-align:center">Scan this code from the gym app to mark attendance for ${esc(g.gym_name||"your gym")}.</p></div>
     <div><h3>Usage Instructions</h3>
      <p class="muted">Use these instructions on the printed sheet or near the reception counter so members can mark attendance without staff assistance.</p>
      <ol class="usage-steps">
       <li><strong>Log In To The App</strong><span>Open the gym app and log in using the username and password shared by the gym.</span></li>
       <li><strong>Open Attendance Scanner</strong><span>Go to My Attendance / QR inside the app.</span></li>
       <li><strong>Scan This QR</strong><span>Scan the printed code, or type the token below if the camera is unavailable.</span></li>
       <li><strong>Attendance Marked</strong><span>Once the scan is accepted, attendance will be marked for the member in the selected gym. Scanning again checks out.</span></li>
      </ol>
      <p class="print-tip">Print tip: use a white background, place the QR at a comfortable eye level, and do not laminate it with heavy glare. Members should scan from close range for the fastest check-in.</p>
     </div>
    </div>
    <p class="token-field">Attendance Token: <code>${esc(token||"—")}</code>
    ${isOwner()&&!token?'<button class="btn small primary" data-ggms-gen-token>Generate token</button>':""}</p>
   </div>
   <div class="card"><h2>What This QR Does</h2><div class="list">
    ${item("Attendance Scan Only","This QR contains the gym attendance token used by the app. It is not meant for browser opening. Members should scan it only from the attendance scanner or token field inside the app.")}
    ${item("Login Requirement","Before scanning, the user must log in to the app using the username and password provided by the gym staff.")}
    ${item("Best Placement","Keep this QR near the entrance, front desk, or attendance station so members can scan it immediately after entering the gym.")}
   </div></div>`;
 }else if(tab==="gym-qr"){
  const url=location.origin+"/app/";
  body=`<div class="plan-band band-qr"><div><h2>Gym QR Code</h2>
    <p>Share/print this QR so members and enquiries open the ${esc(g.gym_name||"your gym")} app login. Gym ID: <b>${esc(S.gym?.code||"")}</b></p></div>
    <div class="row"><button class="btn small band-btn" data-ggms-print-qr="gym">Print QR</button>
    <span class="gym-pill">App Login</span></div></div>
   <div class="card qr-card">
    <p class="qr-gym"><strong>${esc(g.gym_name||"")}</strong><small>Gym ID: ${esc(S.gym?.code||"")}</small></p>
    <div class="qr-layout">
     <div><div class="qr-box" id="gymQrBox">${qrBlock(url,url)}</div>
      <p class="muted" style="text-align:center">Scan to open the gym app login.<br>${esc(url)}</p></div>
     <div><h3>Usage Instructions</h3>
      <ol class="usage-steps">
       <li><strong>Scan This QR</strong><span>Point the phone camera at the code.</span></li>
       <li><strong>Open The App</strong><span>The gym management app login opens in the browser; it can be installed from there.</span></li>
       <li><strong>Log In</strong><span>Enter Gym ID <b>${esc(S.gym?.code||"")}</b> with the username and password given by the gym.</span></li>
       <li><strong>Mark Attendance</strong><span>For check-in, use the separate Attendance QR at the entrance.</span></li>
      </ol>
      <p class="print-tip">Print tip: place near reception / trial desk so new enquiries can open the app instantly.</p>
     </div>
    </div>
   </div>
   <div class="card"><h2>What This QR Does</h2><div class="list">
    ${item("Opens App Login","This QR opens the gym app login page. It does not mark attendance by itself.")}
    ${item("Login Requirement","Members and staff log in with the Gym ID, username and password provided by the gym.")}
    ${item("Best Placement","Reception, trial desk, notice board and member welcome messages.")}
   </div></div>`;
 }else if(tab==="offers"){
  const all=d.offersGallery.filter(x=>match(x.name,x.item_type,x.description));
  const n=S.ui.offerEntries==="all"?all.length:Number(S.ui.offerEntries)||10;
  const rows=all.slice(0,n);
  body=`<div class="card"><div class="card-head"><div><h2>Offer/Gallery Image</h2>
    <p>${d.offersGallery.length} image(s) · showing ${rows.length} of ${all.length}</p></div>
    ${addBtn("offer","Add Offer/Gallery Image")}</div>
    <div class="smart-grid" style="margin-bottom:12px">
     <label class="smart-field grow"><span>Search</span>${searchBox("Search offers…")}</label>
     ${entriesSelect("offerEntries",S.ui.offerEntries)}</div>
    ${rows.length?`<div class="ggms-table-wrap"><table class="ggms-table plan-table">
     <thead><tr><th>Image</th><th>Image Name</th><th>Type</th><th>Assigned Gym</th><th>Action</th></tr></thead>
     <tbody>${rows.map(x=>`<tr>
      <td>${x.image_url?`<img class="offer-thumb" src="${esc(x.image_url)}" alt="">`:`<span class="offer-thumb fallback">${esc((x.name||"?")[0])}</span>`}</td>
      <td><strong>${esc(x.name)}</strong>${x.description?`<small>${esc(x.description)}</small>`:""}</td>
      <td><span class="pill">${esc(x.item_type)}</span></td>
      <td>${esc(g.gym_name||S.gym?.name||"This gym")}</td>
      <td><div class="item-actions">${editBtn("offer",x.id)}${delBtn("offer",x.id,x.name)}</div></td></tr>`).join("")}
     </tbody></table></div>
     <p class="muted">Showing 1 to ${rows.length} of ${all.length} entries</p>`
     :empty("No offers/gallery images yet. Tap Add Offer/Gallery Image.")}</div>`;
 }else if(tab==="feedback"){
  const all=[...d.feedback].reverse().filter(x=>match(x.name,x.mobile,x.email,x.message));
  const n=S.ui.feedbackEntries==="all"?all.length:Number(S.ui.feedbackEntries)||10;
  const rows=all.slice(0,n);
  body=`<div class="card"><div class="card-head"><div><h2>Feedback</h2>
    <p>${d.feedback.length} feedback entr(ies) · showing ${rows.length} of ${all.length}</p></div>
    ${addBtn("feedback","Add Feedback")}</div>
    <div class="smart-grid" style="margin-bottom:12px">
     <label class="smart-field grow"><span>Search</span>${searchBox("Search feedback…")}</label>
     ${entriesSelect("feedbackEntries",S.ui.feedbackEntries)}</div>
    ${rows.length?`<div class="ggms-table-wrap"><table class="ggms-table plan-table">
     <thead><tr><th>Name</th><th>Mobile</th><th>Email</th><th>Feedback</th><th>Assigned Gym</th><th>Action</th></tr></thead>
     <tbody>${rows.map(x=>`<tr><td><strong>${esc(x.name)}</strong><small>${String(x.created_at||"").slice(0,10)} · ${esc(x.status||"New")}</small></td>
      <td>${x.mobile?`<a href="tel:${esc(x.mobile)}">${esc(x.mobile)}</a>`:"—"}</td>
      <td>${esc(x.email||"—")}</td><td class="remark-cell">${esc(x.message)}</td>
      <td>${esc(g.gym_name||S.gym?.name||"This gym")}</td>
      <td><div class="item-actions">${editBtn("feedback",x.id)}${delBtn("feedback",x.id,"feedback")}</div></td></tr>`).join("")}
     </tbody></table></div>
     <p class="muted">Showing 1 to ${rows.length} of ${all.length} entries</p>`
     :empty("No data available in table. Members can submit feedback from their profile page.")}</div>`;
 }else{ /* events */
  const upcoming=[...d.gymEvents].sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date)));
  body=`<div class="card"><div class="card-head"><div><h2>Manage Events</h2><p>${upcoming.length} event(s)</p></div>
    ${addBtn("gymEvent","Add Event")}</div>
    <div class="list">${upcoming.map(e=>item(esc(e.title),
      `${fmtD(e.event_date)}${e.event_time?" · "+esc(e.event_time):""}${e.location?" · "+esc(e.location):""}${e.description?"<br>"+esc(e.description):""}`,
      `${editBtn("gymEvent",e.id)}${delBtn("gymEvent",e.id,e.title)}`,
      e.is_promotion?'<span class="pill">Promotion</span>':"")).join("")
      ||empty("No events yet. Add competitions, workshops or promotion events.")}</div></div>`;
 }
 return head("General","Inventory, QR codes, offers/gallery, feedback and events.","")
  + ggmsTabs("generalTab",[["inventory","Inventory Management"],["events","Events Management"],
     ["attendance-qr","Attendance QR Code"],["gym-qr","Gym QR Code"],
     ["offers","Offers/Gallery"],["feedback","Manage Feedback"]]) + body;
}


/* ---------- My Profile (every role) ---------- */
function pageMyProfile(){
 const p=S.profile||{},m=S.role==="member"?myMember():null,st=S.role==="staff"?myStaff():null;
 const rec=m||st||{};
 const name=rec.name||p.full_name||S.username||"";
 const phone=rec.phone||p.phone||"";
 const email=rec.email||p.contact_email||"";
 const photo=rec.photo_url||p.photo_url||"";
 const dob=rec.date_of_birth||p.date_of_birth||"";
 const gender=rec.gender||p.gender||"";
 const address=rec.address||p.address||"";
 const emName=rec.emergency_name||p.emergency_name||"";
 const emPhone=rec.emergency_phone||p.emergency_phone||"";
 const roleLabel={super_admin:"Super Admin",owner:"Owner",staff:"Staff",member:"Member"}[S.role]||S.role;
 let readOnly="";
 if(m){
  readOnly=`<div class="card"><div class="card-head"><div><h2>My membership (read-only)</h2>
   <p>Plan, fees and dates are managed by the gym. Contact the front desk for changes.</p></div></div>
   <div class="stats">${stat("Plan",esc(planName(m)),esc(m.category||"Regular"),"lime")}
   ${stat("Expiry",fmtD(m.expiry_date),daysLeft(m.expiry_date)!==null?Math.max(0,daysLeft(m.expiry_date))+" days left":"")}
   ${stat("Pending dues",money(pendingOf(m)),pendingOf(m)?"Please contact front desk":"No outstanding dues","orange")}
   ${stat("Visits this month",S.data.attendance.filter(a=>a.member_id===m.id&&a.checkin_date.slice(0,7)===today().slice(0,7)).length,"Your attendance")}</div>
   <div class="row"><button class="btn" data-nav="attendance">My Attendance / QR</button>
   <button class="btn" data-nav="classes">Book a class</button>
   <button class="btn" data-nav="training">My Training</button></div></div>`;
 }else if(S.role==="member"){
  readOnly=`<div class="card">${empty("Your login is not linked to a member record yet. Ask the gym owner to link it — your plan, dues and attendance will then show here. You can still edit your basic details below.")}</div>`;
 }
 if(st){
  const att=S.data.staffAttendance.filter(x=>x.staff_id===st.id);
  readOnly=`<div class="card"><div class="card-head"><div><h2>My work (read-only)</h2>
   <p>Role, salary, permissions and attendance are managed by the owner.</p></div></div>
   <div class="stats">${stat("Role",esc(st.role||"Staff"),esc(st.specialty||""),"lime")}
   ${stat("Attendance this month",att.filter(x=>x.attendance_date.slice(0,7)===today().slice(0,7)).length,"Days present")}
   ${stat("Assigned members",assignedMembers(st.id).length,"Trainer members")}
   ${stat("Half / absent",salaryCalc(st).half+" / "+salaryCalc(st).absent,"This month","orange")}</div>
   ${hasPerm("can_view_salary")&&st.salary?`<p class="muted">Monthly salary: <b>${money(st.salary)}</b> · payable this month approx. <b>${money(salaryCalc(st).net)}</b> after half/absent deduction.</p>`:""}
   </div>`;
 }
 return head("My Profile",roleLabel+" profile · edit your own basic details. Username: "+esc(S.username||"—")
   +(S.gym?.code?" · Gym ID: "+esc(S.gym.code):""))
 + `<div class="hero-card"><div class="row" style="align-items:center">
    ${memberAvatar({name,photo_url:photo},72)}
    <div><span class="pill">${esc(roleLabel.toUpperCase())}</span><h2>${esc(name||"Your name")}</h2>
    <p>${esc(phone)}${email?" · "+esc(email):""}</p></div></div></div>`
 + readOnly
 + `<div class="card"><div class="card-head"><div><h2>Edit my details</h2>
    <p>Name, photo, phone, email, address, date of birth, gender and emergency contact.</p></div></div>
   <form id="myProfileForm" class="form-grid">
    <label class="field"><span>Full name *</span><input name="name" required maxlength="90" value="${esc(name)}"></label>
    <label class="field"><span>Phone *</span><input name="phone" type="tel" required maxlength="20" value="${esc(phone)}"></label>
    <label class="field"><span>Email</span><input name="contact_email" type="email" maxlength="120" value="${esc(email)}" placeholder="you@example.com"></label>
    <label class="field"><span>Date of birth</span><input name="date_of_birth" type="date" value="${esc(dob)}"></label>
    <label class="field"><span>Gender</span><select name="gender">
      <option value="">Prefer not to say</option>
      ${["Female","Male","Other"].map(g=>`<option ${gender===g?"selected":""}>${g}</option>`).join("")}</select></label>
    <label class="field"><span>Emergency contact name</span><input name="emergency_name" maxlength="90" value="${esc(emName)}"></label>
    <label class="field"><span>Emergency contact phone</span><input name="emergency_phone" type="tel" maxlength="20" value="${esc(emPhone)}"></label>
    <label class="field wide"><span>Address</span><textarea name="address" rows="2" maxlength="300">${esc(address)}</textarea></label>
    <label class="field wide"><span>Profile photo</span><input name="photo_file" type="file" accept="image/*">
     <small class="muted">Optional · stored compressed in your profile (initials shown if no photo).</small></label>
    <div class="form-actions"><button class="btn primary" type="submit">Save my profile</button></div>
   </form></div>
   <div class="card"><div class="card-head"><div><h2>Change username</h2>
    <p>Current username: <b>${esc(S.username||"—")}</b> · Gym ID: <b>${esc(S.gym?.code||"")}</b></p></div></div>
   <form id="changeUsernameForm" class="form-grid">
    <label class="field"><span>New username</span><input name="username" required minlength="3" maxlength="64" autocomplete="username" value="${esc(S.username||"")}"></label>
    <label class="field"><span>Current password</span><input name="current_password" type="password" required autocomplete="current-password"></label>
    <div class="form-actions"><button class="btn primary" type="submit">Change my username</button></div>
   </form></div>
   <div class="card"><div class="card-head"><div><h2>Change password</h2></div></div>
   <form id="changeOwnPasswordForm" class="form-grid">
    <label class="field"><span>Current password</span><input name="current_password" type="password" required autocomplete="current-password"></label>
    <label class="field"><span>New password</span><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
    <div class="form-actions"><button class="btn primary" type="submit">Change my password</button></div>
   </form></div>`
 + (S.role==="member"?`<div class="card"><div class="card-head"><div><h2>Send feedback to the gym</h2></div></div>
   <form id="memberFeedbackForm" class="form-grid">
    <label class="field wide"><span>Your feedback</span><textarea name="message" rows="3" required maxlength="2000" placeholder="Tell the gym what you liked or what to improve…"></textarea></label>
    <div class="form-actions"><button class="btn primary" type="submit">Send feedback</button></div>
   </form></div>`:"");
}

/* ---------- Attendance extras: Add / Date-wise / View ---------- */
function attendanceExtras(){
 const d=S.data,attTab=S.ui.attTab||"all";
 const date=attTab==="today"?today():(S.ui.attDate||today());
 const dayList=d.attendance.filter(a=>a.checkin_date===date)
   .sort((a,b)=>String(a.checked_in_at||"").localeCompare(String(b.checked_in_at||"")));
 const absent=liveMembers().filter(m=>isActiveMember(m)&&!dayList.find(a=>a.member_id===m.id));
 const addCard=`<div class="card"><div class="card-head"><div><h2>Add Attendance</h2>
   <p>Manual entry for any date (backdated allowed for owner/authorised staff).</p></div></div>
  <form id="addAttendanceForm" class="form-grid">
   <label class="field"><span>Member *</span><select name="member_id" required>
    <option value="">— Select member —</option>
    ${liveMembers().map(m=>`<option value="${m.id}">${esc(m.name)} · ${esc(m.phone)}</option>`).join("")}</select></label>
   <label class="field"><span>Date *</span><input type="date" name="checkin_date" required value="${today()}"></label>
   <label class="field"><span>Source</span><select name="source">
    <option>Manual</option><option>QR</option></select></label>
   <label class="check"><input type="checkbox" name="override"> Override expired/blocked</label>
   <div class="form-actions"><button class="btn primary" type="submit">Mark attendance</button></div>
  </form></div>`;
 const dateCard=`<div class="card"><div class="card-head"><div><h2>${attTab==="today"?"Today's Attendance":attTab==="view"?"View Attendance":"Date-wise Attendance"}</h2>
   <p>${dayList.length} present · ${absent.length} active members absent on ${fmtD(date)}</p></div>
   <div class="row"><input type="date" class="search" data-ggms-change="attDate" value="${esc(date)}" style="max-width:170px">
   <button class="btn small" data-export="attendance">⬇ View Attendance CSV</button></div></div>
   <div class="list">${dayList.map(a=>item(esc(memberName(a.member_id)),
     `${esc(a.source||"Manual")} · In ${a.checked_in_at?new Date(a.checked_in_at).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"}):"—"}
      ${a.checked_out_at?" · Out "+new Date(a.checked_out_at).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"}):" · Still in"}`,
     a.checked_out_at?"":`<button class="btn small" data-checkout="${a.id}">Check out</button>`)).join("")
     ||empty("No attendance recorded on this date.")}</div>
   ${absent.length?`<h3 style="margin:14px 0 8px">Absent active members (${absent.length})</h3>
    <p class="muted">${absent.slice(0,60).map(m=>esc(m.name)).join(", ")}${absent.length>60?"…":""}</p>`:""}
  </div>`;
 return ggmsTabs("attTab",[["all","All"],["add","Add Attendance"],["today","Today's Attendance"],
    ["date","Date-wise Attendance"],["view","View Attendance"]])
  + (attTab==="all"||attTab==="add"?addCard:"")
  + (attTab!=="add"?dateCard:"")
  + `<div class="card"><div class="card-head"><div><h2>QR codes</h2></div>
   <div class="row"><button class="btn" data-ggms-general="attendance-qr">Attendance QR Code</button>
   <button class="btn" data-ggms-general="gym-qr">Gym QR Code</button></div></div></div>`;
}

/* ---------- Settings extras: templates / tax / guides ---------- */
function settingsExtras(){
 const g=S.data.settings;
 const f=(n,l,v,type="text")=>`<label class="field"><span>${l}</span><input name="${n}" type="${type}" value="${esc(v??"")}"></label>`;
 const ta=(n,l,v,ph)=>`<label class="field wide"><span>${l}</span><textarea name="${n}" rows="3" placeholder="${esc(ph)}">${esc(v||"")}</textarea></label>`;
 return `<div class="card"><div class="card-head"><div><h2>Message templates, tax &amp; guides</h2>
   <p>Templates are used for WhatsApp/SMS reminder text. Auto-send needs an SMS/WhatsApp provider — messages are queued in the log and opened from your phone, never faked as sent.</p></div></div>
  <form id="ggmsSettingsForm" class="form-grid">
   ${f("tax_rate","Default tax / GST %",g.tax_rate??0,"number")}
   ${f("attendance_token","Attendance QR token (owner only)",g.attendance_token||"")}
   ${ta("whatsapp_template","WhatsApp reminder template",g.whatsapp_template,"Hi {name}, your membership expires on {expiry}. Please renew at {gym}.")}
   ${ta("sms_template","SMS reminder template",g.sms_template,"Hi {name}, your membership expires on {expiry}. - {gym}")}
   ${ta("food_guide","Diet Food Guide text",g.food_guide,DIET_GUIDE_DEFAULT)}
   ${ta("diet_tips","Diet Tips text",g.diet_tips,DIET_TIPS_DEFAULT)}
   ${ta("workout_guide","Workout Guide text",g.workout_guide,WORKOUT_GUIDE_DEFAULT)}
   ${ta("workout_tips","Workout Tips text",g.workout_tips,WORKOUT_TIPS_DEFAULT)}
   <div class="form-actions"><button class="btn primary" type="submit">Save templates &amp; guides</button></div>
  </form></div>`;
}

/* ---------- Global search ---------- */
function globalSearchResults(q){
 q=String(q||"").trim().toLowerCase();if(q.length<2)return "";
 const digits=q.replace(/\D/g,"");
 const hit=(name,phone)=>name.toLowerCase().includes(q)||(digits&&String(phone||"").replace(/\D/g,"").includes(digits));
 const ms=S.data.members.filter(m=>hit(m.name,m.phone)).slice(0,6);
 const ls=S.data.leads.filter(l=>hit(l.name,l.phone)).slice(0,4);
 const ss=S.data.staff.filter(x=>hit(x.name,x.phone)).slice(0,4);
 if(!ms.length&&!ls.length&&!ss.length)return `<div class="ggms-search-results">${empty("No match for “"+esc(q)+"”.")}</div>`;
 return `<div class="ggms-search-results">
  ${ms.map(m=>`<button data-member-detail="${m.id}">♙ ${esc(m.name)} · ${esc(m.phone)} · ${esc(planName(m))}</button>`).join("")}
  ${ls.map(l=>`<button data-ggms-goto="leads">✉ Enquiry · ${esc(l.name)} · ${esc(l.phone)}</button>`).join("")}
  ${ss.map(x=>`<button data-staff-detail="${x.id}">♟ Staff · ${esc(x.name)} · ${esc(x.phone||"")}</button>`).join("")}
 </div>`;
}



/* Dashboard plate -> exact filtered list (design10). Every plate count
   must match the list it opens. */
function openDashTarget(key){
 const t=today(),mStart=t.slice(0,8)+"01",yStart=t.slice(0,4)+"-01-01",wStart=addDays(t,-6);
 const goMembers=(preset,title,sort="expiry",tab="view")=>{S.ui.memberTab=tab;S.ui.memberPreset=preset;
  S.ui.memberTitle=title;S.ui.memberSort=sort;S.ui.memberPlan="";S.ui.memberGender="";S.ui.memberDue="";
  S.ui.memberDetails="";S.ui.memberShown=50;S.page="members";S.search="";render();window.scrollTo(0,0)};
 const goReport=(report,from,to,preset="custom")=>{S.ui.report=report;S.ui.repFrom=from;S.ui.repTo=to;
  S.ui.repPreset=preset;S.ui.repSearch="";S.page="ggmsreports";S.search="";render();window.scrollTo(0,0)};
 const goLeads=(tab,preset,title)=>{S.ui.leadTab=tab;S.ui.leadPreset=preset;S.ui.leadTitle=title;
  S.page="leads";S.search="";render();window.scrollTo(0,0)};
 const ranges={today:[t,t,"today"],week:[wStart,t,"custom"],month:[mStart,t,"month"],year:[yStart,t,"year"],all:["","","all"]};
 const [kind,per]=[key.replace(/-(today|week|month|year|all)$/,""),(key.match(/-(today|week|month|year|all)$/)||[])[1]];
 if(kind==="collection"&&per){const[f,to,pr]=ranges[per];return goReport("collection",f,to,pr)}
 if(kind==="expense"&&per){const[f,to,pr]=ranges[per];return goReport("expense",f,to,pr)}
 if(kind==="left"&&per){const[f,to,pr]=ranges[per];return goReport("left",f,to,pr)}
 if(kind==="joined"&&per)return goMembers(per==="all"?"all":"joined-"+per,
   {today:"Joined Today",week:"Joined This Week",month:"Joined This Month",year:"Joined This Year",all:"All Members (Total Joining)"}[per],"joined");
 if(kind==="leads"&&per){if(per==="week"){S.ui.leadFrom=wStart;S.ui.leadTo=t;return goLeads("view","custom","This Week's Enquiries")}
  S.ui.leadFrom="";S.ui.leadTo="";return goLeads("view",per,
   {today:"Today's Enquiries",month:"This Month's Enquiries",year:"This Year's Enquiries",all:"All Enquiries"}[per])}
 switch(key){
  case "members-all":return goMembers("all","All Members","name");
  case "members-live":return goMembers("all","Live Memberships","expiry","live");
  case "members-expired":return goMembers("all","Members Left / Expired","expiry","expired");
  case "members-due":return goMembers("due","Members With Due Amount","due");
  case "members-birthday":return goMembers("birthday-today","Birthday Today","name");
  case "members-anniversary":return goMembers("anniversary-today","Anniversary Today","name");
  case "members-irregular":return goMembers("irregular","Irregular Members","name");
  case "members-ptgroupx-live":return goMembers("ptgroupx-live","PT / GroupX Live Members","expiry");
  case "members-pt-exp-0-7":return goMembers("pt-exp-0-7","PT Expiring in 0–7 Days");
  case "members-frozen":return goMembers("frozen","Frozen Members","name");
  case "exp-0":return goMembers("exp-0-0","Expiring Today");
  case "exp-0-7":return goMembers("exp-0-7","Expiring in 0–7 Days (incl. today)");
  case "exp-1-7":return goMembers("exp-1-7","Expiring in 1–7 Days");
  case "exp-1-30":return goMembers("exp-1-30","Expiring in 1–30 Days");
  case "exp-1-3":return goMembers("exp-1-3","Expiring in 1–3 Days");
  case "exp-4-7":return goMembers("exp-4-7","Expiring in 4–7 Days");
  case "exp-8-30":return goMembers("exp-8-30","Expiring in 8–30 Days");
  case "leads-follow-today":return goLeads("today","all","");
  case "leads-delayed":return goLeads("delayed","all","");
  case "leads-fresh":return goLeads("fresh","all","");
  case "checkin-today":case "checkin-week":case "checkin-month":
   S.ui.attRange=key.replace("checkin-","");S.page="checkin";S.search="";render();window.scrollTo(0,0);return;
  case "staff-trainers":S.ui.staffFilter="trainers";S.page="staff";S.search="";render();window.scrollTo(0,0);return;
  case "staff-present":S.ui.staffFilter="present";S.page="staff";S.search="";render();window.scrollTo(0,0);return;
  case "events-all":S.ui.generalTab="events";S.page="general";render();window.scrollTo(0,0);return;
  case "renewed-all":return goReport("renewed","","","all");
  case "whatsapp-queue":S.ui.waTab="queue";S.page="whatsapp";render();window.scrollTo(0,0);return;
  default:S.page="overview";render();
 }
}

/* ---------- GGMS event handlers ---------- */
document.addEventListener("click",async e=>{
 const tab=e.target.closest("[data-ggms-tab]");
 if(tab){const [k,v]=tab.dataset.ggmsTab.split(":");S.ui[k]=v;if(k==="memberTab")S.ui.memberShown=50;render();return}
 if(e.target.closest("[data-dash-charts]")){S.ui.dashCharts=!S.ui.dashCharts;render();return}
 if(e.target.closest("[data-clear-att-range]")){S.ui.attRange="";render();return}
 if(e.target.closest("[data-clear-staff-filter]")){S.ui.staffFilter="";render();return}
 const dashNav=e.target.closest("[data-dash-nav]");
 if(dashNav){openDashTarget(dashNav.dataset.dashNav);return}
 const rep=e.target.closest("[data-ggms-report]");
 if(rep){S.ui.report=rep.dataset.ggmsReport;S.page="ggmsreports";render();return}
 if(e.target.closest("[data-ggms-clear-range]")){S.ui.repFrom="";S.ui.repTo="";S.ui.repPreset="all";S.ui.repSearch="";render();return}
 if(e.target.closest("[data-clear-member-filters]")){S.search="";S.ui.memberPlan="";S.ui.memberGender="";
  S.ui.memberPreset="all";S.ui.memberFrom="";S.ui.memberTo="";S.ui.memberDue="";S.ui.memberDetails="";S.ui.memberSort="name";S.ui.memberTitle="";S.ui.memberTab="view";
  S.ui.memberShown=Number(S.ui.memberEntries)||50;render();return}
 const smartExp=e.target.closest("[data-smart-export]");
 if(smartExp){const [kind,mode]=smartExp.dataset.smartExport.split(":");
  if(kind==="report"){const x=S._reportExport||{label:"Report",cols:[],rows:[]};
   if(mode==="excel")ggmsCSV(S.ui.report,x.cols,x.rows);
   else printTable(x.label,x.cols,x.rows,x.foot,mode)}
  else{const list=S._memberFiltered||S.data.members.filter(m=>!m.deleted_at);
   const cols=memberCols,rows=list.map(memberRow);
   if(mode==="excel")ggmsCSV("members",cols,rows);
   else printTable("View Members",cols,rows,"Total due: "+money(list.reduce((a,m)=>a+pendingOf(m),0)),mode)}
  return}
 if(e.target.closest("[data-ggms-export-report]")){
  const {cols,rows}=reportData(S.ui.report);ggmsCSV(S.ui.report,cols,rows);return}
 if(e.target.closest("[data-ggms-export-members]")){
  ggmsCSV("members",memberCols,(S._memberFiltered||S.data.members.filter(m=>!m.deleted_at)).map(memberRow));return}
 if(e.target.closest("[data-ggms-export-bookings]")){
  ggmsCSV("booking-report",["Class","Category","Day","Booked","Cancelled","Capacity"],
   S.data.classes.map(c=>[c.name,c.category||"",DAYS[c.weekday],
    S.data.bookings.filter(b=>b.class_id===c.id&&b.status==="Booked").length,
    S.data.bookings.filter(b=>b.class_id===c.id&&b.status==="Cancelled").length,c.capacity||""]));return}
 if(e.target.closest("[data-ggms-export-inventory]")){
  ggmsCSV("inventory",["Product","Category","Stock","Buy","Sell","Stock value"],
   S.data.inventoryItems.map(p=>[p.name,p.category||"",p.stock_qty,p.purchase_price,p.selling_price,
    Number(p.stock_qty||0)*Number(p.purchase_price||0)]));return}
 if(e.target.closest("[data-member-more]")){loadMoreMembers();return}
 const pv=e.target.closest("[data-plan-view]");
 if(pv){const [kind,view]=pv.dataset.planView.split(":");
  if(kind==="diet")S.ui.dietView=view;else S.ui.workoutView=view;render();return}
 const pd=e.target.closest("[data-plan-detail]");
 if(pd){const [kind,view,id]=pd.dataset.planDetail.split(":");
  const src=kind==="diet"?(view==="default"?DEFAULT_DIET_PLANS:S.data.dietTemplates)
                        :(view==="default"?DEFAULT_WORKOUT_PLANS:S.data.workoutTemplates);
  const x=src.find(t=>t.id===id);if(!x)return;
  showModal(x.name,`<p>${view==="default"?'<span class="pill grey">Default / Sample plan</span> ':""}
   ${kind==="diet"?esc(x.diet_type)+(x.calories?" · "+x.calories+" kcal/day":""):(x.days_per_week?x.days_per_week+" Days/week":"")}</p>
   ${x.remark?`<p class="muted">${esc(x.remark)}</p>`:""}
   <p style="white-space:pre-wrap;line-height:1.65">${esc(x.details||"No details written yet.")}</p>
   <div class="row">${view==="default"
     ?`<button class="btn" data-use-default="${kind}:${x.id}">Use this plan</button>
       <button class="btn primary" data-assign-default="${kind}:${x.id}">Assign to member</button>`
     :`<button class="btn primary" data-ggms-tab="engTab:assign-${kind}" onclick="closeModal()">Assign to member</button>`}</div>`);
  return}
 const av=e.target.closest("[data-assign-view]");
 if(av){const [kind,id]=av.dataset.assignView.split(":");
  const x=(kind==="diet"?S.data.dietPlans:S.data.workoutPlans).find(a=>a.id===id);if(!x)return;
  const m=S.data.members.find(mm=>mm.id===x.member_id);
  showModal(x.title,`<p><strong>${esc(memberName(x.member_id))}</strong>${m?.phone?" · "+esc(m.phone):""}</p>
   <p class="muted">${kind==="diet"?esc(x.diet_type||"")+(x.calories?" · "+x.calories+" kcal/day":""):(x.days_per_week?x.days_per_week+" days/week":"")}
   · ${fmtD(x.starts_on)}${x.ends_on?" – "+fmtD(x.ends_on):""}</p>
   <p style="white-space:pre-wrap;line-height:1.65">${esc(x.details||"No details written yet.")}</p>`);
  return}
 const ud=e.target.closest("[data-use-default],[data-assign-default]");
 if(ud){const isAssign=ud.hasAttribute("data-assign-default");
  const [kind,id]=(ud.dataset.useDefault||ud.dataset.assignDefault).split(":");
  const def=(kind==="diet"?DEFAULT_DIET_PLANS:DEFAULT_WORKOUT_PLANS).find(t=>t.id===id);if(!def)return;
  try{
   const existing=(kind==="diet"?S.data.dietTemplates:S.data.workoutTemplates).find(t=>t.name===def.name);
   if(!existing){
    if(kind==="diet")await insertRow("diet_templates",
      {name:def.name,diet_type:def.diet_type,calories:def.calories,details:def.details,remark:def.remark},"dietTemplates");
    else await insertRow("workout_templates",
      {name:def.name,days_per_week:def.days_per_week,details:def.details,remark:def.remark},"workoutTemplates");
   }
   closeModal();
   if(isAssign){S.ui.engTab=kind==="diet"?"assign-diet":"assign-workout";render();
    toast("Default plan copied to Saved Plans — pick the member and Assign ✓")}
   else{S.ui.engTab=kind;if(kind==="diet")S.ui.dietView="saved";else S.ui.workoutView="saved";render();
    toast(existing?"Already in your Saved Plans":"Default plan added to Saved Plans ✓")}
  }catch(err){alert(err.message)}
  return}
 const dt=e.target.closest("[data-ggms-diet-type]");
 if(dt){S.ui.dietType=dt.dataset.ggmsDietType;render();return}
 const guide=e.target.closest("[data-ggms-guide]");
 if(guide){const g=S.data.settings;
  const map={food:["Food Guide",g.food_guide||DIET_GUIDE_DEFAULT],
   diettips:["Diet Tips",g.diet_tips||DIET_TIPS_DEFAULT],
   workout:["Workout Guide",g.workout_guide||WORKOUT_GUIDE_DEFAULT],
   workouttips:["Workout Tips",g.workout_tips||WORKOUT_TIPS_DEFAULT]};
  const [title,text]=map[guide.dataset.ggmsGuide];
  showModal(title,`<p style="white-space:pre-wrap;line-height:1.6">${esc(text)}</p>
   ${isOwner()?'<p class="muted">Edit this text in Settings → Message templates, tax &amp; guides.</p>':""}`);return}
 const gen=e.target.closest("[data-ggms-general]");
 if(gen){S.ui.generalTab=gen.dataset.ggmsGeneral;S.page="general";render();return}
 const goto=e.target.closest("[data-ggms-goto]");
 if(goto){S.page=goto.dataset.ggmsGoto;render();return}
 try{
  const up=e.target.closest("[data-ggms-upgrade]");
  if(up){const m=S.data.members.find(x=>x.id===up.dataset.ggmsUpgrade);
   if(!S.data.plans.length)return alert("Create a plan first (Plans & Training → Add Plan), then upgrade.");
   showModal("Upgrade Plan — "+m.name,`<form id="upgradeForm" class="form-grid">
    <input type="hidden" name="member_id" value="${m.id}">
    <label class="field wide"><span>New plan *</span><select name="plan_id" required>
     ${S.data.plans.filter(p=>p.is_active!==false).map(p=>`<option value="${p.id}">${esc(p.name)} · ${esc(p.category||"Regular")} — ${money(p.price)} / ${p.duration}d</option>`).join("")}</select></label>
    <label class="field"><span>Amount paid today (₹)</span><input name="paid_amount" type="number" min="0" step="any" value="0"></label>
    <label class="field"><span>Method</span><select name="method"><option>Cash</option><option>UPI</option><option>Online</option><option>Card</option></select></label>
    <label class="field"><span>Gift days</span><input name="gift_days" type="number" min="0" value="0"></label>
    <p class="muted wide">Current expiry ${fmtD(m.expiry_date)}. New expiry extends from the later of today / current expiry, plus plan days and gift days. Due is recorded if paid less than plan price.</p>
    <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn primary" type="submit">Upgrade plan</button></div></form>`);return}
  const gift=e.target.closest("[data-ggms-gift]");
  if(gift){const m=S.data.members.find(x=>x.id===gift.dataset.ggmsGift);
   const days=prompt("Gift days for "+m.name+" (current expiry "+fmtD(m.expiry_date)+"):");
   if(!days)return;
   const {data,error}=await sb.rpc("gift_member_days",{p_member_id:m.id,p_days:Number(days),p_note:"Gifted from Members"});
   if(error)throw error;
   Object.assign(m,data);render();toast(days+" gift days added ✓");return}
  const block=e.target.closest("[data-ggms-block]");
  if(block){const m=S.data.members.find(x=>x.id===block.dataset.ggmsBlock);
   const reason=m.is_blocked?null:prompt("Reason for blocking "+m.name+" (optional):");
   if(!m.is_blocked&&reason===null)return;
   const {data,error}=await sb.rpc("set_member_blocked",{p_member_id:m.id,p_blocked:!m.is_blocked,p_reason:reason});
   if(error)throw error;
   Object.assign(m,data);render();toast(m.is_blocked?"Membership blocked":"Membership unblocked ✓");return}
  const restore=e.target.closest("[data-ggms-restore]");
  if(restore){const {data,error}=await sb.rpc("restore_member",{p_member_id:restore.dataset.ggmsRestore});
   if(error)throw error;
   const m=S.data.members.find(x=>x.id===restore.dataset.ggmsRestore);if(m)Object.assign(m,data);
   render();toast("Membership restored ✓");return}
  const thread=e.target.closest("[data-ggms-thread]");
  if(thread){const m=S.data.members.find(x=>x.id===thread.dataset.ggmsThread);
   const logs=S.data.communicationLog.filter(x=>x.member_id===m.id)
     .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
   showModal("Thread — "+m.name,`<div class="list" style="max-height:300px;overflow:auto">
     ${logs.map(x=>item(esc(x.channel),esc(x.note)+"<br>"+String(x.created_at||"").slice(0,10)
       +(x.next_follow_up?" · Next follow-up "+fmtD(x.next_follow_up):""))).join("")
       ||empty("No conversation notes yet.")}</div>
     <form id="threadForm" class="form-grid" style="margin-top:14px">
      <input type="hidden" name="member_id" value="${m.id}">
      <label class="field"><span>Channel</span><select name="channel">
       <option>Note</option><option>Call</option><option>WhatsApp</option><option>SMS</option><option>Visit</option></select></label>
      <label class="field"><span>Next follow-up</span><input type="date" name="next_follow_up"></label>
      <label class="field wide"><span>Note *</span><textarea name="note" rows="3" required placeholder="What was discussed?"></textarea></label>
      <div class="row"><a class="btn" href="tel:${esc(m.phone)}">Call</a>
       <a class="btn" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", this is "+(S.data.settings.gym_name||"your gym")+".")}">WhatsApp</a></div>
      <div class="form-actions"><button class="btn primary" type="submit">Add to thread</button></div>
     </form>`);return}
  const fu=e.target.closest("[data-ggms-followup]");
  if(fu){const l=S.data.leads.find(x=>x.id===fu.dataset.ggmsFollowup);
   const logs=S.data.communicationLog.filter(x=>x.lead_id===l.id)
     .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
   showModal("Follow-up — "+l.name,`<div class="list" style="max-height:240px;overflow:auto">
     ${logs.map(x=>item(esc(x.channel),esc(x.note)+"<br>"+String(x.created_at||"").slice(0,10))).join("")
       ||empty("No follow-up notes yet.")}</div>
     <form id="followupForm" class="form-grid" style="margin-top:14px">
      <input type="hidden" name="lead_id" value="${l.id}">
      <label class="field"><span>Channel</span><select name="channel">
       <option>Call</option><option>WhatsApp</option><option>SMS</option><option>Visit</option><option>Note</option></select></label>
      <label class="field"><span>Next follow-up date</span><input type="date" name="next_follow_up" value="${esc(l.follow_up_date||"")}"></label>
      <label class="field"><span>Status</span><select name="status">
       ${["New","Hot","Warm","Cold","Contacted","Trial booked","Converted","Lost","Uninterested"]
         .map(s=>`<option ${l.status===s?"selected":""}>${s}</option>`).join("")}</select></label>
      <label class="field"><span>Trial booking date</span><input type="date" name="booking_date" value="${esc(l.booking_date||"")}"></label>
      <label class="field wide"><span>Note *</span><textarea name="note" rows="3" required placeholder="Follow-up outcome…"></textarea></label>
      <div class="form-actions"><button class="btn primary" type="submit">Save follow-up</button></div>
     </form>`);return}
  const bf=e.target.closest("[data-ggms-book-for]");
  if(bf){const c=S.data.classes.find(x=>x.id===bf.dataset.ggmsBookFor);
   showModal("Book member — "+c.name+" · "+fmtD(bf.dataset.date),`<form id="bookForForm" class="form-grid">
    <input type="hidden" name="class_id" value="${c.id}">
    <input type="hidden" name="booking_date" value="${bf.dataset.date}">
    <label class="field wide"><span>Member *</span><select name="member_id" required>
     <option value="">— Select member —</option>
     ${liveMembers().map(m=>`<option value="${m.id}">${esc(m.name)} · ${esc(m.phone)}</option>`).join("")}</select></label>
    <div class="form-actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn primary" type="submit">Book</button></div></form>`);return}
  const rb=e.target.closest("[data-ggms-rebook]");
  if(rb){await updateRow("class_bookings",rb.dataset.ggmsRebook,{status:"Booked"},"bookings");
   render();toast("Booking restored ✓");return}
  if(e.target.closest("[data-ggms-gen-token]")){
   const {data,error}=await sb.rpc("ensure_attendance_token");if(error)throw error;
   S.data.settings.attendance_token=data;render();toast("Attendance token generated ✓");return}
  const pq=e.target.closest("[data-ggms-print-qr]");
  if(pq){const isAtt=pq.dataset.ggmsPrintQr==="attendance";
   const token=S.data.settings.attendance_token||"";
   const value=isAtt?token:location.origin+"/app/";
   downloadFile((isAtt?"attendance-qr":"gym-qr")+".html",
    `<html><head><meta charset=utf-8><title>QR</title></head><body style="font-family:Arial;text-align:center;padding:40px">
     <h1>${esc(S.data.settings.gym_name||"7DaysFitness")}</h1>
     <h2>${isAtt?"Attendance QR Code":"Gym QR Code"}</h2>
     <div style="width:320px;margin:20px auto">${qrBlock(value,value)}</div>
     <p>${isAtt?"Log in to the gym app → My Attendance / QR → enter this token:<br><b style='font-size:22px'>"+esc(token)+"</b>"
              :"Scan to open the gym app login.<br>Gym ID: <b>"+esc(S.gym?.code||"")+"</b><br>"+esc(value)}</p>
     <script>window.onload=()=>window.print()<\/script></body></html>`);
   toast("QR print file downloaded");return}
 }catch(err){alert(err.message)}
});
document.addEventListener("change",e=>{
 const dp=e.target.closest("[data-date-preset]");
 if(dp){S.ui.repPreset=dp.value;
  if(dp.value!=="custom"){const [f,t]=presetRange(dp.value);S.ui.repFrom=f;S.ui.repTo=t}
  render();return}
 const c=e.target.closest("[data-ggms-change]");
 if(c){S.ui[c.dataset.ggmsChange]=c.value;
  if(c.dataset.ggmsChange.startsWith("member"))S.ui.memberShown=S.ui.memberEntries==="all"?100000:Number(S.ui.memberEntries)||50;
  render()}
});
document.addEventListener("input",e=>{
 if(e.target.id==="repSearch"){S.ui.repSearch=e.target.value;const pos=e.target.selectionStart;
  render();const n=document.getElementById("repSearch");if(n){n.focus();n.setSelectionRange(pos,pos)}return}
 if(e.target.id==="globalSearch"||e.target.id==="globalSearchDash"){
  const box=$(e.target.id+"Results");if(box)box.innerHTML=globalSearchResults(e.target.value);
 }
});
document.addEventListener("submit",async e=>{
 const id=e.target.id;
 if(!["myProfileForm","assignDietForm","assignWorkoutForm","upgradeForm","threadForm",
      "followupForm","bookForForm","bulkEnquiryForm","addAttendanceForm",
      "ggmsSettingsForm","memberFeedbackForm","gymTokenForm"].includes(id))return;
 e.preventDefault();
 const v=Object.fromEntries(new FormData(e.target).entries());
 const btn=e.target.querySelector('[type="submit"]');
 if(btn){btn.disabled=true;btn.textContent="Saving…"}
 try{
  if(id==="myProfileForm"){
   const photo=await photoFromForm(e.target);
   const {data,error}=await sb.rpc("update_my_profile",{
    p_name:v.name,p_phone:v.phone,p_contact_email:v.contact_email||null,
    p_photo_url:photo||null,p_date_of_birth:v.date_of_birth||null,
    p_gender:v.gender||null,p_address:v.address||null,
    p_emergency_name:v.emergency_name||null,p_emergency_phone:v.emergency_phone||null});
   if(error)throw error;
   S.profile={...S.profile,...data};
   await loadAll(false);render();toast("Profile saved ✓");
  }else if(id==="assignDietForm"||id==="assignWorkoutForm"){
   const kind=id==="assignDietForm"?"diet":"workout";
   let templateId=v.template_id;
   if(String(templateId).startsWith("default:")){
    const defId=String(templateId).slice(8);
    const def=(kind==="diet"?DEFAULT_DIET_PLANS:DEFAULT_WORKOUT_PLANS).find(t=>t.id===defId);
    if(!def)throw new Error("Default plan not found.");
    let existing=(kind==="diet"?S.data.dietTemplates:S.data.workoutTemplates).find(t=>t.name===def.name);
    if(!existing){
     existing=kind==="diet"
      ?await insertRow("diet_templates",{name:def.name,diet_type:def.diet_type,calories:def.calories,details:def.details,remark:def.remark},"dietTemplates")
      :await insertRow("workout_templates",{name:def.name,days_per_week:def.days_per_week,details:def.details,remark:def.remark},"workoutTemplates");
    }
    templateId=existing.id;
   }
   const {error}=await sb.rpc("assign_"+kind+"_template",{
    p_template_id:templateId,p_member_id:v.member_id,
    p_starts_on:v.starts_on||null,p_ends_on:v.ends_on||null});
   if(error)throw error;
   await loadAll(false);render();toast(kind==="diet"?"Diet assigned ✓":"Workout assigned ✓");
  }else if(id==="upgradeForm"){
   const {error}=await sb.rpc("upgrade_member_plan",{
    p_member_id:v.member_id,p_plan_id:v.plan_id,
    p_paid_amount:Number(v.paid_amount||0),p_method:v.method||"Cash",
    p_gift_days:Number(v.gift_days||0)});
   if(error)throw error;
   closeModal();await loadAll(false);render();toast("Plan upgraded ✓");
  }else if(id==="threadForm"){
   await insertRow("communication_log",{member_id:v.member_id,channel:v.channel,
    note:v.note,next_follow_up:v.next_follow_up||null,created_by:S.user?.id},"communicationLog");
   closeModal();render();toast("Thread updated ✓");
  }else if(id==="followupForm"){
   await insertRow("communication_log",{lead_id:v.lead_id,channel:v.channel,
    note:v.note,next_follow_up:v.next_follow_up||null,created_by:S.user?.id},"communicationLog");
   await updateRow("leads",v.lead_id,{status:v.status,
    follow_up_date:v.next_follow_up||null,booking_date:v.booking_date||null},"leads");
   closeModal();render();toast("Follow-up saved ✓");
  }else if(id==="bookForForm"){
   const {error}=await sb.rpc("book_class_for_member",{
    p_class_id:v.class_id,p_member_id:v.member_id,p_date:v.booking_date});
   if(error)throw error;
   closeModal();await loadAll(false);render();toast("Class booked ✓");
  }else if(id==="bulkEnquiryForm"){
   const file=e.target.elements.csv_file.files?.[0];if(!file)throw new Error("Choose a CSV file.");
   const text=await file.text();
   const rows=parseCsvRows(text);
   if(rows.length<2)throw new Error("CSV needs a header row plus at least one enquiry.");
   const headers=rows[0].map(csvKey);
   const get=(row,names)=>csvGet(row,headers,names);
   const payload=rows.slice(1).filter(r=>r.join("").trim()).map(r=>({
    name:get(r,["name","fullname","membername"])||"",
    phone:get(r,["phone","mobile","mobilenumber","contact"])||"",
    email:get(r,["email"])||"",interest:get(r,["interest","goal","interestedin"])||"",
    category:get(r,["category"])||"",source:get(r,["source"])||"Bulk upload",
    follow_up_date:csvDate(get(r,["followupdate","followup","nextfollowup"]))||"",
    message:get(r,["message","notes","note"])||""}));
   const {data,error}=await sb.rpc("bulk_import_enquiries",{p_rows:payload});
   if(error)throw error;
   await loadAll(false);render();
   toast("Bulk upload done · added "+data.added+" · skipped "+data.skipped+" (duplicate/blank)");
  }else if(id==="addAttendanceForm"){
   const m=S.data.members.find(x=>x.id===v.member_id);
   const {error}=await sb.rpc("attendance_toggle",{p_member_id:v.member_id,
    p_source:v.source||"Manual",p_checkin_date:v.checkin_date,
    p_allow_override:!!e.target.elements.override.checked});
   if(error)throw error;
   await loadAll(false);render();toast("Attendance marked for "+(m?.name||"member")+" ✓");
  }else if(id==="ggmsSettingsForm"){
   const values={tax_rate:Number(v.tax_rate||0),
    attendance_token:v.attendance_token||null,
    whatsapp_template:v.whatsapp_template||null,sms_template:v.sms_template||null,
    food_guide:v.food_guide||null,diet_tips:v.diet_tips||null,
    workout_guide:v.workout_guide||null,workout_tips:v.workout_tips||null};
   S.data.settings=await saveSettings(values);
   render();toast("Templates & guides saved ✓");
  }else if(id==="memberFeedbackForm"){
   const m=myMember();
   await insertRow("feedback",{name:m?.name||S.profile?.full_name||S.username||"Member",
    mobile:m?.phone||S.profile?.phone||null,email:m?.email||S.profile?.contact_email||null,
    message:v.message,created_by:S.user?.id},"feedback");
   e.target.reset();toast("Feedback sent ✓ — thank you!");
  }else if(id==="gymTokenForm"){
   const {data,error}=await sb.rpc("checkin_with_gym_token",{p_token:v.token});
   if(error)throw error;
   await loadAll(false);render();
   toast(data.action==="checked_out"?"Checked out ✓":"Attendance marked ✓");
  }
 }catch(err){alert(err.message);if(btn){btn.disabled=false;btn.textContent="Save"}}
});

/* ---------- Wire GGMS pages into the app ---------- */
const _pageOverview=pageOverview,_pageCheckin=pageCheckin,_pageSettings=pageSettings,
      _pageTraining=pageTraining,_pageAttendance=pageAttendance,_pagePlans=pagePlans;
PAGES.overview=()=>{if(isOwner())return pageDashboardGGMS();
 let html=_pageOverview();
 if(S.role==="member"&&(S.data.gymEvents.length||S.data.offersGallery.length)){
  html+=`<div class="grid2"><div class="card"><div class="card-head"><div><h2>Upcoming events</h2></div></div>
   <div class="list">${S.data.gymEvents.filter(e=>e.event_date>=today()).slice(0,5)
     .map(e=>item(esc(e.title),fmtD(e.event_date)+(e.event_time?" · "+esc(e.event_time):"")+(e.location?" · "+esc(e.location):""))).join("")
     ||empty("No upcoming events.")}</div></div>
   <div class="card"><div class="card-head"><div><h2>Offers &amp; gallery</h2></div></div>
   <div class="ggms-photos">${S.data.offersGallery.slice(0,6)
     .map(x=>`<figure>${x.image_url?`<img src="${esc(x.image_url)}" alt="">`:""}<figcaption><strong>${esc(x.name)}</strong>${x.description?"<br>"+esc(x.description):""}</figcaption></figure>`).join("")
     ||empty("No offers right now.")}</div></div></div>`;
 }
 return html};
PAGES.members=pageMembersGGMS;
PAGES.leads=pageLeadsGGMS;
PAGES.ggmsreports=pageReportsGGMS;
PAGES.reports=pageReportsGGMS;
PAGES.engagement=pageEngagement;
PAGES.classes=pageClassesGGMS;
PAGES.general=pageGeneral;
PAGES.myprofile=pageMyProfile;
PAGES.staffprofile=pageMyProfile;
PAGES.profile=pageMyProfile;
PAGES.checkin=()=>_pageCheckin()+attendanceExtras();
PAGES.settings=()=>_pageSettings()+settingsExtras();
PAGES.plans=undefined;delete PAGES.plans;
PAGES.memberships=()=>_pagePlans()+`<div class="card"><div class="card-head">
 <div><h2>Training &amp; engagement</h2><p>Diet, workout, measurements and classes.</p></div>
 <div class="row"><button class="btn" data-ggms-tab="engTab:diet" onclick="S.page='engagement'">Diet Plans</button>
 <button class="btn" data-nav="engagement">Workout &amp; Measurement</button>
 <button class="btn" data-nav="classes">Classes &amp; Booking</button></div></div>
 <div class="stats">${stat("Diet plans",S.data.dietTemplates.length,"Templates · "+S.data.dietPlans.length+" assigned","lime")}
 ${stat("Workout plans",S.data.workoutTemplates.length,"Templates · "+S.data.workoutPlans.length+" assigned")}
 ${stat("Measurements",S.data.bodyMeasurements.length,"Logs recorded")}
 ${stat("Classes",S.data.classes.length,S.data.bookings.filter(b=>b.status==="Booked").length+" bookings")}</div></div>`;
PAGES.training=()=>{
 const m=myMember();
 let html=_pageTraining();
 if(m)html+=`<div class="card"><div class="card-head"><div><h2>My progress photos</h2>
   <p>Add Before / After / Progress photos. Only you and your gym can see them.</p></div>
   <button class="btn primary" data-add="progressPhoto" data-member="${m.id}">+ Add Progress Photo</button></div>
   <div class="ggms-photos">${S.data.progressPhotos.filter(x=>x.member_id===m.id).reverse()
     .map(x=>`<figure><img src="${esc(x.photo_url)}" alt=""><figcaption>${esc(x.photo_type)} · ${fmtD(x.taken_on)}</figcaption></figure>`).join("")
     ||empty("No progress photos yet.")}</div></div>
   <div class="card"><div class="row">
    <button class="btn" data-nav="classes">Book a class</button>
    <button class="btn" data-nav="attendance">My Attendance / QR</button>
    <button class="btn" data-nav="notices">Notices</button>
    <button class="btn" data-nav="myprofile">My Profile</button></div></div>`;
 return html;
};
PAGES.attendance=()=>{
 let html=_pageAttendance();
 const m=myMember();
 if(m)html+=`<div class="card"><div class="card-head"><div><h2>Gym Attendance QR</h2>
   <p>At the gym entrance, type the token printed under the Attendance QR code to check in / out.</p></div></div>
   <form id="gymTokenForm" class="form-grid">
    <label class="field"><span>Attendance token</span><input name="token" required placeholder="7DF-ATT-…" autocomplete="off"></label>
    <div class="form-actions"><button class="btn primary" type="submit">Mark attendance</button></div>
   </form></div>`;
 return html;
};



/* ---------- WhatsApp Automation Center ---------- */
const WA_TRIGGER_LABEL={welcome:"Welcome (new member)",birthday:"Birthday greeting",festival:"Festival greeting",notice_broadcast:"Notice broadcast",due_before:"Due reminder — before due date",due_on:"Due reminder — on due date",due_after:"Due reminder — after due date",expiry_before:"Expiry reminder — before expiry",expiry_after:"Expiry reminder — after expiry",enquiry_followup:"Enquiry follow-up",payment_receipt:"Payment receipt / thank-you"};
function waRender(body,m,extra={}){
 const gym=S.data.settings.gym_name||S.gym?.name||"7DaysFitness";
 const vars={name:m?.name||"Member",gym,due_amount:m?money(pendingOf(m)):"₹0",expiry_date:m?fmtD(m.expiry_date):"—",plan:m?planName(m):"—",amount:extra.amount||"₹0",notice:extra.notice||"Gym notice",festival:extra.festival||"the festival",date:fmtD(today())};
 return String(body||"").replace(/\{(\w+)\}/g,(x,k)=>vars[k]??x);
}
async function waFetchStatus(){
 if(!isOwner())return;
 try{S.data.waStatus=await invokeFn("whatsapp-send",{action:"connection_status"})}catch(e){S.data.waStatus={connected:false,error:e.message}}
}
function pageWhatsApp(){
 const d=S.data,msgs=d.waMessages||[],tab=S.ui.waTab||"queue";
 const cnt=st=>msgs.filter(m=>m.status===st).length;
 const st=d.waStatus,connected=!!(st&&(st.connected||st.is_connected||st.has_token));
 const sample=d.members.find(m=>pendingOf(m)>0)||d.members[0];
 const tabs=[["queue","Queue & Log"],["templates","Templates"],["rules","Rules"],["broadcast","Broadcast Notice"],["setup","Setup Guide"]]
  .map(([k,l])=>`<button class="btn small ${tab===k?"primary":""}" data-wa-tab="${k}">${l}</button>`).join("");
 let body="";
 if(tab==="templates"){
  body=`<div class="card"><div class="card-head"><div><h2>Message templates</h2><p>Variables: {name} {gym} {due_amount} {expiry_date} {plan} {amount} {notice} {festival}. Preview uses ${sample?esc(sample.name):"a member"}'s real data.</p></div></div>
  ${(d.waTemplates||[]).map(t=>`<form class="wa-template-form form-grid" data-id="${t.id}" style="border-top:1px solid #e5e0d2;padding:14px 0">
   <label class="field"><span>${esc(t.name)} · ${esc(t.key)}</span><input name="name" value="${esc(t.name)}"></label>
   <label class="field"><span>Meta template name (after approval)</span><input name="meta_template_name" value="${esc(t.meta_template_name||"")}" placeholder="e.g. due_reminder_v1"></label>
   <label class="field wide"><span>Message</span><textarea name="body" rows="3">${esc(t.body)}</textarea></label>
   <div class="wide" style="background:#e9f7df;border-radius:12px;padding:12px"><small>Preview</small><p style="white-space:pre-wrap;margin:6px 0 0">${esc(waRender(t.body,sample,{notice:"Gym band rahega Sunday ko",festival:"Diwali",amount:"₹1,000"}))}</p></div>
   <label class="check"><input type="checkbox" name="is_active" ${t.is_active?"checked":""}> <span>Active</span></label>
   <div class="form-actions"><button class="btn primary" type="submit" ${isOwner()?"":"disabled"}>Save template</button></div></form>`).join("")||empty("No templates yet — owner login se kholo, defaults seed ho jayenge.")}</div>`;
 }else if(tab==="rules"){
  body=`<div class="card"><div class="card-head"><div><h2>Automation rules</h2><p>Roz subah 10 baje (IST) system khud aaj ke messages queue karta hai. Ek member ko ek rule ka message din me ek hi baar jata hai. Opt-out wale members ko skip kar diya jata hai.</p></div></div>
  <div class="list">${(d.waRules||[]).map(r=>`<form class="wa-rule-form" data-id="${r.id}" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;border-top:1px solid #e5e0d2;padding:12px 0">
   <div style="flex:2;min-width:180px"><strong>${esc(WA_TRIGGER_LABEL[r.trigger_type]||r.trigger_type)}</strong><br><small>${esc(r.template_key||"")} · segment ${esc(r.segment||"all")}</small></div>
   <label class="field"><span>Days before/after</span><input name="offset_days" type="number" min="0" max="60" value="${r.offset_days??0}" style="width:90px"></label>
   <label class="field"><span>Send time</span><input name="send_time" type="time" value="${esc(String(r.send_time||"10:00").slice(0,5))}"></label>
   <label class="check"><input type="checkbox" name="is_active" ${r.is_active?"checked":""}> <span>On</span></label>
   <button class="btn small primary" type="submit" ${isOwner()?"":"disabled"}>Save</button></form>`).join("")||empty("No rules yet.")}</div></div>`;
 }else if(tab==="broadcast"){
  body=`<div class="card"><div class="card-head"><div><h2>Notice / festival broadcast</h2><p>Chune hue members ke liye personal message queue hoga — naam har message me apne aap aayega.</p></div></div>
  <form id="waBroadcastForm" class="form-grid">
   <label class="field"><span>Kisko bhejein</span><select name="segment"><option value="all">All members</option><option value="active">Active</option><option value="expired">Expired</option><option value="vip">VIP</option><option value="pt">PT</option><option value="groupx">GroupX</option><option value="sports">Sports</option></select></label>
   <label class="field"><span>Template</span><select name="template_key"><option value="notice">Notice</option><option value="festival">Festival greeting</option></select></label>
   <label class="field"><span>Festival name (festival template ke liye)</span><input name="festival" placeholder="e.g. Diwali"></label>
   <label class="field wide"><span>Notice text</span><textarea name="notice" rows="3" placeholder="e.g. Kal gym subah 6 baje khulega"></textarea></label>
   <div class="form-actions"><button class="btn primary" type="submit">Queue broadcast</button></div></form></div>`;
 }else if(tab==="setup"){
  body=`<div class="card"><div class="card-head"><div><h2>WhatsApp auto-send setup — simple steps</h2><p>Abhi tak connect nahi hai to messages queue me rahenge aur har message pe "Open WhatsApp" button se phone se bhej sakte ho. Auto-send ke liye ek baar ye setup karna hoga:</p></div></div>
  <ol style="line-height:1.9;padding-left:20px">
   <li><b>Meta Business account</b> banao (business.facebook.com) aur apne gym ki details daalo.</li>
   <li><b>WhatsApp Business Account (WABA)</b> banao — ek alag number rakho jo normal WhatsApp app pe na ho.</li>
   <li>Meta app me <b>WhatsApp product</b> add karo, <b>Phone Number ID</b> aur <b>WABA ID</b> note karo (WhatsApp Manager me dikhta hai).</li>
   <li><b>System User</b> bana ke permanent <b>access token</b> lo (whatsapp_business_messaging permission ke saath).</li>
   <li>Templates tab wale messages ko Meta me <b>template approval</b> ke liye bhejo (utility category). Approve ho jaye to template ka naam waha likh do.</li>
   <li>Neeche wale form me Phone Number ID, WABA ID, sender number aur token daal ke <b>Connect</b> dabao. Token sirf server pe band rehta hai — code ya chat me kabhi nahi.</li>
   <li><b>Verify connection</b> dabao, phir pehle ek staff number pe test message bhejo.</li>
  </ol>
  ${isOwner()?`<form id="waCredentialsForm" class="form-grid">
   <label class="field"><span>Phone Number ID</span><input name="phone_number_id" value="${esc(st?.phone_number_id||"")}" required></label>
   <label class="field"><span>WABA ID</span><input name="waba_id" value="${esc(st?.waba_id||"")}"></label>
   <label class="field"><span>Sender number</span><input name="sender_number" value="${esc(st?.sender_number||"")}" placeholder="91…"></label>
   <label class="field"><span>Access token ${st?.has_token?"(saved "+esc(st.token_masked||"")+" — blank chhodo to wahi rahega)":""}</span><input name="access_token" type="password" autocomplete="off" placeholder="Token yaha paste karo"></label>
   <div class="form-actions"><button class="btn primary" type="submit">Connect WhatsApp</button>
   <button class="btn" type="button" data-wa-verify>Verify connection</button>
   ${connected?'<button class="btn danger" type="button" data-wa-clear>Disconnect</button>':""}</div></form>`:"<p class='muted'>Credentials sirf Owner daal sakta hai.</p>"}
  </div>`;
 }else{
  const f=S.ui.waFilter||"all";
  const list=msgs.filter(m=>f==="all"||m.status===f);
  body=`<div class="card"><div class="card-head"><div><h2>Message queue & log</h2><p>${connected?"WhatsApp connected hai — queued messages auto-send ho sakte hain.":"WhatsApp abhi connect nahi hai — messages queue me hain, auto-send nahi hoga. Har message phone se bhej sakte ho, ya Setup Guide se connect karo."}</p></div>
  <div class="row"><select id="waFilterSel">${["all","queued","sent","failed","skipped_optout","skipped_duplicate"].map(x=>`<option value="${x}" ${f===x?"selected":""}>${x}</option>`).join("")}</select></div></div>
  <div class="list">${list.slice(0,100).map(m=>item(
   esc(memberName(m.member_id)||m.phone)+" · "+esc(WA_TRIGGER_LABEL[m.template_key]||m.template_key||"Message"),
   esc(m.rendered_text)+"<br>"+esc(m.phone)+" · "+fmtD(String(m.scheduled_for||m.created_at||today()).slice(0,10))+(m.error?" · "+esc(m.error):""),
   `<a class="btn small primary" target="_blank" rel="noopener" href="${waLink(m.phone,m.rendered_text)}">Open WhatsApp</a>${m.status==="queued"?`<button class="btn small" data-wa-mark-sent="${m.id}">Mark sent manually</button>`:""}`,
   statusPill(m.status))).join("")||empty("Abhi koi message queue me nahi. Upar 'Run today's automations' dabao.")}</div></div>`;
 }
 return head("WhatsApp Automation","Greetings, notices, due-amount reminders, expiry, birthday, welcome — personal message har member ke liye, apne aap queue.",
  `<div class="row"><button class="btn" data-wa-run>▶ Run today's automations</button><button class="btn primary" data-wa-send ${connected?"":"disabled title='Pehle WhatsApp connect karo'"}>Send queued (${cnt("queued")})</button></div>`)+
 `<div class="stats">${stat("Queued",cnt("queued"),connected?"Auto-send ready":"Connect WhatsApp to send","orange")}
 ${stat("Sent",cnt("sent"),"Delivered via WhatsApp / manual")}${stat("Failed",cnt("failed"),"Check error in log","bad")}
 ${stat("Skipped (opt-out)",cnt("skipped_optout"),"Member ne mana kiya hai","lime")}</div>
 <div class="card" style="padding:12px"><div class="row" style="flex-wrap:wrap">${tabs}
 <span class="pill ${connected?"":"warn"}">${connected?"● WhatsApp connected":"○ WhatsApp not connected"}</span></div></div>`+body;
}
PAGES.whatsapp=pageWhatsApp;
document.addEventListener("click",async e=>{
 const tab=e.target.closest("[data-wa-tab]");if(tab){S.ui.waTab=tab.dataset.waTab;render();return}
 try{
  if(e.target.closest("[data-wa-run]")){
   const {data,error}=await sb.rpc("generate_wa_messages",{p_gym_id:S.gym.id,p_date:today()});
   if(error)throw error;
   await loadAll(false);render();
   toast(`Aaj ke messages queue hue: ${data?.queued??0} · duplicate skip ${data?.skipped_duplicate??0} · opt-out skip ${data?.skipped_optout??0} ✓`);return}
  if(e.target.closest("[data-wa-send]")){
   const r=await invokeFn("whatsapp-send",{action:"send_queued",limit:100});
   await loadAll(false);render();
   toast(r?.error==="not_connected"?"WhatsApp connect nahi hai — Setup Guide dekho":`Bheje gaye: ${r?.sent??0} · failed: ${r?.failed??0}`);return}
  if(e.target.closest("[data-wa-verify]")){
   const r=await invokeFn("whatsapp-send",{action:"verify_connection"});
   await waFetchStatus();render();toast(r?.ok?"Connection verified ✓":"Verify failed: "+(r?.error||"check credentials"));return}
  if(e.target.closest("[data-wa-clear]")){
   if(!confirm("WhatsApp disconnect kar dein? Queue waise hi rahegi."))return;
   await invokeFn("whatsapp-send",{action:"clear_credentials"});
   await waFetchStatus();render();toast("WhatsApp disconnected");return}
  const ms=e.target.closest("[data-wa-mark-sent]");
  if(ms){await updateRow("wa_messages",ms.dataset.waMarkSent,{status:"sent",sent_at:new Date().toISOString()},"waMessages");render();toast("Marked sent (manual) ✓");return}
 }catch(err){reportErr(err)}
});
document.addEventListener("change",e=>{if(e.target.id==="waFilterSel"){S.ui.waFilter=e.target.value;render()}});
document.addEventListener("submit",async e=>{
 const form=e.target;
 if(form.id==="waBroadcastForm"){
  e.preventDefault();const v=Object.fromEntries(new FormData(form).entries());
  try{
   const {data,error}=await sb.rpc("wa_broadcast_notice",{p_gym_id:S.gym.id,p_segment:v.segment,p_body:null,p_template_key:v.template_key,p_notice:v.notice||null,p_festival:v.festival||null,p_broadcast_id:(crypto.randomUUID?crypto.randomUUID():String(Date.now())),p_date:today()});
   if(error)throw error;
   S.ui.waTab="queue";await loadAll(false);render();
   toast(`Broadcast queue hua: ${data?.queued??0} members ✓`);
  }catch(err){reportErr(err)}return}
 if(form.id==="waCredentialsForm"){
  e.preventDefault();const v=Object.fromEntries(new FormData(form).entries());
  try{
   const body={action:"save_credentials",phone_number_id:v.phone_number_id,waba_id:v.waba_id||null,sender_number:v.sender_number||null};
   if(v.access_token)body.access_token=v.access_token;
   await invokeFn("whatsapp-send",body);
   await waFetchStatus();render();toast("WhatsApp credentials saved ✓ Ab Verify dabao");
  }catch(err){reportErr(err)}return}
 if(form.classList?.contains("wa-template-form")){
  e.preventDefault();const v=Object.fromEntries(new FormData(form).entries());
  try{await updateRow("wa_templates",form.dataset.id,{name:v.name,body:v.body,meta_template_name:v.meta_template_name||null,is_active:!!form.elements.is_active.checked},"waTemplates");
   render();toast("Template saved ✓")}catch(err){reportErr(err)}return}
 if(form.classList?.contains("wa-rule-form")){
  e.preventDefault();const v=Object.fromEntries(new FormData(form).entries());
  try{await updateRow("wa_rules",form.dataset.id,{offset_days:Number(v.offset_days||0),send_time:v.send_time||"10:00",is_active:!!form.elements.is_active.checked},"waRules");
   render();toast("Rule saved ✓")}catch(err){reportErr(err)}return}
});

init();

setInterval(()=>{const el=document.getElementById('dashClock');if(el)el.textContent=new Date().toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})},30000);
