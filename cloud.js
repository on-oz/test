import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TABLE } from "./config.js";
const btn = document.getElementById("cloudAuthBtn");
const statusEl = document.getElementById("cloudStatus");
const configured = SUPABASE_URL.includes("YOUR_PROJECT_REF") === false &&
  SUPABASE_PUBLISHABLE_KEY !== "YOUR_SUPABASE_PUBLISHABLE_KEY";
let supabase = null, activeUser = null, saveTimer = null, loadedUser = null, syncing = false, syncReady = false;

function status(message) { statusEl.textContent = message; }
function localSnapshot() { return window.RSChecklist.getRoot(); }
function showAccount(user) {
  activeUser = user || null;
  if (!user) syncReady = false;
  btn.textContent = user ? "☁ Sign out" : "☁ Connect Discord";
  btn.title = user ? `Signed in as ${user.user_metadata?.full_name || user.email || "Discord user"}` : "Sign in with Discord and sync this checklist";
}

let base=null, revision=null, busy=false, pending=false;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function merge(b,l,r){
  if(same(l,b))return r;if(same(r,b)||same(l,r))return l;
  if(object(l)&&object(r)&&(object(b)||b===undefined)){
    const out={};for(const k of new Set([...Object.keys(b||{}),...Object.keys(l),...Object.keys(r)])){
      const v=merge(b?.[k],l[k],r[k]);if(v!==undefined)Object.defineProperty(out,k,{value:v,enumerable:true,writable:true,configurable:true});
    }return out;
  }
  throw new Error('Conflicting changes on another device');
}
const cacheKey=id=>'rschecklist-sync-base:'+id;
function remember(id,data,rev){base=data;revision=rev;try{localStorage.setItem(cacheKey(id),JSON.stringify({data,rev}))}catch(_){} }
async function readCloud(id){const {data,error}=await supabase.from(TABLE).select('data, updated_at').eq('user_id',id).maybeSingle();if(error)throw error;return data}
async function uploadCurrent(userId){
  if(busy){pending=true;return}busy=true;
  try{
    for(let attempt=0;attempt<4;attempt++){
      if(activeUser?.id!==userId)return;
      const local=localSnapshot(), remote=await readCloud(userId);
      if(activeUser?.id!==userId)return;
      const payload=remote?(base?merge(base,local,remote.data):remote.data):local;
      const stamp=new Date().toISOString();
      let q=remote?supabase.from(TABLE).update({data:payload,updated_at:stamp}).eq('user_id',userId).eq('updated_at',remote.updated_at):supabase.from(TABLE).insert({user_id:userId,data:payload,updated_at:stamp});
      const {data,error}=await q.select('updated_at');if(error){if(error.code==='23505')continue;throw error}if(!data?.length)continue;
      if(activeUser?.id!==userId)return;
      const latest=localSnapshot();remember(userId,payload,data[0].updated_at);
      const combined=merge(local,latest,payload);
      if(!same(combined,latest)){syncing=true;try{window.RSChecklist.setRoot(combined)}finally{syncing=false}}
      if(!same(localSnapshot(),payload))pending=true;
      status('☁ Synced just now');return;
    }throw new Error('Cloud changed during sync; retry later');
  }catch(e){status('☁ Sync paused · local changes kept');console.error(e);throw e}
  finally{busy=false;if(pending){pending=false;clearTimeout(saveTimer);saveTimer=setTimeout(()=>{if(activeUser?.id===userId&&syncReady)uploadCurrent(userId).catch(console.error)},650)}}
}
async function loadOrMigrate(user){
  if(loadedUser===user.id)return;loadedUser=user.id;syncReady=false;base=null;revision=null;
  status('☁ Checking cloud data…');const remote=await readCloud(user.id);if(activeUser?.id!==user.id)return;
  if(remote){
    const local=localSnapshot();let previous=null;try{previous=JSON.parse(localStorage.getItem(cacheKey(user.id)))}catch(_){}
    let payload=remote.data;
    if(previous?.data){try{payload=merge(previous.data,local,remote.data)}catch(e){remember(user.id,previous.data,previous.rev);syncReady=true;status('☁ Conflict · local changes kept');return}}
    try{localStorage.setItem('rschecklist-v2.pre-cloud-backup',JSON.stringify(local))}catch(_){}
    remember(user.id,remote.data,remote.updated_at);syncing=true;try{window.RSChecklist.setRoot(payload)}finally{syncing=false}
  }
  syncReady=true;await uploadCurrent(user.id);
}

async function handleSession(session) {
  const user = session?.user || null;
  showAccount(user);
  if (!user) { clearTimeout(saveTimer); base=null; loadedUser = null; status("Local only · not signed in"); return; }
  if (loadedUser === user.id) return;
  try { await loadOrMigrate(user); }
  catch (e) { loadedUser = null; status("Sync failed — local data safe"); console.error(e); alert("Cloud sync failed: " + e.message); }
}

if (!configured) {
  btn.addEventListener("click", () => alert("Database not synced."));
  status("Set up cloud to enable sync");
} else {
  supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      if (activeUser) {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "discord",
          options: { redirectTo: window.location.origin + window.location.pathname }
        });
        if (error) throw error;
      }
    } catch (e) { status("Sign-in error"); alert("Discord sign-in failed: " + e.message); }
    finally { btn.disabled = false; }
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(() => handleSession(session));
  });
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) { status("Could not check sign-in"); console.error(error); }
    else handleSession(data.session);
  });
  window.addEventListener("rschecklist:save", () => {
    if (!activeUser || !syncReady || syncing) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await uploadCurrent(activeUser.id); }
      catch (e) { status("Sync paused · local changes kept"); console.error(e); }
    }, 650);
  });
  // Retry pending local edits automatically after an offline period.
  window.addEventListener("online", async () => {
    if (!activeUser || !syncReady) return;
    try { await uploadCurrent(activeUser.id); }
    catch (e) { status("Still offline · changes remain on this device"); console.error(e); }
  });
}
