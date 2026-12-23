/* Mijn Wijnkelder V5 - Supabase bridge voor V4.
   Opslag: paul-wijnkelder-prototype-v1, veld: {wines:[],logs:[]}.
   Eerste uitwisseling is altijd handmatig; hierna wordt periodiek gesynchroniseerd.
   Bij conflicten stopt de synchronisatie om gegevensverlies te voorkomen. */
(() => {
  'use strict';
  const URL = 'https://ppoichbvjmgpllfmjuxx.supabase.co';
  const KEY = 'sb_publishable_oyeSpFbPpoOay1KQ3ZpzYg_72yy7od7';
  const DATA_KEY = 'paul-wijnkelder-prototype-v1';
  const prefix = 'wijnkelder-v5:';
  let client, user, revision = null, baseline = null, active = false, busy = false, lastPoll = 0;
  const root = document.createElement('section');
  root.className = 'panel';
  root.style.cssText = 'max-width:1000px;margin:10px auto 20px;padding:15px';
  root.innerHTML = `<h2>☁️ Cloudsync</h2>
    <p id="sync-state" role="status">Verbinding voorbereiden…</p>
    <div id="sync-login">
      <label for="sync-email">E-mailadres</label><input id="sync-email" type="email" autocomplete="email">
      <label for="sync-pass">Wachtwoord</label><input id="sync-pass" type="password" autocomplete="current-password">
      <div class="actions"><button type="button" id="sync-signin" class="primary">Inloggen</button>
      <button type="button" id="sync-signup">Account aanmaken</button></div>
    </div>
    <div id="sync-actions" hidden>
      <p id="sync-account" class="muted"></p>
      <div class="actions"><button type="button" id="sync-upload" class="primary">Mijn gegevens naar cloud</button>
      <button type="button" id="sync-download">Gegevens uit cloud ophalen</button>
      <button type="button" id="sync-check">Nu synchroniseren</button>
      <button type="button" id="sync-signout">Uitloggen</button></div>
      <p class="muted">Eerste upload/overdracht is handmatig. Daarna worden wijzigingen automatisch gecontroleerd. Maak vooraf een JSON-back-up via Gegevens.</p>
    </div>`;
  const main = document.querySelector('main');
  if (!main) return;
  main.insertBefore(root, main.querySelector('footer'));
  const el = id => root.querySelector('#' + id);
  const state = text => { el('sync-state').textContent = text; };
  const valid = x => x && typeof x === 'object' && Array.isArray(x.wines) && Array.isArray(x.logs);
  const local = () => { try { const x = JSON.parse(localStorage.getItem(DATA_KEY) || 'null'); return valid(x) ? x : {wines:[],logs:[]}; } catch { return {wines:[],logs:[]}; } };
  const snapshot = () => JSON.stringify(local());
  const setting = suffix => prefix + user.id + ':' + suffix;
  function remember() {
    localStorage.setItem(setting('revision'), String(revision));
    localStorage.setItem(setting('baseline'), baseline);
    localStorage.setItem(setting('active'), active ? '1' : '0');
  }
  function restoreSettings() {
    const rev = localStorage.getItem(setting('revision'));
    revision = rev === null ? null : Number(rev);
    baseline = localStorage.getItem(setting('baseline'));
    active = localStorage.getItem(setting('active')) === '1' && revision !== null && baseline !== null;
  }
  async function remote() {
    const {data,error} = await client.from('wijnkelder_sync').select('data,revision').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  }
  function applyCloud(data) {
    if (!valid(data)) throw new Error('De cloudgegevens hebben niet het verwachte formaat.');
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  }
  async function upload(force = false) {
    const value = local();
    if (!valid(value)) throw new Error('Ongeldige lokale gegevens.');
    const current = await remote();
    if (current && (!force || active) && current.revision !== revision) {
      active = false; remember();
      throw new Error('Cloud is ondertussen veranderd. Upload gestopt. Kies eerst welke versie behouden moet blijven.');
    }
    if (!current && active && revision !== null) throw new Error('Cloudrecord ontbreekt. Controleer de database.');
    let result;
    if (!current) {
      result = await client.from('wijnkelder_sync').insert({user_id:user.id,data:value,revision:1});
      revision = 1;
    } else {
      const next = Number(current.revision) + 1;
      result = await client.from('wijnkelder_sync')
        .update({data:value, revision:next, updated_at:new Date().toISOString()})
        .eq('user_id',user.id).eq('revision',current.revision).select('revision');
      if (!result.error && (!result.data || result.data.length !== 1)) throw new Error('Gelijktijdige wijziging: upload gestopt.');
      revision = next;
    }
    if (result.error) throw result.error;
    baseline = snapshot(); active = true; remember();
    state('✓ Gegevens veilig naar de cloud verzonden.');
  }
  async function download(force = false) {
    const current = await remote();
    if (!current) throw new Error('Er staan nog geen gegevens in de cloud. Upload eerst vanaf je laptop.');
    if (!valid(current.data)) throw new Error('Cloudgegevens zijn ongeldig.');
    if (!force && active && snapshot() !== baseline) throw new Error('Er zijn lokale wijzigingen. Download gestopt.');
    applyCloud(current.data);
    revision = Number(current.revision); baseline = snapshot(); active = true; remember();
    state('✓ Cloudgegevens opgehaald. App opnieuw laden…');
    window.location.reload(); // De bestaande V4-app bewaart haar db in een afgesloten functie.
  }
  async function cycle() {
    if (!active || !user || busy || document.hidden || document.querySelector('dialog[open]')) return;
    busy = true;
    try {
      const currentSnapshot = snapshot();
      const current = await remote();
      if (!current) throw new Error('Cloudrecord ontbreekt.');
      const remoteChanged = Number(current.revision) !== revision;
      const localChanged = currentSnapshot !== baseline;
      if (remoteChanged && localChanged) {
        active = false; remember();
        throw new Error('Conflict: op twee toestellen gewijzigd. Automatische sync gepauzeerd. Maak een back-up en kies handmatig de juiste versie.');
      }
      if (remoteChanged) await download();
      else if (localChanged) await upload();
      else state('✓ Cloudsync actief. Alles bijgewerkt.');
    } catch (e) { state('⚠ ' + (e.message || e)); }
    finally { busy = false; }
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    try { await action(); } catch (e) { state('⚠ ' + (e.message || e)); }
    finally { busy = false; }
  }
  async function showUser(newUser) {
    user = newUser;
    el('sync-login').hidden = !!user;
    el('sync-actions').hidden = !user;
    if (!user) {active = false; state('Log in om je wijnkelder te synchroniseren.');return;}
    el('sync-account').textContent = 'Ingelogd als ' + user.email;
    restoreSettings();
    state(active ? '✓ Cloudsync actief.' : 'Kies op het eerste toestel Mijn gegevens naar cloud. Op je iPhone: Gegevens uit cloud ophalen.');
  }
  async function loadLibrary() {
    if (window.supabase && typeof window.supabase.createClient === 'function') return window.supabase;
    return new Promise((resolve,reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
      s.onload = () => window.supabase?.createClient ? resolve(window.supabase) : reject(new Error('Supabase-bibliotheek niet geladen.'));
      s.onerror = () => reject(new Error('Supabase-bibliotheek niet bereikbaar.'));
      document.head.appendChild(s);
    });
  }
  el('sync-signin').onclick = () => run(async () => {
    const {data,error} = await client.auth.signInWithPassword({email:el('sync-email').value.trim(),password:el('sync-pass').value});
    if (error) throw error;
    await showUser(data.user);
    el('sync-pass').value = '';
  });
  el('sync-signup').onclick = () => run(async () => {
    const {data,error} = await client.auth.signUp({email:el('sync-email').value.trim(),password:el('sync-pass').value});
    if (error) throw error;
    el('sync-pass').value = '';
    if (data.session?.user) await showUser(data.session.user);
    else state('Controleer je mailbox en bevestig je e-mailadres, daarna kun je inloggen.');
  });
  el('sync-signout').onclick = () => run(async () => {
    const {error} = await client.auth.signOut(); if (error) throw error; await showUser(null);
  });
  el('sync-upload').onclick = () => run(async () => {
    if (!confirm('Deze actie kan de cloudgegevens vervangen. Heb je een JSON-back-up gemaakt en wil je de lokale gegevens als hoofdversie gebruiken?')) return;
    // Eerste upload mag alleen overschrijven na expliciete keuze.
    const r = await remote();
    if (r && !confirm('Er bestaan al cloudgegevens. Deze echt volledig vervangen door de lokale versie?')) return;
    if (!r) { revision = null; }
    else { revision = Number(r.revision); }
    await upload(true);
  });
  el('sync-download').onclick = () => run(async () => {
    if (!confirm('Eerst een JSON-back-up maken! De gegevens op dit toestel worden VOLLEDIG vervangen door cloudgegevens. Doorgaan?')) return;
    await download(true);
  });
  el('sync-check').onclick = () => { if (!active) state('Kies eerst een eerste upload of download.'); else cycle(); };
  setInterval(cycle, 12000);
  window.addEventListener('focus', cycle);
  loadLibrary().then(async lib => {
    client = lib.createClient(URL,KEY);
    const {data,error} = await client.auth.getUser();
    if (error && !/session missing/i.test(error.message || '')) state('⚠ ' + error.message);
    await showUser(data?.user || null);
    // Alleen loginstatus bijwerken; geen databasecalls in onAuthStateChange callback.
    client.auth.onAuthStateChange((_event,session) => {
      if (!session?.user && user) showUser(null);
    });
  }).catch(e => state('⚠ ' + e.message));
})();
