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

async function uploadCurrent(userId) {
  const payload = localSnapshot();
  const { error } = await supabase.from(TABLE).upsert({
    user_id: userId, data: payload, updated_at: new Date().toISOString()
  }, { onConflict: "user_id" });
  if (error) throw error;
  status("☁ Synced just now");
}

async function loadOrMigrate(user) {
  if (loadedUser === user.id) return;
  loadedUser = user.id;
  status("☁ Checking cloud data…");
  const { data, error } = await supabase.from(TABLE)
    .select("data, updated_at").eq("user_id", user.id).maybeSingle();
  if (error) { loadedUser = null; status("Cloud error — local data safe"); console.error(error); alert("Could not load your cloud checklist: " + error.message); return; }
  if (data?.data) {
    // Preserve the browser's current copy before switching to the account's cloud copy.
    try { localStorage.setItem("rschecklist-v2.pre-cloud-backup", JSON.stringify(localSnapshot())); } catch (_) {}
    syncing = true;
    try { window.RSChecklist.setRoot(data.data); }
    finally { syncing = false; }
    syncReady = true;
    status("☁ Cloud checklist loaded");
  } else {
    // First sign-in: move the existing local checklist into this Discord account.
    await uploadCurrent(user.id);
    syncReady = true;
    status("☁ Local checklist backed up to cloud");
  }
}

async function handleSession(session) {
  const user = session?.user || null;
  showAccount(user);
  if (!user) { loadedUser = null; status("Local only · not signed in"); return; }
  if (loadedUser === user.id) return;
  try { await loadOrMigrate(user); }
  catch (e) { loadedUser = null; status("Sync failed — local data safe"); console.error(e); alert("Cloud sync failed: " + e.message); }
}

if (!configured) {
  btn.addEventListener("click", () => alert("To enable Discord sync, create a Supabase project, enable Discord under Authentication → Providers, then paste your Supabase Project URL and publishable key into the constants in config.js. Follow the setup notes provided with this file."));
  status("Set up Supabase to enable sync");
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
    // Defer work outside Supabase's auth callback to avoid locking its auth client.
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
      catch (e) { status("Sync failed · changes saved locally"); console.error(e); }
    }, 650);
  });
  // Retry pending local edits automatically after an offline period.
  window.addEventListener("online", async () => {
    if (!activeUser || !syncReady) return;
    try { await uploadCurrent(activeUser.id); }
    catch (e) { status("Still offline · changes remain on this device"); console.error(e); }
  });
}
