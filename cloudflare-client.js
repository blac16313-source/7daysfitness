(function(){
 async function request(path,opt){
  opt=opt||{};const isForm=opt.body instanceof FormData;
  const res=await fetch("/api"+path,{method:opt.method||"GET",credentials:"same-origin",headers:isForm?{}:{"content-type":"application/json"},body:isForm?opt.body:opt.body?JSON.stringify(opt.body):undefined});
  const ct=res.headers.get("content-type")||"",data=ct.includes("json")?await res.json():await res.text();
  if(!res.ok)throw new Error(data?.error||data?.message||("Request failed ("+res.status+")"));return data;
 }
 function from(table){
  let action="select",values=null,filters={},order="",ascending=true,limit=500,one=false,maybe=false;
  const q={
   select:function(){return q;},order:function(field,opts){order=field;ascending=!(opts&&opts.ascending===false);return q;},
   eq:function(field,value){filters[field]=value;return q;},limit:function(n){limit=Math.max(1,Math.min(500,Number(n)||500));return q;},insert:function(v){action="insert";values=v;return q;},
   update:function(v){action="update";values=v;return q;},upsert:function(v){action="upsert";values=v;return q;},
   delete:function(){action="delete";return q;},single:function(){one=true;maybe=false;return q;},maybeSingle:function(){one=true;maybe=true;return q;},
   then:function(resolve,reject){return run().then(resolve,reject);},catch:function(reject){return run().catch(reject);}
  };
  async function run(){
   try{
    let path="/db/"+encodeURIComponent(table),opt={};
    if(action==="select"){const p=new URLSearchParams();if(order){p.set("order",order);p.set("ascending",String(ascending));}p.set("limit",String(limit));Object.keys(filters).forEach(k=>p.set("eq_"+k,String(filters[k])));path+="?"+p.toString();}
    else if(action==="delete"){opt.method="DELETE";const p=new URLSearchParams();Object.keys(filters).forEach(k=>p.set("eq_"+k,String(filters[k])));path+="?"+p.toString();}else{opt.method=action==="update"?"PATCH":"POST";opt.body={action:action,values:values||{},filters:filters,upsert:action==="upsert"};}
    const r=await request(path,opt);let data=r.data??null;if(one&&Array.isArray(data))data=data[0]??null;if(one&&!data&&!maybe)throw new Error("Expected one record, but none was returned.");return {data:data,error:null};
   }catch(e){return {data:null,error:{message:e.message||String(e)}};}
  }
  return q;
 }
 const client={
  from:from,
  rpc:function(name,args){return request("/rpc/"+encodeURIComponent(name),{method:"POST",body:args||{}}).then(r=>({data:r.data??null,error:null})).catch(e=>({data:null,error:{message:e.message}}));},
  functions:{invoke:function(name,opt){return request("/functions/"+encodeURIComponent(name),{method:"POST",body:(opt||{}).body||{}}).then(r=>({data:r,error:null})).catch(e=>({data:null,error:{message:e.message}}));}},
  storage:{from:function(bucket){return {upload:function(path,file){const f=new FormData();f.append("file",file);return request("/storage/"+path.split("/").map(encodeURIComponent).join("/"),{method:"POST",body:f}).then(r=>({data:r.data,error:null})).catch(e=>({data:null,error:{message:e.message}}));},getPublicUrl:function(path){return {data:{publicUrl:"/api/storage/"+path.split("/").map(encodeURIComponent).join("/")}};}};}},
  auth:{
   getSession:async function(){try{const r=await request("/auth/session");return {data:r.data,error:null};}catch(e){return {data:{session:null},error:{message:e.message}};}},
   signInWithPassword:async function(v){try{const r=await request("/auth/login",{method:"POST",body:{username:v.email,password:v.password}});return {data:r.data,error:null};}catch(e){return {data:{session:null},error:{message:e.message}};}},
   signOut:async function(){try{await request("/auth/logout",{method:"POST",body:{}});return {error:null};}catch(e){return {error:{message:e.message}};}}
  }
 };
 window.supabase={createClient:function(){return client;}};
})();