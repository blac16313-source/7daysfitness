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
  const sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  // Public login popup -> Google OAuth; sessions persist across the public site and /app/.
  const loginModal=document.getElementById("loginModal"),homeGoogle=document.getElementById("homeGoogleLogin"),loginStatus=document.getElementById("homeLoginStatus");
  const openLogin=()=>{if(!loginModal)return;loginModal.classList.add("open");loginModal.setAttribute("aria-hidden","false");document.body.style.overflow="hidden";};
  const closeLogin=()=>{if(!loginModal)return;loginModal.classList.remove("open");loginModal.setAttribute("aria-hidden","true");document.body.style.overflow="";};
  document.querySelectorAll("[data-open-login]").forEach(el=>el.addEventListener("click",e=>{e.preventDefault();openLogin();}));
  document.querySelectorAll("[data-close-login]").forEach(el=>el.addEventListener("click",closeLogin));
  document.addEventListener("keydown",e=>{if(e.key==="Escape")closeLogin()});
  let existingSession=null;
  const sessionResult=await sb.auth.getSession();existingSession=sessionResult.data?.session||null;
  if(existingSession&&homeGoogle){homeGoogle.querySelectorAll("span")[1].textContent="Signed in";if(loginStatus)loginStatus.textContent="Signed in as "+(existingSession.user.email||"your Google account")+". Your session will be remembered on this device.";}
  if(homeGoogle)homeGoogle.addEventListener("click",async()=>{
   if(existingSession){if(loginStatus)loginStatus.textContent="You are signed in as "+(existingSession.user.email||"your Google account")+". Your session is remembered on this device.";homeGoogle.querySelectorAll("span")[1].textContent="Signed in";return}
   homeGoogle.disabled=true;homeGoogle.querySelectorAll("span")[1].textContent="Connecting to Google…";
   if(loginStatus)loginStatus.textContent="Opening secure Google sign-in…";
   const {error}=await sb.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+"/"}});
   if(error){if(loginStatus)loginStatus.textContent=error.message;homeGoogle.disabled=false;homeGoogle.querySelectorAll("span")[1].textContent="Try Google sign-in again";}
  });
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
   sb.from("public_plans").select("*").order("sort_order",{ascending:true,nullsFirst:false}).order("price"),
   sb.from("public_classes").select("*").order("weekday"),
   sb.from("public_trainers").select("*").order("website_sort",{ascending:true,nullsFirst:false}),
   sb.from("public_notices").select("*").order("created_at",{ascending:false}).limit(3)]);
  let plansData=plans.data,trainersData=trainers.data;
  if(plans.error)plansData=(await sb.from("public_plans").select("*").order("price")).data;
  if(trainers.error)trainersData=(await sb.from("public_trainers").select("*")).data;
  const g=settings.data;
  if(g&&typeof g.show_management_menu==="boolean")applyMenuVisibility(g.show_management_menu);
  if(g){document.querySelectorAll("[data-gym-name]").forEach(el=>el.textContent=g.gym_name||el.textContent);
   const set=(id,val)=>{const el=document.getElementById(id);if(el&&val)el.textContent=val};
   set("gymAddress",g.address);set("homeGymAddress",g.address||"Visit the club");set("homeGymAddressNote",g.address?"Find the club and plan your route.":"The gym address will appear here once added by the team.");set("homeGymHours",g.hours||"Open seven days");set("homeGymHoursNote",g.hours?"Current opening hours":"Ask the team to confirm the timings.");set("homeGymPhone",g.phone||"Talk to the team");set("homeGymPhoneNote",g.phone?"Call the club for membership and visit enquiries.":"Phone and WhatsApp details will appear here once added.");if(g.address){const m=document.getElementById("gymMap");if(m){m.src="https://www.google.com/maps?q="+encodeURIComponent(g.address)+"&output=embed";document.getElementById("mapPlaceholder")?.classList.add("hidden");}}set("gymPhone",g.phone);set("gymHours",g.hours);
   const hh=document.getElementById("heroHeadline");
   if(hh&&g.hero_headline)hh.innerHTML=String(g.hero_headline).split(/\n+/).filter(Boolean).map((l,i)=>`<span class="line-mask"><span class="${i===1?"outline-word":i===2?"lime":""}">${esc(l)}</span></span>`).join("");
   set("heroSubtext",g.hero_subtext);
   const hp=document.getElementById("heroPhoto");
   if(hp&&g.hero_image_url)hp.style.backgroundImage=`linear-gradient(180deg,transparent 35%,rgba(0,0,0,.72)),url("${String(g.hero_image_url).replace(/"/g,"%22")}")`;
   document.querySelectorAll("[data-trial-heading]").forEach(el=>{if(g.trial_heading)el.textContent=g.trial_heading});
   document.querySelectorAll("[data-trial-text]").forEach(el=>{if(g.trial_text)el.textContent=g.trial_text});
   document.querySelectorAll("[data-trial-button]").forEach(el=>{if(g.trial_button_text)el.textContent=g.trial_button_text});
   const strip=document.getElementById("contactStrip");
   if(strip&&(g.phone||g.address||g.hours||g.whatsapp||g.instagram)){strip.innerHTML=
     [g.address&&"📍 "+esc(g.address),g.phone&&"📞 "+esc(g.phone),g.hours&&"◷ "+esc(g.hours),g.whatsapp&&"WhatsApp "+esc(g.whatsapp),g.instagram&&"Instagram "+esc(g.instagram)].filter(Boolean).join("<span>·</span>");
     strip.classList.remove("hidden")}}
  const livePlans=document.getElementById("livePlans");
  if(livePlans&&plansData?.length){livePlans.innerHTML=plansData.map((p,i)=>{const hot=p.is_popular===true||(p.is_popular===undefined&&i===1);return `
    <article class="home-plan-card ${hot?"featured":""}">${hot?'<span class="ribbon">MEMBER FAVOURITE</span>':""}
    <h3>${esc(p.name)}</h3><p class="price">₹${Number(p.price).toLocaleString("en-IN")}<small> / ${p.duration} days</small></p>
    ${p.description?`<p>${esc(p.description)}</p>`:""}<ul>${String(p.features||"").split(",").filter(Boolean).map(f=>`<li>${esc(f.trim())}</li>`).join("")}</ul>
    <a class="btn ${hot?"btn-lime":"btn-line"}" href="visit.html">Ask about this plan ↗</a></article>`}).join("");
    document.getElementById("examplePlans")?.classList.add("hidden");
    document.getElementById("plansNote")?.classList.add("hidden");}
  const liveClasses=document.getElementById("liveClasses");
  if(liveClasses&&classes.data?.length){liveClasses.innerHTML=
   `<div class="sec-head"><p class="kicker">LIVE SCHEDULE</p><h2>This week at the gym.</h2></div><div class="grid3">`+
   classes.data.map((c,i)=>`<div class="card spot"><div class="card-img c${(i%4)+1}${c.image_url?" has-photo":""}" ${c.image_url?`style="background-image:linear-gradient(180deg,transparent,rgba(0,0,0,.55)),url(\'${esc(c.image_url)}\');background-size:cover;background-position:center"`:""}><span>${esc(DAYS[c.weekday])}</span></div>
    <h3>${esc(c.name)}</h3><p>${String(c.starts_at).slice(0,5)}${c.ends_at?"–"+String(c.ends_at).slice(0,5):""}${c.trainer_name?" · "+esc(c.trainer_name):""}</p>
    ${c.description?`<p>${esc(c.description)}</p>`:""}</div>`).join("")+"</div>";
   liveClasses.classList.remove("hidden");}
  if(trainersData?.length){const html=trainersData.map(t=>`
    <article class="home-coach-card reveal in"><div class="home-coach-photo" ${t.photo_url?`style="background-image:linear-gradient(180deg,transparent 45%,rgba(25,20,15,.45)),url('${esc(t.photo_url)}');background-size:cover;background-position:center`:""}></div>
    <div class="home-coach-info"><small>${esc(t.specialty||t.role||"Coach")}</small><h3>${esc(t.name)}</h3>${t.bio?`<p>${esc(t.bio)}</p>`:""}</div></article>`).join("");
    document.querySelectorAll(".live-trainers").forEach(el=>el.innerHTML=html);
    document.getElementById("exampleTrainers")?.classList.add("hidden");
    document.getElementById("homeExampleTrainers")?.classList.add("hidden");
    document.getElementById("trainersNote")?.classList.add("hidden");}
  const liveNotices=document.getElementById("liveNotices");
  if(liveNotices&&notices.data?.length){liveNotices.innerHTML=
   `<div class="sec-head"><p class="kicker">GYM NOTICES</p><h2>Latest updates.</h2></div><div class="grid3">`+
   notices.data.map(n=>`<div class="card spot"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join("")+"</div>";
   liveNotices.classList.remove("hidden");}
 }
 document.addEventListener("DOMContentLoaded",init);
})();
