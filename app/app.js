const $=id=>document.getElementById(id);
const sb=window.supabase?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}):null;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>"₹"+Number(v||0).toLocaleString("en-IN");
const today=()=>new Date().toISOString().slice(0,10);
const addDays=(d,n)=>{const x=new Date(d+"T00:00:00");x.setDate(x.getDate()+n);return x.toISOString().slice(0,10)};
const daysLeft=d=>d?Math.ceil((new Date(d+"T00:00:00")-new Date(today()+"T00:00:00"))/864e5):null;
const fmtD=d=>d?new Date(d+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}):"—";
const DAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
let S={user:null,profile:null,role:"member",gym:null,username:null,mustChangePassword:false,accounts:[],accountsError:"",gyms:[],gymsError:"",page:"overview",search:"",prefill:{},mustCompleteProfile:false,
 data:{members:[],staff:[],people:[],directory:[],plans:[],payments:[],attendance:[],classes:[],bookings:[],leads:[],notices:[],tasks:[],events:[],notifications:[],staffAttendance:[],salaryPayments:[],expenses:[],inventoryItems:[],posSales:[],posSaleItems:[],workoutPlans:[],dietPlans:[],bodyMeasurements:[],progressPhotos:[],freezeRequests:[],settings:{gym_name:"7DaysFitness",show_management_menu:true},websiteTrainers:[]}};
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
async function fetchGyms(){if(!isSuper())return;try{const data=await invokeFn("gym-admin",{action:"list_gyms"});S.gyms=listFrom(data,"gyms");S.gymsError=""}catch(err){S.gymsError=err.message||"Could not load gyms."}}
function stashLoginContext(ctx){try{sessionStorage.setItem("7df_login_context",JSON.stringify(ctx))}catch(_){}}
function readLoginContext(){try{return JSON.parse(sessionStorage.getItem("7df_login_context")||"null")}catch(_){return null}}
function clearLoginContext(){try{sessionStorage.removeItem("7df_login_context")}catch(_){}}
S.posCart=[];
const myMember=()=>S.data.members.find(m=>m.user_id===S.user?.id)||null;
const memberName=id=>S.data.members.find(m=>m.id===id)?.name||"Member";
const staffName=id=>(S.data.staff.find(s=>s.id===id)||S.data.directory.find(s=>s.id===id))?.name||"—";
const PERMS=[["can_manage_enquiries","Enquiries & CRM"],["can_manage_members","Members directory"],["can_collect_fees","Fee collection & receipts"],["can_scan_attendance","QR gate scanner & attendance logs"],["can_override_attendance","Override expired/frozen entry"],["can_assign_plans","Workout & diet builder"],["can_use_pos","Supplement store & POS"],["classes","Classes & bookings"],["notices","Notices"],["notifications","Expiry reminders"],["tasks","Assigned tasks"],["can_view_financials","Financial reports & cash flow (sensitive)"],["can_view_salary","View own salary details (sensitive)"],["website","Website editor"]];
const myStaff=()=>S.data.staff.find(x=>x.user_id===S.user?.id)||null;
const PAGE_PERM={members:"can_manage_members",checkin:"can_scan_attendance",attendance:"can_scan_attendance",payments:"can_collect_fees",memberships:"can_assign_plans",store:"can_use_pos",classes:"classes",leads:"can_manage_enquiries",notices:"notices",notifications:"notifications",tasks:"tasks",reports:"can_view_financials",website:"website"};
const hasPerm=k=>{
 if(isOwner())return true;
 const p=myStaff()?.permissions||{};
 const aliases={members:["can_manage_members","members"],checkin:["can_scan_attendance","attendance"],attendance:["can_scan_attendance","attendance"],payments:["can_collect_fees","payments"],memberships:["can_assign_plans","plans"],leads:["can_manage_enquiries","leads"],pos:["can_use_pos","pos"],reports:["can_view_financials","reports"]};
 return (aliases[k]||[k]).some(key=>p[key]===true);
};
const canPage=pg=>isOwner()||S.role!=="staff"||["overview","staffprofile"].includes(pg)||hasPerm(PAGE_PERM[pg]||pg);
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
const trainingMemberOpts=()=> (isOwner()?S.data.members:assignedMembers(myStaff()?.id)).map(m=>({v:m.id,l:m.name+" · "+m.phone}));
const staffOpts=()=>S.data.staff.concat(S.data.directory.filter(d=>!S.data.staff.find(s=>s.id===d.id))).map(s=>({v:s.id,l:s.name+(s.role?" · "+s.role:"")}));
const planOpts=()=>S.data.plans.map(p=>({v:p.id,l:`${p.name} — ${money(p.price)} / ${p.duration}d`}));
const ENT={
 member:{table:"members",label:"Member",fields:[["name","Member name","text",1],["phone","Mobile number","tel",1],["photo_url","Member photo","photo",0,null,"wide"],["member_code","Member ID (blank = auto)","text"],["email","Contact email (optional)","email"],["date_of_birth","Date of birth (birthday wishes)","date"],["age","Age","number"],["gender","Gender","select",0,()=>["Female","Male","Other","Prefer not to say"].map(v=>({v,l:v}))],["address","Address","textarea",0,null,"wide"],["plan_id","Membership plan","select",0,planOpts],["trainer_id","Trainer","select",0,staffOpts],["join_date","Joining date","date"],["start_date","Membership start date","date"],["expiry_date","Membership expiry date","date"],["status","Active / Inactive status","select",0,()=>["Active","Frozen","Expired","Inactive"].map(v=>({v,l:v}))],["goal","Goal","text"],["emergency_name","Emergency contact name","text"],["emergency_phone","Emergency contact number","tel"],["notes","Notes","textarea",0,null,"wide"],["initial_total_fee","Initial membership fee (₹)","number"],["initial_paid_amount","Paid today (₹)","number"],["initial_payment_method","Payment method","select",0,()=>["Cash","UPI","Card","Bank transfer"].map(v=>({v,l:v}))]]},
 staff:{table:"staff",label:"Staff / Trainer",fields:[["name","Full name","text",1],["phone","Mobile number","tel",1],["photo_url","Photo","photo",0,null,"wide"],["email","Contact email (optional)","email"],["role","Staff role","select",1,()=>["Owner","Manager","Trainer","Front Desk","Cleaner","Other"].map(v=>({v,l:v}))],["date_of_birth","Date of birth","date"],["joining_date","Joining date","date"],["address","Address","textarea",0,null,"wide"],["emergency_name","Emergency contact","text"],["emergency_phone","Emergency phone","tel"],["salary","Monthly salary (₹) — owner only","number"],["salary_day","Salary day of month","number"],["specialty","Specialty (trainers)","text"],["bio","Trainer profile bio (website)","textarea",0,null,"wide"],["is_trainer","Is a trainer","checkbox"],["is_public","Show trainer on website","checkbox"],["status","Status","select",0,()=>["Active","Inactive"].map(v=>({v,l:v}))],
 ["perm_can_manage_enquiries","Permission: Enquiries & CRM","checkbox"],["perm_can_manage_members","Permission: Members directory","checkbox"],["perm_can_collect_fees","Permission: Fee collection & receipts","checkbox"],["perm_can_scan_attendance","Permission: QR scanner & attendance","checkbox"],["perm_can_override_attendance","Permission: Override expired/frozen entry","checkbox"],["perm_can_assign_plans","Permission: Workout & diet builder","checkbox"],["perm_can_use_pos","Permission: Store POS","checkbox"],["perm_can_view_financials","Permission: Financial reports & cash flow (sensitive)","checkbox"],["perm_can_view_salary","Permission: View own salary details (sensitive)","checkbox"],["perm_classes","Permission: Classes","checkbox"],["perm_notices","Permission: Notices","checkbox"],["perm_notifications","Permission: Expiry reminders","checkbox"],["perm_tasks","Permission: Assigned tasks","checkbox"],["perm_website","Permission: Website Editor","checkbox"]]},
 expense:{table:"expenses",label:"Operating Expense",fields:[["category","Expense category","select",1,()=>["Rent","Electricity","Equipment","Maintenance","Cleaning","Staff welfare","Marketing","Other"].map(v=>({v,l:v}))],["description","Description","text",1],["vendor","Vendor / paid to","text"],["amount","Amount (₹)","number",1],["payment_method","Payment method","select",1,()=>["Cash","UPI","Card","Bank transfer","Online","Other"].map(v=>({v,l:v}))],["expense_date","Expense date","date",1],["notes","Notes","textarea",0,null,"wide"]]},
 inventory:{table:"inventory_items",label:"Inventory Item",fields:[["name","Product name","text",1],["sku","SKU / barcode","text"],["category","Category","select",1,()=>["Supplements","Protein","Accessories","Apparel","Drinks","Other"].map(v=>({v,l:v}))],["purchase_price","Purchase price (₹)","number",1],["selling_price","Selling price (₹)","number",1],["stock_qty","Opening / current stock","number",1],["low_stock_at","Low-stock alert at","number"],["is_active","Available for sale","checkbox"]]},
 salary:{table:"salary_payments",label:"Salary Payment",fields:[["staff_id","Staff / Trainer","select",1,staffOpts],["amount","Salary amount (₹)","number",1],["salary_month","Salary month (YYYY-MM)","text",1],["method","Method","select",0,()=>["Bank transfer","UPI","Cash","Online","Other"].map(v=>({v,l:v}))],["paid_on","Paid on","date"],["status","Status","select",0,()=>["Paid","Pending"].map(v=>({v,l:v}))],["gross_amount","Gross salary (₹)","number"],["deduction_amount","Half-day / absent deduction (₹)","number"],["half_days","Half days","number"],["absent_days","Absent days","number"],["note","Note","text",0,null,"wide"]]},
 plan:{table:"plans",label:"Plan",fields:[["name","Plan name","text",1],["plan_type","Plan type","select",1,()=>["Monthly","3 Months","6 Months","Yearly","Custom"].map(v=>({v,l:v}))],["price","Plan price (₹)","number",1],["duration","Duration (days) — Monthly 30 · 3M 90 · 6M 180 · Yearly 365","number",1],["description","Description","text",0,null,"wide"],["features","Features (comma separated)","textarea",0,null,"wide"],["is_public","Show on website","checkbox"],["is_active","Active","checkbox"],["is_popular","Popular plan badge","checkbox"],["sort_order","Website order (1 first)","number"]]},
 payment:{table:"payments",label:"Payment",fields:[["member_id","Member","select",1,memberOpts],["payment_type","Payment type","select",1,()=>["Membership fee","Refund","Other"].map(v=>({v,l:v}))],["total_fee","Total fee (₹)","number"],["amount","Amount paid / refunded (₹)","number",1],["method","Method","select",0,()=>["Cash","UPI","Online","Card","Bank transfer","Other"].map(v=>({v,l:v}))],["paid_on","Paid on","date"],["period_start","Membership period start","date"],["period_end","Membership period end / expiry","date"],["note","Note","text",0,null,"wide"]]},
 class:{table:"classes",label:"Class",fields:[["name","Class name","text",1],["image_url","Class image (upload or leave blank)","photo",0,null,"wide"],["weekday","Day","select",1,()=>DAYS.map((l,v)=>({v,l}))],["starts_at","Starts","time",1],["ends_at","Ends","time"],["trainer_id","Trainer","select",0,staffOpts],["capacity","Capacity","number"],["description","Description","textarea",0,null,"wide"],["is_public","Show on website","checkbox"],["is_active","Active","checkbox"]]},
 lead:{table:"leads",label:"Enquiry",fields:[["name","Name","text",1],["phone","Phone","tel",1],["email","Email","email"],["interest","Goal / Interested in","text"],["preferred_date","Preferred trial date","date"],["follow_up_date","Next follow-up date","date"],["assigned_to","Assigned staff member","select",0,staffOpts],["source","Enquiry source","select",0,()=>["Walk-in","Phone","Instagram","Google","Referral","Website","Other"].map(v=>({v,l:v}))],["status","Lead temperature / status","select",0,()=>["New","Hot","Warm","Cold","Contacted","Trial booked","Converted","Lost"].map(v=>({v,l:v}))],["message","Notes","textarea",0,null,"wide"]]},
 notice:{table:"notices",label:"Notice",fields:[["title","Title","text",1, null,"wide"],["body","Message","textarea",1,null,"wide"],["audience","Audience","select",0,()=>[{v:"all",l:"Everyone"},{v:"member",l:"Members"},{v:"staff",l:"Staff"},{v:"owner",l:"Owner"}]],["is_public","Show on website","checkbox"],["published","Published","checkbox"]]},
 task:{table:"tasks",label:"Task",fields:[["title","Task","text",1,null,"wide"],["details","Details","textarea",0,null,"wide"],["assigned_to","Assign to","select",0,staffOpts],["due_date","Due date","date"],["status","Status","select",0,()=>["Open","Done"].map(v=>({v,l:v}))]]},
 workout:{table:"workout_plans",label:"Workout Plan",fields:[["member_id","Assigned member","select",1,trainingMemberOpts],["title","Programme title","text",1],["details","Workout details · days, exercises, sets, reps and notes","textarea",0,null,"wide"],["starts_on","Start date","date"],["ends_on","End date","date"]]},
 diet:{table:"diet_plans",label:"Diet Plan",fields:[["member_id","Assigned member","select",1,trainingMemberOpts],["title","Nutrition plan title","text",1],["details","Meal-wise diet · breakfast, lunch, dinner, snacks and notes","textarea",0,null,"wide"],["calories","Daily calories (kcal)","number"],["starts_on","Start date","date"],["ends_on","End date","date"]]},
 measurement:{table:"body_measurements",label:"Body Progress",fields:[["member_id","Member","select",1,trainingMemberOpts],["measured_on","Measurement date","date",1],["weight_kg","Weight (kg)","number"],["height_cm","Height (cm)","number"],["body_fat_pct","Body fat (%)","number"],["chest_cm","Chest (cm)","number"],["waist_cm","Waist (cm)","number"],["hips_cm","Hips (cm)","number"],["biceps_cm","Biceps (cm)","number"],["thighs_cm","Thighs (cm)","number"],["arms_cm","Arms (cm)","number"],["notes","Trainer notes","textarea",0,null,"wide"]]},
 progressPhoto:{table:"progress_photos",label:"Progress Photo",fields:[["member_id","Member","select",1,trainingMemberOpts],["photo_url","Photo","photo",1,null,"wide"],["photo_type","Photo type","select",1,()=>["Front","Side","Back","Other"].map(v=>({v,l:v}))],["taken_on","Photo date","date",1]]}
};

/* ---------- Navigation by role ---------- */
const NAV={
 gate:[["overview","◫","Management access"]],
 owner:[["overview","◫","Dashboard"],["leads","✉","Enquiries"],["members","♙","Members"],["checkin","✓","Attendance & QR"],["memberships","▤","Plans & Training"],["store","▣","Store & POS"],["payments","₹","Finance & Reports"],["staff","♟","Staff & Permissions"],["accounts","♙","Accounts"],["settings","⚙","Settings & Migration"]],
 super_admin:[["global","◎","Global Admin"],["overview","◫","Dashboard"],["leads","✉","Enquiries"],["members","♙","Members"],["checkin","✓","Attendance & QR"],["memberships","▤","Plans & Training"],["store","▣","Store & POS"],["payments","₹","Finance & Reports"],["staff","♟","Staff & Permissions"],["accounts","♙","Accounts"],["settings","⚙","Settings & Migration"]],
 staff:[["overview","◫","My Dashboard"],["store","▣","Store POS"],["leads","✉","Enquiries"],["members","♙","Members Directory"],["checkin","✓","QR Gate & Attendance"],["memberships","▤","Plans"],["payments","₹","Fee Collection"],["classes","◷","Classes"],["reports","📊","Financial Reports"],["tasks","☑","My Tasks"],["staffprofile","♟","My Profile"],["notices","📣","Notices"]],
 member:[["overview","◫","Home"],["training","♜","My Training"],["payments","₹","Payments & Dues"],["profile","♙","My Profile"]]
};
const TITLES={overview:"Overview",store:"Store & POS",checkin:"Attendance",members:"Members",payments:"Finance & Reports",classes:"Classes",staff:"Staff & Permissions",memberships:"Plans & Training",leads:"Leads / Free Trials",notices:"Notices",tasks:"Tasks",reports:"Reports & Analytics",settings:"Settings & Migration",attendance:"Attendance",training:"My Training",notifications:"Expiry Reminders",staffprofile:"My Staff Profile",profile:"My Profile",website:"Website Editor",store:"Store & POS",people:"Accounts",accounts:"Accounts",global:"Global Admin"};
function renderNav(){
 $("nav").innerHTML=`<div class="nav-label">${roleText(S.role)} WORKSPACE${S.gym?.code?" · "+esc(S.gym.code):""}</div>`+
  (NAV[S.role]||NAV.member).filter(([p])=>canPage(p)).map(([p,i,l])=>`<button class="nav-btn ${S.page===p?"active":""}" data-nav="${p}" aria-current="${S.page===p?"page":"false"}"><span class="nav-icon">${i}</span>${l}</button>`).join("");
 const name=S.profile?.full_name||myMember()?.name||S.username||"Gym user";
 $("gymName").textContent=S.data.settings.gym_name||S.gym?.name||"7DaysFitness";
 $("roleLabel").textContent=roleText(S.role)+" · GYM MANAGEMENT";
 $("sideName").textContent=name;$("sideRole").textContent=roleText(S.role)+(S.username?" · "+S.username:"")+(S.gym?.code?" · "+S.gym.code:"");
 $("profileName").textContent=name;$("avatar").textContent=name.trim()[0]?.toUpperCase()||"7";
 $("pageTitle").textContent=TITLES[S.page]||"Overview";
 $("breadcrumb").textContent=roleText(S.role)+" / "+(TITLES[S.page]||"").toUpperCase();
}
function head(title,sub,action=""){return `<div class="page-head"><div><h1>${title}</h1><p class="subtitle">${sub}</p></div>${action}</div>`}
function stat(label,value,note,cls=""){return `<div class="stat ${cls}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`}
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
  if(!m)return head("My gym","Your member record is not linked to this login yet.")+`<div class="card">${empty("Ask the gym owner to create your login and link it to your member record. Your membership, attendance and training will appear here.")}</div>`;
  const dl=daysLeft(m.expiry_date),att=d.attendance.filter(a=>a.member_id===m.id);
  return head("Namaste, "+esc(m.name.split(" ")[0])+" 👋","Your membership and training at a glance.")+
  `<div class="hero-card"><span class="pill">${esc(planName(m))}</span><h2>${m.status==="Frozen"?"Membership on hold":dl===null?"Membership active":dl<0?"Membership expired":dl+" days remaining"}</h2>
   <p>Member ID <b>${esc(memberCode(m))}</b> · ${fmtD(m.start_date||m.join_date)} – <b>${fmtD(m.expiry_date)}</b></p>
   <div class="row"><button class="btn primary" data-nav="training">My training</button><button class="btn" data-nav="payments">Payment history</button></div><div class="qr-box" style="max-width:220px;margin-top:18px">${qrSVG(m,170)}<small>${esc(memberCode(m))} · Entry QR</small></div></div>
   <div class="stats">${stat("Visits this month",att.filter(a=>a.checkin_date.slice(0,7)===t.slice(0,7)).length,"Your attendance","lime")}
   ${stat("Days remaining",dl===null?"—":Math.max(0,dl),"Membership validity")}
   ${stat("Pending dues",money(pendingOf(m)),pendingOf(m)?"Please contact front desk":"No outstanding dues","orange")}</div>
   <div class="grid2"><div class="card"><div class="card-head"><div><h2>My workout plan</h2><p>Latest trainer-assigned programme</p></div></div><div class="list">${d.workoutPlans.filter(x=>x.member_id===m.id).slice(-3).reverse().map(x=>item(esc(x.title),esc(x.details||"Your trainer has added a workout plan."), "", x.ends_on?"Until "+fmtD(x.ends_on):"")).join("")||empty("Your trainer has not assigned a workout plan yet.")}</div></div><div class="card"><div class="card-head"><div><h2>My diet plan</h2><p>Nutrition guidance from your trainer</p></div></div><div class="list">${d.dietPlans.filter(x=>x.member_id===m.id).slice(-3).reverse().map(x=>item(esc(x.title),esc(x.details||"Diet details will appear here."), "", x.calories?x.calories+" kcal":"")).join("")||empty("Your diet plan will appear here when assigned.")}</div></div></div><div class="card"><div class="card-head"><div><h2>Body progress</h2><p>Your latest recorded measurements</p></div></div><div class="list">${d.bodyMeasurements.filter(x=>x.member_id===m.id).slice(-5).reverse().map(x=>item(fmtD(x.measured_on),[x.weight_kg?x.weight_kg+" kg":"",x.height_cm?x.height_cm+" cm":"",x.body_fat_pct?x.body_fat_pct+"% body fat":"",x.waist_cm?"Waist "+x.waist_cm+" cm":""].filter(Boolean).join(" · ")||"Measurement saved")).join("")||empty("Your trainer can add your first body-progress record.")}</div></div><div class="card"><div class="card-head"><div><h2>Latest notices</h2></div><button class="btn small" data-nav="notices">View all</button></div><div class="list">${d.notices.slice(0,3).map(n=>item(esc(n.title),esc(n.body))).join("")||empty("No notices yet.")}</div></div>`;
 }
 if(S.role==="staff"){
  const st=myStaff(),name=st?.name||S.profile?.full_name||"Team member",role=st?.role||"Staff";
  const sa=st?staffToday(st.id):null,leads=d.leads.filter(l=>l.status!=="Converted"&&l.status!=="Lost");
  const dueLeads=leads.filter(l=>!l.follow_up_date||l.follow_up_date<=t);
  const expiring=d.members.filter(m=>{const x=daysLeft(m.expiry_date);return x!==null&&x>=0&&x<=7});
  const canScan=hasPerm("can_scan_attendance");
  const todayAtt=canScan?d.attendance.filter(a=>a.checkin_date===t):[];
  const recent=[...todayAtt].sort((a,b)=>String(b.checked_in_at||"").localeCompare(String(a.checked_in_at||""))).slice(0,10);
  const canEnq=hasPerm("can_manage_enquiries"),canMembers=hasPerm("can_manage_members"),canFees=hasPerm("can_collect_fees"),canTrain=hasPerm("can_assign_plans");
  const shiftPayments=canFees&&st?d.payments.filter(p=>p.recorded_by===S.user?.id&&p.paid_on===t):[];
  const actionButtons=`${canMembers?addBtn("member","New Member"):""}${canEnq?addBtn("lead","Add Enquiry"):""}${canFees?addBtn("payment","Collect Fee / Due"):""}${canScan?'<button class="btn orange" data-nav="checkin">Open QR Scanner</button>':""}`;
  const frontDesk=canEnq||canMembers||canFees;
  const frontDeskList=frontDesk?`<div class="card"><div class="card-head"><div><h2>Front Desk · Today's work</h2><p>Follow-ups, renewals and dues that need attention.</p></div>${canEnq?'<button class="btn small" data-nav="leads">Open enquiries</button>':""}</div><div class="list">${[...dueLeads.slice(0,5).map(l=>item(esc(l.name),esc(l.phone)+" · "+esc(l.interest||"Enquiry"),`<a class="btn small" href="tel:${esc(l.phone)}">Call</a>${hasPerm("members")?`<button class="btn small" data-convert-lead="${l.id}">Convert</button>`:""}`,statusPill(l.status))),...expiring.slice(0,5).map(m=>item(esc(m.name),esc(m.phone)+" · "+planName(m)+" · expires "+fmtD(m.expiry_date),`<a class="btn small" target="_blank" rel="noopener" href="${waLink(m.phone,"Hi "+m.name+", your membership expires on "+fmtD(m.expiry_date)+". Please contact 7 Days Fitness for renewal.")}">WhatsApp</a>`,expiryPill(m)))].join("")||empty("No follow-ups or renewals due right now.")}</div></div>`:"";
  const trainerList=canTrain&&st?`<div class="card"><div class="card-head"><div><h2>My assigned members</h2><p>Training floor · ${assignedMembers(st.id).length} assigned</p></div></div><div class="list">${assignedMembers(st.id).slice(0,10).map(m=>item(esc(m.name),esc(memberCode(m))+" · "+planName(m),`<button class="btn small" data-member-detail="${m.id}">Profile</button><button class="btn small" data-add="workout" data-member="${m.id}">Workout</button><button class="btn small" data-add="diet" data-member="${m.id}">Diet</button><button class="btn small" data-add="measurement" data-member="${m.id}">Measure</button>`,expiryPill(m))).join("")||empty("No members assigned to you yet.")}</div></div>`:"";
  return head("Welcome, "+esc(name),"Your shift workspace · "+esc(role),`<div class="row"><span class="pill ${sa&&!sa.checked_out_at?"lime":"grey"}">${sa&&!sa.checked_out_at?"ON DUTY":sa?"SHIFT COMPLETED":"NOT CLOCKED IN"}</span>${sa&&!sa.checked_out_at?`<button class="btn orange" data-staff-checkout="${sa.id}">Clock out</button>`:`<button class="btn primary" data-staff-checkin="${st?.id||""}" ${!st?"disabled":""}>Clock in</button>`}</div>`)+
  `<div class="card"><div class="card-head"><div><h2>Quick actions</h2><p>Only actions enabled by your owner are shown.</p></div></div>${actionButtons?`<div class="row">${actionButtons}</div>`:'<p class="muted">No quick actions are enabled for this account. Contact the owner.</p>'}</div>
  <div class="stats">${canScan?stat("Checked in today",todayAtt.length,todayAtt.filter(a=>!a.checked_out_at).length+" currently inside","lime"):stat("Attendance","—","Scanner permission not enabled")}${stat("Follow-ups due",canEnq?dueLeads.length:"—",canEnq?"Leads requiring contact":"Permission not enabled")}${stat("Expiring in 7 days",canMembers?expiring.length:"—",canMembers?"Membership renewals":"Member access not enabled")}${canFees?stat("Your shift collection",money(collection(shiftPayments)), "Payments recorded by you today","orange"):""}</div>
  ${frontDeskList}${trainerList}
  ${canScan?`<div class="card"><div class="card-head"><div><h2>Live gate activity</h2><p>Latest member check-ins today</p></div><button class="btn small" data-nav="checkin">Open scanner</button></div><div class="list">${recent.map(a=>{const m=d.members.find(x=>x.id===a.member_id);if(!m)return "";const expired=isExpired(m),due=pendingOf(m)>0;return item(esc(m.name),fmtD(a.checkin_date)+" · "+esc(a.source||"Manual"),"",expired?'<span class="pill red">Expired · renew</span>':due?'<span class="pill orange">Active · balance due '+money(pendingOf(m))+'</span>':'<span class="pill lime">Active · access granted</span>')}).join("")||empty("No scans recorded today.")}</div></div>`:""}`;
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
const tile=(label,value,icon,kind)=>{const route=/ENQUIR|FOLLOW-UP/.test(label)?"leads":/COLLECTION|DUE AMOUNT|CASH COLLECTION|UPI COLLECTION/.test(label)?"payments":/EXPENSE|NET CASH/.test(label)?"reports":/CHECKED IN/.test(label)?"checkin":"members";return `<button type="button" class="ggms-tile ${kind}" data-nav="${route}" aria-label="Open ${label}"><span>${icon}</span><div><small>${label}</small><strong>${value}</strong></div></button>`};
const group=(label,kind,items)=>`<section class="ggms-report-group"><h3 class="${kind}">${label}</h3><div class="ggms-tile-grid">${items}</div></section>`;
return head("Dashboard","7 Days Fitness Club · Live management overview.",`<div class="row"><button class="btn primary" data-add="member">+ New Member</button><button class="btn" data-add="lead">+ Add Enquiry</button><button class="btn" data-add="payment">+ Collect Fee</button><button class="btn orange" data-nav="checkin">Open Gate Scanner</button></div>`)+
`<div class="ggms-dashboard"><div class="ggms-kpi-grid">
 <button type="button" class="ggms-kpi" data-nav="members"><small>LIVE MEMBERSHIPS</small><strong>${active.length}</strong><em>${d.members.length} total members · Open members</em></button>
 <button type="button" class="ggms-kpi teal" data-nav="payments"><small>COLLECTION MONTH</small><strong>${money(monthColl)}</strong><em>${money(monthExpenses)} expenses · Open payments</em></button>
 <button type="button" class="ggms-kpi violet" data-nav="members"><small>JOINING MONTH</small><strong>${joinMonth.length}</strong><em>${newToday.length} joined today · Open members</em></button>
 <button type="button" class="ggms-kpi amber" data-nav="members"><small>EXPIRING 1–7 DAYS</small><strong>${expiring.length}</strong><em>Membership renewals · Open members</em></button>
 <button type="button" class="ggms-kpi red" data-nav="payments"><small>GYM DUE AMOUNT</small><strong>${money(totalPending())}</strong><em>${overdueMembers.length} members with dues · Open payments</em></button>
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
function pageCheckin(){
 const t=today(),done=new Map(S.data.attendance.filter(a=>a.checkin_date===t).map(a=>[a.member_id,a]));
 const list=S.data.members.filter(m=>match(m.name,m.phone,m.email,memberCode(m),planName(m),m.status));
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
 <div class="card"><div class="card-head"><div><h2>Today's present members</h2><p>${done.size} checked in · ${[...done.values()].filter(a=>!a.checked_out_at).length} present now</p></div>${searchBox("Search name, phone or Member ID…")}</div>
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
  ${isOwner()?`<button class="btn small" data-staff-day="${id}" data-day-type="Half day">Mark half day</button><button class="btn small" data-staff-day="${id}" data-day-type="Absent">Mark absent</button><button class="btn small"<button class="btn small" data-add="salary" data-staff="${id}">Pay salary</button><button class="btn small" data-edit="staff" data-id="${id}">Edit role / permissions</button>`:""}
 </div>
 <h3 class="section-title">Login</h3><p class="muted">${st.user_id?"Login account linked. Manage it in Accounts.":"No login yet — create one for this staff record in Accounts."}</p>${isOwner()||hasPerm("can_view_salary")?`<h3 class="section-title">Salary this month</h3><p class="muted">Full ${salaryCalc(st).full} · Half ${salaryCalc(st).half} · Absent ${salaryCalc(st).absent} · Leave ${salaryCalc(st).leave}<br>Gross ${money(salaryCalc(st).gross)} − deduction ${money(salaryCalc(st).deduction)} = <b>payable ${money(salaryCalc(st).net)}</b></p>`:""}<h3 class="section-title">Roles & permissions (owner-controlled)</h3>${permPills(st)}
 <h3 class="section-title">Assigned members (${assigned.length})</h3>
 <div class="list">${assigned.map(m=>item(esc(m.name),`${esc(memberCode(m))} · ${esc(planName(m))} · till ${fmtD(m.expiry_date)} · Last visit ${fmtD(lastVisit(m.id))}`,`<button class="btn small" data-member-detail="${m.id}">Profile</button>`,expiryPill(m))).join("")||empty(st.is_trainer?"No members assigned yet. Assign trainer from member Edit.":"Not a trainer / no assigned members.")}</div>
 <h3 class="section-title">Staff attendance history (${att.length})</h3>
 <div class="list">${att.slice(0,20).map(a=>item(fmtD(a.attendance_date),esc(a.day_type||"Full day")+" · "+esc(a.source||"Manual")+(a.checked_out_at?" · Checked out":" · Present"))).join("")||empty("No staff attendance yet.")}</div>
 ${isOwner()||(myStaff()?.id===id&&hasPerm("can_view_salary"))?`<h3 class="section-title">Salary records</h3>
 <div class="list">${sal.map(x=>item(money(x.amount)+" · "+esc(x.salary_month),`${fmtD(x.paid_on)} · ${esc(x.method)} · ${esc(x.receipt_no||"")}${x.note?" · "+esc(x.note):""}`,isOwner()?`${editBtn("salary",x.id)}${delBtn("salary",x.id,"salary record")}`:"",statusPill(x.status))).join("")||empty("No salary payments recorded yet.")}</div>`:""}`);
}
function pageStaff(){
 const list=S.data.staff.filter(st=>match(st.name,st.phone,st.email,st.role,st.specialty,st.status));
 const t=today(),month=t.slice(0,7);
 return head("Staff & Permissions","Manage staff profiles, attendance, assigned members, salary records and owner-controlled permissions.",
  `<div class="row"><button class="btn" data-nav="accounts">Accounts</button><button class="btn" data-nav="tasks">Team Tasks</button><button class="btn" data-export="staff">⬇ Staff CSV</button><button class="btn" data-add="salary">Pay Salary</button>${addBtn("staff","Add Trainer / Staff")}</div>`)+
 `<div class="stats">${stat("Team members",S.data.staff.length,"Staff records","lime")}${stat("Trainers",S.data.staff.filter(x=>x.is_trainer).length,"Coaches on the floor")}
 ${stat("Present today",S.data.staffAttendance.filter(a=>a.attendance_date===t&&!a.checked_out_at).length,"Staff checked in now")}
 ${stat("Salary paid this month",money(S.data.salaryPayments.filter(x=>x.salary_month===month&&x.status==="Paid").reduce((a,x)=>a+Number(x.amount||0),0)),"Monthly salary records","orange")}</div>
 <div class="card"><div class="card-head"><div><h2>Your team</h2><p>Staff sign in with the Gym ID, username and password created by the owner in Accounts. Permissions are set by the owner in Edit.</p></div>${searchBox("Search staff / trainer…")}</div>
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
 const rid=a.record_id||a.member_id||a.staff_id;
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
 <div class="grid2">
 <div class="card"><div class="card-head"><div><h2>Create login for existing record</h2><p>For a member or staff record that has no login yet.</p></div></div>
  <form id="createRecordLoginForm" class="form-grid">
   <label class="field wide"><span>Member / staff record</span><select name="record" required><option value="">Select a record without a login</option>${recordOptions}</select></label>
   ${recordOptions?"":'<p class="muted wide">Every member and staff record already has a login.</p>'}
   <label class="field"><span>Account role</span><select name="role"><option value="member">Member</option><option value="staff">Staff</option><option value="owner">Owner (staff records only)</option></select></label>
   <label class="field"><span>Username</span><input name="username" required minlength="3" maxlength="64" autocomplete="off" placeholder="Choose username"></label>
   <label class="field wide"><span>Password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">They sign in with Gym ID <b>${esc(S.gym?.code||"")}</b>, this username and password. Passwords are never displayed later.</p>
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
 <div class="card"><div class="card-head"><div><h2>All accounts</h2><p>Reset a password or activate / deactivate an account. Existing passwords are never shown.</p></div>${searchBox("Search username, name or role…")}</div>
  <div class="list">${accounts.filter(a=>match(a.username,a.full_name,a.name,a.role)).map(a=>{
   const id=accountIdOf(a),active=accountIsActive(a),linked=recordNameForAccount(a);
   const label=a.full_name||a.name||linked||a.username||"Account";
   return item(esc(label),"Username <b>"+esc(a.username||"—")+"</b> · "+esc(roleText(a.role))+(linked&&linked!==label?" · linked to "+esc(linked):""),
    `<button class="btn small" data-reset-account="${esc(id)}" data-account-label="${esc(a.username||label)}">Reset password</button><button class="btn small ${active?"danger":""}" data-account-toggle="${esc(id)}" data-account-active="${active?"1":"0"}" data-account-label="${esc(a.username||label)}">${active?"Deactivate":"Activate"}</button>`,
    active?'<span class="pill">Active</span>':'<span class="pill grey">Inactive</span>');
  }).join("")||empty(S.accountsError?"Accounts could not be loaded.":"No accounts yet.")}</div></div>`;
}
function pageChangePassword(){
 return head("Change your password","For security, set a new password before continuing.")+
 `<div class="card" style="max-width:560px"><form id="changeOwnPasswordForm" class="form-grid">
  <label class="field wide"><span>Current password</span><input name="current_password" type="password" required autocomplete="current-password"></label>
  <label class="field wide"><span>New password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
  <div class="form-actions"><button class="btn primary" type="submit">Change password & continue</button></div>
 </form></div>`;
}
const PAGES={overview:pageOverview,training:pageTraining,store:pageStore,people:pageAccounts,accounts:pageAccounts,global:pageGlobal,checkin:pageCheckin,members:pageMembers,staff:pageStaff,memberships:pagePlans,payments:pagePayments,classes:pageClasses,leads:pageLeads,notices:pageNotices,tasks:pageTasks,reports:pageReports,website:pageWebsite,settings:pageSettings,attendance:pageAttendance,notifications:pageNotifications,staffprofile:pageStaffProfile,profile:pageProfile};
function render(){
 if(S.mustChangePassword){
  renderNav();const content=$("content");content.dataset.page="change-password";content.classList.remove("page-enter");
  content.innerHTML=pageChangePassword();void content.offsetWidth;content.classList.add("page-enter");return;
 }
 if(S.mustCompleteProfile){
  renderNav();const content=$("content");content.dataset.page="profile-setup";content.classList.remove("page-enter");
  content.innerHTML=pageProfileSetup();void content.offsetWidth;content.classList.add("page-enter");return;
 }
 if(!PAGES[S.page]||!canPage(S.page)||(!(NAV[S.role]||[]).some(n=>n[0]===S.page)&&!isOwner()&&S.role!=="member"))S.page=isSuper()&&!S.gym?.id?"global":"overview";
 renderNav();
 const content=$("content");content.dataset.page=S.page;content.classList.remove("page-enter");
 content.innerHTML=(PAGES[S.page]||pageOverview)();
 void content.offsetWidth;content.classList.add("page-enter");
 const s=$("search");if(s){s.addEventListener("input",()=>{S.search=s.value;const pos=s.selectionStart;render();const n=$("search");n.focus();n.setSelectionRange(pos,pos)})}
}

/* ---------- Member detail / renewal / freeze / receipt / QR ---------- */
function showModal(title,html){$("modalTitle").textContent=title;$("modalBody").innerHTML=html;$("modal").classList.remove("hidden")}
function memberDetail(id){
 const m=S.data.members.find(x=>x.id===id);if(!m)return;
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
   closeModal();render();toast("Membership renewed till "+fmtD(expiry)+" ✓");showReceipt(pay.id);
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
  if(p){out.plan=p.name;if(!out.expiry_date)out.expiry_date=addDays(out.start_date,Number(p.duration||30))}}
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
 }
 return out;
}
const COLLECTION={member:"members",staff:"staff",plan:"plans",payment:"payments",class:"classes",lead:"leads",notice:"notices",task:"tasks",salary:"salaryPayments",expense:"expenses",inventory:"inventoryItems",event:"events",notification:"notifications",workout:"workoutPlans",diet:"dietPlans",measurement:"bodyMeasurements",progressPhoto:"progressPhotos"};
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
 if(type==="member"||type==="staff"||type==="progressPhoto"){const ph=await photoFromForm(e.target);if(ph)values.photo_url=ph;if(type==="progressPhoto"&&!ph)throw new Error("Choose a progress photo to upload.");}
  if(["workout","diet"].includes(type)&&!isOwner()){values.trainer_id=myStaff()?.id||null;if(!values.trainer_id)throw new Error("Your staff profile is not linked to a trainer record.")}
  if(type==="class"){const cf=e.target.elements.photo_file?.files?.[0];if(cf)values.image_url=await uploadWebsiteImage(cf,"classes")}
 try{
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
  if(type==="payment")showReceipt(savedId);
 }catch(err){alert("Could not save: "+err.message);btn.disabled=false;btn.textContent="Save "+cfg.label}
}
async function deleteRecord(type,id,name){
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
 const nav=e.target.closest("[data-nav]");if(nav){S.page=nav.dataset.nav;S.search="";render();window.scrollTo(0,0);return}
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
 const resetAccount=e.target.closest("[data-reset-account]");if(resetAccount){
  showModal("Reset password — "+(resetAccount.dataset.accountLabel||"account"),`<form id="resetAccountPasswordForm" class="form-grid">
   <input type="hidden" name="account_id" value="${esc(resetAccount.dataset.resetAccount)}">
   <label class="field wide"><span>New password</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
   <p class="muted wide">The existing password is never shown. Share the new password with the account holder directly.</p>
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
   form.reset();await loadAll(false);render();toast("Login created ✓ — Gym ID: "+(S.gym?.code||"")+" · username: "+String(v.username||"").trim().toLowerCase());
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
 if(e.target.id==="resetAccountPasswordForm"){e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form).entries()),btn=form.querySelector('[type="submit"]');
  btn.disabled=true;btn.textContent="Resetting…";
  try{
   await invokeFn("account-admin",{action:"reset_password",account_id:v.account_id,password:String(v.password||"")});
   closeModal();toast("Password reset ✓ — share the new password with the account holder");
  }catch(err){reportErr(err);btn.disabled=false;btn.textContent="Reset password"}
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
 const q=(t,order="created_at")=>sb.from(t).select("*").order(order,{ascending:true});
 const jobs={settings:S.gym?.id?sb.from("settings").select("*").eq("gym_id",S.gym.id).maybeSingle():Promise.resolve({data:null,error:null})};
 if(isOwner()){
  Object.assign(jobs,{
   plans:q("plans"),classes:q("classes"),notices:q("notices"),
   workoutPlans:q("workout_plans"),dietPlans:q("diet_plans"),
   bodyMeasurements:q("body_measurements","measured_on"),progressPhotos:q("progress_photos","taken_on"),
   directory:sb.rpc("member_assigned_trainer"),members:q("members"),payments:q("payments","paid_on"),attendance:q("attendance","checkin_date"),
   bookings:q("class_bookings","booking_date"),leads:q("leads"),tasks:q("tasks"),
   events:q("membership_events"),notifications:q("notifications"),freezeRequests:q("member_freeze_requests"),
   staffAttendance:q("staff_attendance","attendance_date"),salaryPayments:q("salary_payments","paid_on"),
   expenses:q("expenses","expense_date"),inventoryItems:q("inventory_items"),
   posSales:q("pos_sales"),posSaleItems:sb.from("pos_sale_items").select("*"),
   staff:sb.rpc("owner_list_staff")
  });
 }else if(S.role==="staff"){
  jobs.staff=sb.rpc("my_staff_profile");
  if(hasPerm("members"))jobs.members=q("members");
  if(hasPerm("members"))jobs.freezeRequests=q("member_freeze_requests");
  if(hasPerm("payments")||hasPerm("attendance")||hasPerm("notifications")||hasPerm("reports")||hasPerm("plans"))
   jobs.memberSummary=sb.rpc("staff_visible_members");
  if(hasPerm("payments")||hasPerm("reports"))jobs.payments=q("payments","paid_on");
  if(hasPerm("attendance"))jobs.attendance=q("attendance","checkin_date");
  if(hasPerm("classes")){jobs.classes=q("classes");jobs.bookings=q("class_bookings","booking_date")}
  if(hasPerm("leads"))jobs.leads=q("leads");
  if(hasPerm("tasks"))jobs.tasks=q("tasks");
  if(hasPerm("members")||hasPerm("payments")||hasPerm("reports"))jobs.events=q("membership_events");
  if(hasPerm("notifications"))jobs.notifications=q("notifications");
  if(hasPerm("members")||hasPerm("plans"))jobs.plans=q("plans");
  if(hasPerm("plans")){
   jobs.workoutPlans=q("workout_plans");jobs.dietPlans=q("diet_plans");
   jobs.bodyMeasurements=q("body_measurements","measured_on");jobs.progressPhotos=q("progress_photos","taken_on");
  }
  jobs.staffAttendance=q("staff_attendance","attendance_date");
  if(hasPerm("can_view_salary"))jobs.salaryPayments=q("salary_payments","paid_on");
  if(hasPerm("can_view_financials"))jobs.expenses=q("expenses","expense_date");
  if(hasPerm("can_use_pos"))Object.assign(jobs,{inventoryItems:q("inventory_items"),posSales:q("pos_sales"),posSaleItems:sb.from("pos_sale_items").select("*")});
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
   events:q("membership_events"),notifications:q("notifications")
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
 if(isOwner()){S.data.directory=S.data.staff;await fetchAccounts();if(isSuper())await fetchGyms()}
 if(S.role==="staff"&&hasPerm("website")){const wt=await sb.rpc("list_website_trainers");if(!wt.error)S.data.websiteTrainers=wt.data||[]}
 if(errors.length){$("setupBanner").innerHTML="<b>Database setup incomplete.</b> Run <code>supabase/schema.sql</code> in Supabase SQL Editor, then sign in again.<br>"+esc(errors.join(" · "));
  $("setupBanner").classList.remove("hidden")}else $("setupBanner").classList.add("hidden");
 if(S.data.settings?.gym_name&&S.gym)S.gym={...S.gym,name:S.data.settings.gym_name};
 if(show)render();
}
async function enterApp(){
 $("loginScreen").classList.add("hidden");$("appShell").classList.remove("hidden");render();
}
function showLogin(message=""){
 $("appShell").classList.add("hidden");$("loginScreen").classList.remove("hidden");
 if(message){$("loginError").textContent=message;$("loginError").classList.remove("hidden")}
}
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
 await enterApp();await loadAll();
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
$("signOutBtn").onclick=async()=>{clearLoginContext();await sb.auth.signOut();location.reload()};

init();
