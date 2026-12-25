// Live website content from Supabase public views + free-trial leads.
// If the database is not set up yet, the static page content stays as-is.
(function(){
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const MENU_KEY="7df_show_management_menu";
 const applyMenuVisibility=show=>{document.documentElement.classList.toggle("management-hidden",show===false);
  try{localStorage.setItem(MENU_KEY,show===false?"0":"1")}catch(e){}};
 try{applyMenuVisibility(localStorage.getItem(MENU_KEY)!=="0")}catch(e){}
 const DAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
 async function init(){
  if(!window.supabase||!window.SUPABASE_URL)return;
  const sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY);
  // Free-trial form -> leads table (owner/staff see it in the app)
  const form=document.getElementById("trialForm");
  if(form)form.addEventListener("submit",async e=>{
   e.preventDefault();const btn=form.querySelector("[type=submit]");btn.disabled=true;btn.textContent="Sending…";
   const v=Object.fromEntries(new FormData(form).entries());
   const {error}=await sb.from("leads").insert({name:v.name,phone:v.phone,email:v.email||null,
     interest:v.interest||null,message:v.message||null,preferred_date:v.preferred_date||null,source:"Website"});
   const msg=document.getElementById("trialMsg");
   if(error){msg.textContent="Could not send right now — please call or visit the gym. ("+error.message+")";btn.disabled=false;btn.textContent="Send request"}
   else{form.reset();msg.textContent="Thanks! Your free-trial request is saved — the gym will contact you soon. ✓";btn.textContent="Request sent ✓"}
   msg.classList.remove("hidden");
  });
  const [settings,plans,classes,trainers,notices]=await Promise.all([
   sb.from("public_settings").select("*").maybeSingle(),
   sb.from("public_plans").select("*").order("price"),
   sb.from("public_classes").select("*").order("weekday"),
   sb.from("public_trainers").select("*"),
   sb.from("public_notices").select("*").order("created_at",{ascending:false}).limit(3)]);
  const g=settings.data;
  if(g&&typeof g.show_management_menu==="boolean")applyMenuVisibility(g.show_management_menu);
  if(g){document.querySelectorAll("[data-gym-name]").forEach(el=>el.textContent=g.gym_name||el.textContent);
   const set=(id,val)=>{const el=document.getElementById(id);if(el&&val)el.textContent=val};
   set("gymAddress",g.address);set("gymPhone",g.phone);set("gymHours",g.hours);
   const strip=document.getElementById("contactStrip");
   if(strip&&(g.phone||g.address||g.hours)){strip.innerHTML=
     [g.address&&"📍 "+esc(g.address),g.phone&&"📞 "+esc(g.phone),g.hours&&"◷ "+esc(g.hours)].filter(Boolean).join("<span>·</span>");
     strip.classList.remove("hidden")}}
  const livePlans=document.getElementById("livePlans");
  if(livePlans&&plans.data?.length){livePlans.innerHTML=plans.data.map((p,i)=>`
   <article class="plan ${i===1?"hot":""}">${i===1?'<span class="ribbon">POPULAR</span>':""}
   <h3>${esc(p.name.toUpperCase())}</h3><p class="price">₹${Number(p.price).toLocaleString("en-IN")}<small>/${p.duration} days</small></p>
   ${p.description?`<p>${esc(p.description)}</p>`:""}<ul>${String(p.features||"").split(",").filter(Boolean).map(f=>`<li>${esc(f.trim())}</li>`).join("")}</ul>
   <a class="btn ${i===1?"btn-lime":"btn-line"} btn-block" href="visit.html">Choose ${esc(p.name)}</a></article>`).join("");
   document.getElementById("examplePlans")?.classList.add("hidden");
   document.getElementById("plansNote")?.classList.add("hidden");}
  const liveClasses=document.getElementById("liveClasses");
  if(liveClasses&&classes.data?.length){liveClasses.innerHTML=
   `<div class="sec-head"><p class="kicker">LIVE SCHEDULE</p><h2>This week at the gym.</h2></div><div class="grid3">`+
   classes.data.map(c=>`<div class="card spot"><div class="card-img c3"><span>${esc(DAYS[c.weekday])}</span></div>
    <h3>${esc(c.name)}</h3><p>${String(c.starts_at).slice(0,5)}${c.ends_at?"–"+String(c.ends_at).slice(0,5):""}${c.trainer_name?" · "+esc(c.trainer_name):""}</p>
    ${c.description?`<p>${esc(c.description)}</p>`:""}</div>`).join("")+"</div>";
   liveClasses.classList.remove("hidden");}
  const liveTrainers=document.getElementById("liveTrainers");
  if(liveTrainers&&trainers.data?.length){liveTrainers.innerHTML=trainers.data.map((t,i)=>`
   <article class="trainer"><div class="trainer-img t${(i%3)+1}"><span>${esc(t.name.split(" ").map(x=>x[0]).join(""))}</span></div>
   <div class="trainer-info"><h3>${esc(t.name)}</h3><p class="kicker lime">${esc((t.specialty||t.role||"Coach").toUpperCase())}</p>
   ${t.bio?`<p>${esc(t.bio)}</p>`:""}</div></article>`).join("");
   document.getElementById("exampleTrainers")?.classList.add("hidden");
   document.getElementById("trainersNote")?.classList.add("hidden");}
  const liveNotices=document.getElementById("liveNotices");
  if(liveNotices&&notices.data?.length){liveNotices.innerHTML=
   `<div class="sec-head"><p class="kicker">GYM NOTICES</p><h2>Latest updates.</h2></div><div class="grid3">`+
   notices.data.map(n=>`<div class="card spot"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join("")+"</div>";
   liveNotices.classList.remove("hidden");}
 }
 document.addEventListener("DOMContentLoaded",init);
})();
