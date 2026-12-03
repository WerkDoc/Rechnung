/*
 * RepairMobile Werkbank – App-Logik
 * Läuft als normales Browser-Skript. Daten liegen im localStorage dieses Browsers
 * (Backup/Wiederherstellen unter Einstellungen). Läuft die Seite als Claude-Artifact,
 * wird zusätzlich der Konto-Speicher genutzt.
 */
import BRAND_LOGO from "../assets/brandLogo.js";
import { zeichneRechnung, belegDaten, belegSummen, empfaengerZeilen, positionsTitel, positionsText, leistungsArt, garantieHinweis, GARANTIE_STANDARD } from "./rechnungPdf.js";
import qrcode from "qrcode-generator";

// QR-Matrix für den GiroCode (UTF-8, Fehlerkorrektur M – wie von der EPC-Richtlinie empfohlen)
function qrMatrix(text){ qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"]; const q=qrcode(0,"M"); q.addData(text,"Byte"); q.make(); return { n:q.getModuleCount(), dark:(r,c)=>q.isDark(r,c) }; }

/* Datei speichern: im Claude-Artifact über dessen Download-Funktion,
   sonst Teilen-Menü (iPhone/Android, z. B. WhatsApp, Mail, Dateien) oder normaler Download. */
async function getDownloader(){
  if (window.claude?.use) {
    const d = await window.claude.use("downloads").catch(() => null);
    if (d) return d;
  }
  return {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      try {
        const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
        const touch = matchMedia("(pointer: coarse)").matches;
        if (touch && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return { status: "saved" };
        }
      } catch (e) {
        if (e && e.name === "AbortError") throw { code: "cancelled" };
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { status: "saved" };
    }
  };
}

let started = false;
export function startApp(){
  if (started) return;
  started = true;
  /* ---------- helpers ---------- */
  const $ = (s, el=document) => el.querySelector(s);
  const $$ = (s, el=document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const eur = n => new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(+n||0);
  const pad = n => String(n).padStart(2,"0");
  const pad4 = n => String(n).padStart(4,"0");
  const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const today = () => isoDay(new Date());
  const nowStamp = () => { const d=new Date(); return `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const deDate = s => { if(!s) return ""; const [y,m,d]=s.slice(0,10).split("-"); return `${d}.${m}.${y}`; };
  const deStamp = s => s ? `${s.slice(11,16)}, ${deDate(s)}` : "";
  const longDate = s => new Date(s.slice(0,10)+"T12:00").toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const addDays = (s,n) => { const d=new Date(s+"T12:00"); d.setDate(d.getDate()+n); return isoDay(d); };
  const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  const parseNum = v => { let s=String(v??"").trim(); if(s.includes(",")) s=s.replace(/\./g,"").replace(",","."); const n=parseFloat(s); return isNaN(n)?0:n; };
  const numIn = n => (n===""||n==null) ? "" : String(Math.round(+n*1000)/1000).replace(".", ",");
  const r2 = n => Math.round(n*100)/100;
  const hexRgb = h => { const m=h.replace("#",""); return [0,2,4].map(i=>parseInt(m.slice(i,i+2),16)); };
  const MONTHS = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];
  const ico = {
    user:'<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4 4-6.5 8-6.5s7.4 2.5 8 6.5z"/></svg>',
    clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    cal:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
    check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    checkc:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>',
    phone:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/></svg>',
    search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    left:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>',
    right:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg>',
    doc:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/></svg>',
    preview:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H6v18h6"/><path d="M14 3l4 4v4"/><path d="M9 8h5M9 12h3"/><circle cx="16.5" cy="16.5" r="3"/><path d="M21 21l-2.3-2.3"/></svg>',
    card:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-1.5 1.7-2.3 3-2.3s2.5.8 3 2.3M14 10h4M14 14h3"/></svg>',
    list:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    pct:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>',
    hist:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
    send:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>',
    share:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>',
    sync:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M20 11a8 8 0 0 0-14.3-4.6L4 8M4 13a8 8 0 0 0 14.3 4.6L20 16"/><path d="M4 4v4h4M20 20v-4h-4"/></svg>',
    plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    copy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    eye:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    scan:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>',
    cam:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    upl:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 15V4M7 9l5-5 5 5M5 20h14"/></svg>',
    dl:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    text:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 10h16M4 14h10M4 18h7"/></svg>',
    table:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 9v11"/></svg>'
  };
  // wichtig=true (z. B. „Speicher voll“): bleibt stehen und wird nicht sofort von „Gespeichert“ o. Ä. überschrieben
  function toast(msg, ms=2600, wichtig=false){ if(!wichtig && Date.now()<(toast._lock||0)) return; toast._lock = wichtig ? Date.now()+ms : 0;
    const t=$("#toast"); t.textContent=msg; t.classList.add("on"); clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove("on"),ms); }

  const STATUS = { angenommen:{l:"Angenommen",n:1}, reparatur:{l:"In Reparatur",n:2}, fertig:{l:"Abholbereit",n:3}, abgeholt:{l:"Abgeholt",n:4} };
  const EINH = [["Stk.","Stück"],["Std.","Stunden"],["Min.","Minuten"],["psch.","Pauschal"],["Tag","Tage"],["km","Kilometer"],["m","Meter"]];
  const TYP = {
    rechnung:{l:"Rechnung", up:"RECHNUNG", pre:"RE", dateL:"Fällig am", make:"Als Rechnung erstellen"},
    angebot:{l:"Angebot", up:"ANGEBOT", pre:"AN", dateL:"Gültig bis", make:"Als Angebot erstellen"},
    kva:{l:"Kostenvoranschlag", up:"KOSTENVORANSCHLAG", pre:"KV", dateL:"Gültig bis", make:"Als Kostenvoranschlag erstellen"}
  };
  const DST = { entwurf:"Entwurf", offen:"Offen", versendet:"Versendet", bezahlt:"Bezahlt", ueberfaellig:"Überfällig", storniert:"Storniert", akzeptiert:"Angenommen", abgelehnt:"Abgelehnt" };
  const ACCENTS = {
    repair:{l:"RepairMobile-Rot", c:"#e31b23", d:"#ff5257", fd:"#ffffff", bar:"#ff4d55"},
    orange:{l:"Werkstatt-Orange", c:"#ec6a1e", d:"#ff8340", fd:"#1b0d03", bar:"#ff8a45"},
    navy:{l:"Navy-Blau", c:"#2563c9", d:"#6f9df0", fd:"#06101c", bar:"#7aa7f5"},
    gruen:{l:"Smaragdgrün", c:"#1d7d45", d:"#4cc683", fd:"#04170c", bar:"#4cd08a"},
    schwarz:{l:"Schwarz", c:"#111a27", d:"#e8eef6", fd:"#06101c", bar:"#ffffff"}
  };
  const LAYOUTS = {
    modern:{l:"Modern", d:"Farbstreifen, Tabelle mit Rahmen"},
    din:{l:"Klassisch", d:"DIN 5008, Faltmarken, Fensterumschlag"},
    kompakt:{l:"Kompakt", d:"Kleine Schrift, viele Positionen"},
    minimal:{l:"Minimal", d:"Viel Weißraum, großer Betrag oben"},
    block:{l:"Header-Block", d:"Farbiger Kopf mit Logo und Titel"},
    side:{l:"Zweispaltig", d:"Firmen- und Bankdaten in der Seitenleiste"},
    werkstatt:{l:"Werkstatt", d:"Gerätefeld, Arbeitslohn und Teile getrennt"},
    neutral:{l:"Neutral", d:"Logo mittig, Stammdaten rechts – wie die Website-Rechnungen"}
  };
  const TEXT_SUGGEST = {
    textRechnung:"Von der Garantie ausgenommen sind Schäden durch Sturz, Feuchtigkeit oder Eingriffe Dritter.",
    textAngebot:"Die Reparatur dauert in der Regel 1–2 Stunden. Müssen Ersatzteile bestellt werden, informieren wir Sie vorab über die Lieferzeit.",
    haftung:"Bitte sichern Sie Ihre Daten vor der Reparatur. Für Datenverlust haften wir nur bei Vorsatz oder grober Fahrlässigkeit. Bei Geräten mit Feuchtigkeits- oder Sturzschaden können während der Reparatur weitere, bereits angelegte Defekte sichtbar werden."
  };

  /* ---------- data store (private db, local fallback) ---------- */
  const COLLS = ["kunden","auftraege","rechnungen","teile","ausgaben"];
  const S = { firma:{}, kunden:[], auftraege:[], rechnungen:[], teile:[], ausgaben:[] };
  let mode = "local", dbRefs = null;
  // v74 · Gastmodus: App mit Beispieldaten ausprobieren, ohne Konto. Eigener Speicher, nie mit echten Daten vermischt,
  // keine Verbindung zu Supabase (kein Login, keine Cloud-Nummern, kein Upload).
  const GUEST = (()=>{ try{ return localStorage.getItem("wb-guest")==="1"; }catch(e){ return false; } })();
  const LS_GUEST = "repairmobile-werkbank-gast";
  const LS_KEY = GUEST ? LS_GUEST : "repairmobile-werkbank-v1";
  function lsLoad(){ try{ const raw=localStorage.getItem(LS_KEY); if(raw) Object.assign(S, JSON.parse(raw)); }catch(e){} for(const c of COLLS) if(!Array.isArray(S[c])) S[c]=[]; }
  // v76: Gerätespeicher voll (localStorage/IndexedDB) → deutlicher Hinweis statt still nichts zu speichern
  const istSpeicherVoll = e => !!e && (e.name==="QuotaExceededError" || e.name==="NS_ERROR_DOM_QUOTA_REACHED" || e.code===22 || e.code===1014);
  let SPEICHER_HINWEIS=0;
  function speicherVoll(e){
    if(!istSpeicherVoll(e)) return false;
    const n=Date.now(); if(n-SPEICHER_HINWEIS>15000){ SPEICHER_HINWEIS=n;
      toast(GUEST ? "Speicher voll – der Gastmodus kann nichts mehr sichern. Bitte unter Einstellungen „Testdaten zurücksetzen“ tippen." : "Speicher auf diesem Gerät ist voll – deine letzte Änderung ist evtl. nicht gesichert. Bitte ein Backup machen und alte Belegbilder löschen.", 7000, true); }
    return true;
  }
  function lsSave(){ if(mode!=="local") return; try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){ speicherVoll(e); } }
  function upsertLocal(coll, obj){ obj._upd=Date.now(); const arr=S[coll]; const i=arr.findIndex(x=>x.id===obj.id); if(i>=0) arr[i]=obj; else arr.push(obj); if(typeof cloudQueue==="function") cloudQueue(coll, obj.id, obj); }
  async function save(coll, obj){
    upsertLocal(coll, obj); lsSave(); render();
    if(mode==="db"){ const {id, ...body}=obj; try{ await dbRefs[coll].doc(id).set(body); }catch(e){ toast(e && e.code==="quota_exceeded" ? "Speicher voll – bitte alte Einträge löschen" : "Konnte nicht speichern, bitte erneut versuchen"); } }
  }
  async function remove(coll, id){
    S[coll]=S[coll].filter(x=>x.id!==id); lsSave(); render(); cloudQueue(coll, id, null, true);
    if(mode==="db"){ try{ await dbRefs[coll].doc(id).delete(); }catch(e){ toast("Löschen fehlgeschlagen"); } }
  }
  async function saveFirma(f){
    f._upd=Date.now(); S.firma=f; lsSave(); render(); cloudQueue("firma", "main", f); if(typeof gemKeyRemember==="function") gemKeyRemember();
    if(mode==="db"){ try{ await dbRefs.firma.set(f); }catch(e){ toast("Firmendaten nicht gespeichert – Logo evtl. zu groß"); } }
  }
  const setFirma = patch => saveFirma({...S.firma, ...patch});
  async function connectDb(){
    if(!window.claude || !window.claude.use) return;
    try{
      const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
      if(!db || !user) return;
      const id = await user.id(); if(!id) return;
      const base = db.doc(`data/users/${id}/app`);
      const refs = { firma: db.doc(`data/users/${id}/firma`) };
      COLLS.forEach(c => refs[c] = base.collection(c)); refs.bilder = base.collection("belegbilder");
      const fsnap = await refs.firma.get();
      const local = JSON.parse(JSON.stringify(S));
      dbRefs = refs; mode = "db";
      if(!fsnap.exists){
        await refs.firma.set(Object.keys(local.firma).length ? local.firma : {created:today()});
        for(const c of COLLS) for(const o of local[c]){ const {id:k,...b}=o; await refs[c].doc(k).set(b); }
      } else S.firma = fsnap.data() ? {...fsnap.data()} : {};
      refs.firma.onSnapshot(s => { if(s.exists){ S.firma={...s.data()}; render(); } }, ()=>{});
      COLLS.forEach(c => refs[c].onSnapshot(q => { S[c] = q.docs.map(d => ({id:d.id, ...d.data()})); render(); }, ()=>{}));
      render();
    }catch(e){ mode="local"; dbRefs=null; }
  }

  /* ---------- theme + branding ---------- */
  const HOST_THEME = document.documentElement.getAttribute("data-theme");
  function getTheme(){ try{ return localStorage.getItem("rm-theme") || "system"; }catch(e){ return "system"; } }
  function applyTheme(t=getTheme()){
    const root=document.documentElement;
    if(t==="light"||t==="dark") root.setAttribute("data-theme", t);
    else if(HOST_THEME) root.setAttribute("data-theme", HOST_THEME); else root.removeAttribute("data-theme");
  }
  function setTheme(t){ try{ localStorage.setItem("rm-theme", t); }catch(e){} applyTheme(t); render(); }
  // v72 · Design „Plastisch“ (Neumorph, Standard) oder „Klassisch“ – index.html setzt es schon vor dem ersten Bild
  function getStyle(){ try{ return localStorage.getItem("rm-style")==="klassisch" ? "klassisch" : "neu"; }catch(e){ return "neu"; } }
  function applyStyle(v=getStyle()){ document.documentElement.setAttribute("data-style", v); }
  const NEU = () => document.documentElement.getAttribute("data-style")!=="klassisch";
  function setStyle(v){ try{ localStorage.setItem("rm-style", v); }catch(e){}
    const go=()=>{ applyStyle(v); render(); };
    if(document.startViewTransition && !reducedMotion()) document.startViewTransition(go); else go(); }
  function ensureOwnLogo(){
    // Früher war das RepairMobile-Logo Standard für alle. Jetzt nur noch im RepairMobile-Konto – einmalig fest eingetragen.
    if(typeof CLOUD!=="undefined" && CLOUD.user && !CLOUD.ready) return;   // erst nach dem Laden aus der Cloud entscheiden
    const f=S.firma; if(f.logo || f.logoMig || !/repair\s*mobile/i.test(f.name||"")) return;
    queueMicrotask(()=>{ if(!S.firma.logo && !S.firma.logoMig) setFirma({logo:BRAND_LOGO, logoMig:1}); });
  }
  function applyBranding(){
    ensureOwnLogo();
    const a = ACCENTS[S.firma.akzent] || ACCENTS.repair; const st=document.documentElement.style;
    st.setProperty("--doc-accent", a.c);   // App-Oberfläche: festes Blau (Designsystem), Akzentfarbe nur für Belege/PDF
  }
  // Belege zeigen nur das eigene Logo der Firma – ohne Logo steht dort der Firmenname.
  const docLogo = () => S.firma.logo || "";
  const pdfLayout = () => LAYOUTS[S.firma.pdfLayout] ? S.firma.pdfLayout : "modern";
  // Website-Rechnungen immer im gemeinsamen Layout – sie müssen exakt so aussehen wie das PDF der Website
  const layOf = r => (r && (r.websiteAuftrag || r.quelle==="website")) ? "neutral" : pdfLayout();

  /* ---------- derived ---------- */
  const kunde = id => S.kunden.find(k=>k.id===id);
  const kName = id => kunde(id)?.name || "Ohne Kunde";
  const sumPos = p => (p||[]).reduce((a,x)=>a+(+x.menge||0)*(+x.preis||0),0);
  const NR_DEF = { job:"JOB-", rechnung:"RE-", angebot:"AN-", kva:"KV-", test:"TE-" };
  const NR_KEY = { job:"preJob", rechnung:"preRe", angebot:"preAn", kva:"preKv" };
  function nrPrefix(kind, f=S.firma){ const v=f[NR_KEY[kind]]; return (v==null || String(v).trim()==="") ? NR_DEF[kind] : String(v).trim(); }
  const nrWithYear = (f=S.firma) => f.nrJahr !== false;
  // Belegnummer, z. B. "RE-001/2026" (mit Jahr) oder "RE-001" (ohne Jahr). Aufträge immer ohne Jahr: "JOB-0001".
  const nrSuffix = (kind, f=S.firma, y=new Date().getFullYear()) => kind!=="job" && nrWithYear(f) ? `/${y}` : "";
  function fmtNr(kind, n, f=S.firma, y=new Date().getFullYear()){ return nrPrefix(kind,f) + (kind==="job" ? pad4(n) : String(n).padStart(3,"0")) + nrSuffix(kind,f,y); }
  // höchste vergebene laufende Nummer in genau diesem Format (andere/alte Formate zählen nicht mit)
  function nrMax(list, kind, f=S.firma, y=new Date().getFullYear()){ const p=nrPrefix(kind,f), s=nrSuffix(kind,f,y); let m=0;
    for(const x of list){ const n=String(x.nr||""); if(!n.startsWith(p) || !n.endsWith(s) || n.length<=p.length+s.length) continue; const rest=n.slice(p.length, n.length-s.length); if(/^\d+$/.test(rest)) m=Math.max(m, parseInt(rest,10)); } return m; }
  function readNrForm(){ const t=id=>($("#"+id)?.value||"").replace(/\s+/g,"").toUpperCase(), o={ preJob:t("cPreJob"), preRe:t("cPreRe"), preAn:t("cPreAn"), preKv:t("cPreKv"), nrJahr:$("#cNrJahr")?.checked!==false };
    const st=parseInt(t("cReStart"),10); if($("#cReStart")) Object.assign(o, st>1 ? { reStart:st, reStartYear:new Date().getFullYear() } : { reStart:0, reStartYear:0 }); return o; }
  // laufende Nummer = höchste bisher vergebene (egal mit welchem Kürzel) + 1; mit Jahreszahl nur Belege aus diesem Jahr
  function runNo(list, y){ return Math.max(0, ...list.map(x=>seqNo(x.nr, y))); }
  function freeNr(kind, n, list, f=S.firma, y=new Date().getFullYear()){ const taken=new Set(list.map(x=>String(x.nr||""))); let nr; do{ nr=fmtNr(kind,n++,f,y); }while(taken.has(nr)); return nr; }
  const nextJobNrFor = f => freeNr("job", 1+Math.max(runNo(S.auftraege,-1), nrMax(S.auftraege,"job",f)), S.auftraege, f);
  const nextJobNr = () => nextJobNrFor(S.firma);
  const dTyp = r => r.typ || "rechnung";
  // Testrechnungen: eigener Nummernkreis TE-001/2026, löschbar, zählen nirgends mit (Umsatz, Exporte, RE-Nummern).
  // Anlegen nur im Konto TEST_KONTO (der Zähler in der Cloud prüft das zusätzlich).
  const TEST_KONTO = "info@repair-mobile.de";
  const isTest = r => !!r?.test && dTyp(r)==="rechnung";
  const nrKind = r => isTest(r) ? "test" : dTyp(r);
  const echteRe = r => dTyp(r)==="rechnung" && !isTest(r);
  const testErlaubt = () => (CLOUD.user?.email||"").toLowerCase()===TEST_KONTO && cloudOn();
  // Erstellte Rechnungen (mit Nummer) sind gesperrt: nicht löschen, nicht ändern – korrigiert wird nur per Storno
  const docLocked = r => dTyp(r)==="rechnung" && !!r.nr && !isTest(r);
  const dKu = r => r.ku ?? r.kleinunternehmer ?? (r.mwst===0 && !!S.firma.kleinunternehmer);
  const dMwst = r => dKu(r) ? 0 : (r.mwst ?? 19);
  const dBrutto = r => r.brutto ?? true;
  // laufende Nummer, die als Nächstes dran ist (nur aus den Daten auf diesem Gerät)
  function nextSeq(typ, f=S.firma, y=new Date().getFullYear()){
    const all=S.rechnungen.filter(r=>nrKind(r)===typ && r.nr), scope = nrWithYear(f) ? all.filter(r=>(r.datum||"").startsWith(String(y))) : all;
    const used=Math.max(runNo(scope, y), nrMax(all, typ, f, y));
    const start = typ==="rechnung" && +f.reStartYear===y ? (+f.reStart||1)-1 : 0; return 1+Math.max(used,start); }
  function nextNr(typ, f=S.firma){ const y=new Date().getFullYear(); return freeNr(typ, nextSeq(typ,f,y), S.rechnungen.filter(r=>nrKind(r)===typ && r.nr), f, y); }
  const shownNr = r => r.nr || `${nrPrefix(nrKind(r))}···${nrSuffix(nrKind(r))}`;
  // Belegnummer über den gemeinsamen Zähler in der Cloud vergeben – Laden und Website zählen dieselbe Reihe.
  // Ohne Cloud-Konto zählt nur dieses Gerät. Mit Cloud-Konto, aber ohne Netz: Fehler → Beleg bleibt Entwurf.
  async function reserveNr(typ){
    const f=S.firma, y=new Date().getFullYear(), list=S.rechnungen.filter(r=>nrKind(r)===typ && r.nr);
    if(!cloudOn()) return nextNr(typ);
    if(navigator.onLine===false) throw new Error("offline");
    const c=await sbClient();
    const { data, error }=await withTimeout(c.rpc("wb_naechste_nr", { p_kind:typ, p_jahr:nrWithYear(f)?y:0, p_min:nextSeq(typ,f,y) }), 15000, "offline");
    if(error){ if(error.code==="PGRST202"){ console.warn("wb_naechste_nr fehlt – Nummer nur lokal vergeben"); return nextNr(typ); } throw error; }
    return freeNr(typ, +data, list, f, y);
  }
  /* Steuer-Modus: A = Kleinunternehmer, B = Regelbesteuerung Brutto-Eingabe, C = Regelbesteuerung Netto-Eingabe */
  const TAXM = {
    ku:{k:"A", t:"Kleinunternehmer (§ 19 UStG)", s:"Keine Umsatzsteuer – der eingegebene Preis ist der Endpreis."},
    brutto:{k:"B", t:"Regelbesteuerung · Brutto-Eingabe", s:"Ihre Preise sind Endpreise inkl. MwSt. – die MwSt. wird automatisch herausgerechnet."},
    netto:{k:"C", t:"Regelbesteuerung · Netto-Eingabe", s:"Ihre Preise sind Netto – die MwSt. wird sauber oben draufgerechnet."}
  };
  const firmaTaxMode = (f=S.firma) => f.kleinunternehmer ? "ku" : f.netto ? "netto" : "brutto";
  const docTaxMode = r => dKu(r) ? "ku" : dBrutto(r) ? "brutto" : "netto";
  function taxExample(m, p=19){ const q=p||19;
    return m==="ku" ? "Beispiel: 100,00 € eingegeben → Kunde zahlt 100,00 €, keine MwSt. auf dem Beleg"
      : m==="brutto" ? `Beispiel: 100,00 € eingegeben → Kunde zahlt 100,00 € (darin ${eur(r2(100-100/(1+q/100)))} MwSt.)`
      : `Beispiel: 100,00 € eingegeben → Kunde zahlt ${eur(100*(1+q/100))} (100,00 € + ${eur(q)} MwSt.)`; }
  function taxModeHtml(id, m, p){
    return `<div class="taxmode" id="${id}" role="radiogroup" aria-label="Steuer-Modus">${Object.entries(TAXM).map(([k,v])=>`<button type="button" class="tmopt" role="radio" data-tm="${k}" aria-pressed="${m===k}" aria-checked="${m===k}"><i>${v.k}</i><b>${v.t}</b><small>${v.s}</small><small class="tmex">${taxExample(k,p)}</small></button>`).join("")}</div>`; }
  function bindTaxMode(id, onPick){ $$(`#${id} .tmopt`).forEach(b=>b.onclick=()=>{ $$(`#${id} .tmopt`).forEach(x=>{ const on=x===b; x.setAttribute("aria-pressed",on); x.setAttribute("aria-checked",on); }); onPick(b.dataset.tm); }); }
  // Beschriftung der Positionspreise (Rechnungsformular: Modus des Belegs, sonst Standard aus den Firmendaten)
  let POS_TAX=null;
  const posTax = () => POS_TAX || {m:firmaTaxMode(), p:19};
  const priceLabel = () => ({ku:"Endpreis €", netto:"Netto-Preis €", brutto:"Brutto-Preis €"})[posTax().m];
  function posTaxNote(amount){ const {m,p}=posTax(), a=+amount||0;
    if(m==="ku") return "Endpreis · keine USt. (§ 19 UStG)";
    if(!p) return m==="netto" ? "netto · 0 % MwSt." : "brutto · 0 % MwSt.";
    if(m==="netto") return a ? `netto · + ${numIn(p)} % MwSt. = ${eur(r2(a*(1+p/100)))} brutto` : `netto · zzgl. ${numIn(p)} % MwSt.`;
    const n=r2(a/(1+p/100)); return a ? `brutto · darin ${eur(r2(a-n))} MwSt. (netto ${eur(n)})` : `brutto · inkl. ${numIn(p)} % MwSt.`; }
  const posSumTag = () => ({ku:"Endpreise", netto:"netto", brutto:"brutto"})[posTax().m];
  // Summen aus dem gemeinsamen Modul (rechnungPdf.js) – Website und WerkDoc rechnen gleich
  function calc(r){ return belegSummen({positionen:r.positionen, rabatt:r.rabatt, ku:dKu(r), mwst:dMwst(r), brutto:dBrutto(r)}); }
  function dStatus(r){
    const s = r.status || (r.bezahlt ? "bezahlt" : "offen");
    if(dTyp(r)==="rechnung" && (s==="offen"||s==="versendet") && r.faellig && r.faellig<today()) return "ueberfaellig";
    return s;
  }
  const defaultNote = typ => (typ==="rechnung" ? S.firma.textRechnung : S.firma.textAngebot) || "";

  /* ---------- UI state ---------- */
  const UI = { sel:null, selVis:{kunden:[],teile:[],rechnungen:[]}, view:"home", filter:"offen", q:"", calMonth:today().slice(0,7), calDay:today(), calZoom:"month", docSeg:"rechnungen", docFilter:"alle", ausMonth:today().slice(0,7), csvYear:String(new Date().getFullYear()), csvMonth:"" };
  const titles = {home:"Übersicht", auftraege:"Aufträge", kalender:"Kalender", rechnungen:"Rechnungen", kunden:"Kunden", mehr:"Einstellungen"};
  const APP_VER="76";                                   // bei jeder Auslieferung hochzählen – steht unten in den Einstellungen
  const TAB_ORDER=["home","auftraege","kalender","rechnungen","kunden"];   // Einstellungen: Zahnrad oben rechts
  const reducedMotion = () => { try{ return matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; } };
  const EASE_OUT="cubic-bezier(.2,.8,.2,1)", EASE_IN="cubic-bezier(.4,0,1,1)";
  let navSeq=0;
  function setActiveTab(v){
    const ix=TAB_ORDER.indexOf(v); $("#tabs").style.setProperty("--i", Math.max(0,ix)); $("#tabs").classList.toggle("noact", ix<0);   // Einstellungen: kein Tab aktiv
    $("#btnMenu")?.setAttribute("aria-pressed", String(v==="mehr"));
    $$(".tab").forEach(t => t.dataset.v===v ? t.setAttribute("aria-current","page") : t.removeAttribute("aria-current"));
  }
  function switchView(v){
    if(v===UI.view){ window.scrollTo({top:0, behavior:reducedMotion()?"auto":"smooth"}); return; }
    const dir = TAB_ORDER.indexOf(v) > TAB_ORDER.indexOf(UI.view) ? 1 : -1;
    const old = $("#main .view"), seq = ++navSeq;
    UI.view=v; UI.q=""; UI.sel=null; setActiveTab(v);
    const icon=$(`.tab[data-v="${v}"] svg`);
    if(!reducedMotion() && icon && icon.animate) icon.animate([{transform:"scale(1)"},{transform:"translateY(-3px) scale(1.18)"},{transform:"scale(1)"}],{duration:420,easing:"cubic-bezier(.3,1.5,.5,1)"});
    if(reducedMotion() || !old || !old.animate){ render(); window.scrollTo(0,0); return; }
    const fromT=old.style.transform||"none", fromO=old.style.opacity||1;                 // nach Wischgeste dort weitermachen, wo der Finger war
    const out = old.animate([{opacity:fromO, transform:fromT},{opacity:0, transform:`translateX(${-dir*60}px)`}], {duration:fromT==="none"?150:120, easing:EASE_IN, fill:"forwards"});
    out.onfinish = () => { if(seq!==navSeq) return; window.scrollTo(0,0); UI.enterDir=dir; render(); };
  }
  function animateEnter(view, dir){
    if(!view || !view.animate || reducedMotion()) return;
    view.animate([{opacity:0, transform:`translateX(${dir*34}px)`},{opacity:1, transform:"none"}], {duration:340, easing:EASE_OUT});
    [...view.children].slice(0,9).forEach((c,i)=> c.animate([{opacity:0, transform:"translateY(12px)"},{opacity:1, transform:"none"}], {duration:360, delay:50+i*38, easing:EASE_OUT, fill:"backwards"}));
    const h=$("#viewTitle"); if(h.animate) h.animate([{opacity:0, transform:`translateY(6px)`},{opacity:1, transform:"none"}], {duration:300, easing:EASE_OUT});
    countUp(view);
  }
  let TAB_DRAG_END=0;
  $("#tabs").addEventListener("click", e => { if(performance.now()-TAB_DRAG_END<450) return; const b=e.target.closest(".tab"); if(!b) return; switchView(b.dataset.v); });
  /* Mit dem Finger über die Leiste streichen: Glas-Blase folgt dem Finger (GPU, 1× pro Bild), Loslassen öffnet den Tab darunter */
  (()=>{ const bar=$("#tabs"), pill=bar.querySelector(".tab-pill"); let d=null, raf=0;
    const geo = () => { const r=bar.getBoundingClientRect(), cs=getComputedStyle(bar), tp=parseFloat(cs.getPropertyValue("--tp"))||6, bl=parseFloat(cs.borderLeftWidth)||0;
      const inner=r.width-2*bl-2*tp; return {left:r.left+bl+tp, inner, cw:inner/TAB_ORDER.length}; };
    const place = () => { raf=0; if(!d) return; const g=d.g, l=Math.max(0, Math.min(g.inner-g.cw, d.lx-g.left-g.cw/2));
      pill.style.transform=`translate3d(${l}px,0,0)`;
      const i=Math.max(0, Math.min(TAB_ORDER.length-1, Math.floor((d.lx-g.left)/g.cw))); if(i!==d.i){ d.i=i; setActiveTab(TAB_ORDER[i]); } };
    const queue = () => { if(!raf) raf=requestAnimationFrame(place); };
    const grow = () => { if(!d || d.grown) return; d.grown=true; d.g=geo(); bar.classList.add("drag","grow"); queue(); };
    bar.addEventListener("touchstart", e => { if(e.touches.length!==1) return; const t=e.touches[0];
      if(bar.classList.contains("compact")) bar.classList.remove("compact");
      d={x:t.clientX, lx:t.clientX, on:false, grown:false, i:TAB_ORDER.indexOf(UI.view)};
      d.tm=setTimeout(grow, 120);                                                       // kurz antippen → kein Aufblähen/Wackeln
    }, {passive:true});
    bar.addEventListener("touchmove", e => {
      if(!d) return; const t=e.touches[0]; d.lx=t.clientX;
      if(!d.on){ if(Math.abs(t.clientX-d.x)<6) return; d.on=true; clearTimeout(d.tm); grow(); }
      if(e.cancelable) e.preventDefault();                                              // Seite nicht mitscrollen
      queue();
    }, {passive:false});
    const finish = cancel => { if(!d) return; const was=d; d=null; clearTimeout(was.tm); if(raf){ cancelAnimationFrame(raf); raf=0; }
      bar.classList.remove("drag","grow"); pill.style.transform="";
      if(!was.on){ setActiveTab(UI.view); return; }                                      // nur getippt → normaler Klick übernimmt
      TAB_DRAG_END=performance.now();
      const v=TAB_ORDER[was.i]; if(cancel || v===UI.view) setActiveTab(UI.view); else switchView(v); };
    bar.addEventListener("touchend", () => finish(false), {passive:true});
    bar.addEventListener("touchcancel", () => finish(true), {passive:true});
  })();
  /* Wischen nach links/rechts → nächster/vorheriger Tab.
     Robust für iPhone: lauscht früh (Capture) auf Touch- UND Pointer-Eingaben, nur eindeutige Ausschlüsse. */
  (()=>{ return;   // v69: Wischen zwischen den Seiten deaktiviert (Tabs unten bzw. Finger über die Leiste ziehen genügt)
  let sw=null, lastFire=0;
    const BLOCK="input,textarea,select,[contenteditable],.chips,.nodrag,#tabs,.top,.sheet,.picker,.viewer,.menu,.auth,.bfull,.tour,.selbar,.fab,.scrim,.splash,.sigpad,.delmodal,.micpanel";
    const open = id => { const e=document.getElementById(id); return !!e && !e.hidden; };
    const start = (x,y,el,src) => {
      sw=null; if(UI.sel || open("sheet") || open("picker") || open("viewer") || open("tour")) return;
      if(el && el.closest && el.closest(BLOCK)) return;
      sw={x, y, t:performance.now(), lock:0, dx:0, src};
    };
    const move = (x,y,src) => {
      if(!sw || sw.src!==src) return; const dx=x-sw.x, dy=y-sw.y;
      if(!sw.lock){ if(Math.abs(dx)<12 && Math.abs(dy)<12) return; sw.lock = Math.abs(dx)>Math.abs(dy) ? 1 : -1; }
      if(sw.lock!==1) return;
      sw.dx=dx; const i=TAB_ORDER.indexOf(UI.view), edge=i<0||(dx>0&&i===0)||(dx<0&&i===TAB_ORDER.length-1);
      const v=$("#main .view"); if(v && !reducedMotion()){ const m=edge?dx*.12:dx*.35; v.style.transform=`translateX(${m}px)`; v.style.opacity=String(1-Math.min(.35,Math.abs(m)/300)); }
    };
    const end = src => {
      if(!sw || sw.src!==src) return;
      const s0=sw; sw=null; const v=$("#main .view");
      const reset = () => { if(v){ v.style.transform=""; v.style.opacity=""; } };
      if(s0.lock!==1){ reset(); return; }
      const i=TAB_ORDER.indexOf(UI.view); if(i<0){ reset(); return; } const dx=s0.dx, fast=Math.abs(dx)/(performance.now()-s0.t) > .35;
      const j = (Math.abs(dx)>55 || (fast && Math.abs(dx)>28)) ? i+(dx<0?1:-1) : i;
      if(j!==i && j>=0 && j<TAB_ORDER.length && performance.now()-lastFire>350){ lastFire=performance.now(); if(reducedMotion()) reset(); switchView(TAB_ORDER[j]); return; }
      if(v && v.animate && v.style.transform){ const from=v.style.transform, op=v.style.opacity||1; reset();
        v.animate([{transform:from, opacity:op},{transform:"none", opacity:1}], {duration:260, easing:EASE_OUT}); } else reset();
    };
    const O={passive:true, capture:true};
    window.addEventListener("touchstart", e => { if(e.touches.length!==1){ sw=null; return; } const t=e.touches[0]; start(t.clientX,t.clientY,e.target,"t"); }, O);
    window.addEventListener("touchmove",  e => { const t=e.touches[0]; if(t) move(t.clientX,t.clientY,"t"); }, O);
    window.addEventListener("touchend",   () => end("t"), O);
    window.addEventListener("touchcancel",() => end("t"), O);
    // Rückfall nur für Geräte ohne Touch-Ereignisse (sonst würden sich beide gegenseitig stören)
    if("ontouchstart" in window) return;
    window.addEventListener("pointerdown", e => { if(e.pointerType==="touch") start(e.clientX,e.clientY,e.target,"p"); }, O);
    window.addEventListener("pointermove", e => { if(e.pointerType==="touch") move(e.clientX,e.clientY,"p"); }, O);
    window.addEventListener("pointerup",   e => { if(e.pointerType==="touch") end("p"); }, O);
    window.addEventListener("pointercancel",e => { if(e.pointerType==="touch") end("p"); }, O);
  })();
  function addAction(){
    if(UI.view==="home") return openPicker("Neu anlegen", [
      {label:"Auftrag", sub:"Gerät annehmen", v:"job"}, {label:"Rechnung", sub:"Neue Rechnung schreiben", v:"re"},
      {label:"Angebot / Kostenvoranschlag", sub:"Vor der Reparatur", v:"an"}, {label:"Kunde", sub:"Kontakt anlegen", v:"ku"},
      {label:"Ausgabe / Beleg", sub:"Foto vom Kassenzettel, KI liest ihn aus", v:"aus"}],
      o => o.v==="job" ? openAuftrag() : o.v==="re" ? openDocEditor({typ:"rechnung"}) : o.v==="an" ? openDocEditor({typ:"angebot"}) : o.v==="ku" ? openKunde() : newAusgabe());
    if(UI.view==="kunden") openKunde(); else if(UI.view==="rechnungen" && UI.docSeg==="ausgaben") newAusgabe(); else if(UI.view==="rechnungen") openDocEditor({typ: UI.docSeg==="angebote"?"angebot":"rechnung"});
    else if(UI.view==="mehr") openTeil(); else openAuftrag(null, UI.view==="kalender" ? UI.calDay : null);
  }
  $("#fab").addEventListener("click", addAction);
  $("#btnAdd").addEventListener("click", addAction);

  /* ---------- render ---------- */
  // v76: Sucheingabe in Listen – erst nach kurzer Tipp-Pause neu zeichnen (nicht bei jedem Buchstaben die ganze Ansicht)
  let RENDER_Q_T=0;
  const renderSoon = (ms=170) => { clearTimeout(RENDER_Q_T); RENDER_Q_T=setTimeout(()=>{ RENDER_Q_T=0; render(); }, ms); };
  function render(){
    clearTimeout(RENDER_Q_T); RENDER_Q_T=0;   // ein vollständiges Zeichnen macht ein wartendes Such-Zeichnen überflüssig
    applyBranding();
    $("#viewTitle").textContent = UI.view==="rechnungen" && UI.docSeg==="ausgaben" ? "Ausgaben" : UI.view==="rechnungen" && UI.docSeg==="angebote" ? "Angebote & KVA" : titles[UI.view];
    setActiveTab(UI.view);
    $("#fab").hidden = true; $("#btnAdd").hidden = !!UI.sel;
    $("#btnAdd").setAttribute("aria-label", {home:"Neu anlegen",auftraege:"Neuer Auftrag",kalender:"Neuer Termin",rechnungen:UI.docSeg==="ausgaben"?"Beleg erfassen":"Neues Dokument",kunden:"Neuer Kunde",mehr:"Neues Ersatzteil"}[UI.view]);
    const m = $("#main"); const keep = document.activeElement?.id; const sel = keep && document.activeElement.selectionStart;
    m.innerHTML = `<div class="view">${lhead()}${({home:vHome,auftraege:vAuftraege,kalender:vKalender,rechnungen:vRechnungen,kunden:vKunden,mehr:vMehr})[UI.view]()}</div>`;
    if(UI.enterDir){ const d=UI.enterDir; UI.enterDir=0; animateEnter($("#main .view"), d); }
    if(keep==="q"){ const q=$("#q"); if(q){ q.focus(); try{q.setSelectionRange(sel,sel);}catch(e){} } }
    bindView();
  }

  /* ---------- SpareSync-Designsystem: Icon-Badges (Lucide, MIT-Lizenz) ---------- */
  const lu = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const LU = {
    doc: lu('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8M8 17h5"/>'),
    euro: lu('<path d="M4 10h12M4 14h9"/><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"/>'),
    wrench: lu('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'),
    phone: lu('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>'),
    user: lu('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>'),
    scan: lu('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
    alert: lu('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>'),
    trend: lu('<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>'),
    clip: lu('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>'),
    building: lu('<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>'),
    text: lu('<path d="M17 6.1H3M21 12.1H3M15.1 18H3"/>'),
    palette: lu('<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.56-2.5 5.56-5.55C21.97 6.01 17.46 2 12 2z"/>'),
    box: lu('<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>'),
    shield: lu('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'),
    table: lu('<path d="M12 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18"/>'),
    moon: lu('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
    hand: lu('<path d="M18 11V6a2 2 0 0 0-4 0v0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>'),
    help: lu('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>'),
    sparkle: lu('<path d="M9.94 14.06 7 22l-2.94-7.94L-3.88 11 4.06 8.06 7 0l2.94 8.06L17.88 11Z" transform="translate(4 1) scale(.85)"/>'),
    receipt: lu('<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>')
  };
  const CHEV = `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`;
  const bdg = (c, icon) => `<span class="bdg ${c}">${icon}</span>`;
  const JOB_C = {angenommen:"blue", reparatur:"amber", fertig:"green", abgeholt:"gray"};
  const DOC_C = {entwurf:"amber", offen:"blue", versendet:"blue", bezahlt:"green", ueberfaellig:"red", storniert:"gray", akzeptiert:"green", abgelehnt:"red"};
  /* Liste in einer Karte, gruppiert (z. B. nach Tag) */
  function groupedList(items, keyOf, labelOf, rowOf){
    let html="", last=undefined, open=false;
    for(const it of items){ const k=keyOf(it); if(k!==last){ if(open) html+="</div>"; html+=`<div class="daylabel">${labelOf(k)}</div><div class="lgroup">`; open=true; last=k; } html+=rowOf(it); }
    return html + (open?"</div>":"");
  }
  /* großer iOS-Titel oben in jeder Ansicht */
  function lhead(){
    if(UI.view==="kalender") return "";
    const t = UI.view==="rechnungen" && UI.docSeg==="ausgaben" ? "Ausgaben" : UI.view==="rechnungen" && UI.docSeg==="angebote" ? "Angebote & KVA" : titles[UI.view];
    const eb = UI.view==="home" ? new Date().toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long"}) : "";
    return `<div class="lhead">${eb?`<small>${esc(eb)}</small>`:""}<h1>${esc(t)}</h1></div>`;
  }

  /* ---------- Übersicht (Dashboard) ---------- */
  function vHome(){
    const t=today(), mon=t.slice(0,7), monName=MONTHS[+mon.slice(5)-1];
    const invs=S.rechnungen.filter(echteRe);
    const offen=invs.filter(r=>["offen","versendet","ueberfaellig"].includes(dStatus(r))), ueber=offen.filter(r=>dStatus(r)==="ueberfaellig");
    const offenSum=offen.reduce((x,r)=>x+calc(r).brutto,0);
    const umsatz=invs.filter(r=>r.nr && (r.datum||"").startsWith(mon) && !["entwurf","storniert"].includes(dStatus(r))).reduce((x,r)=>x+calc(r).brutto,0);
    const aktiv=S.auftraege.filter(a=>["angenommen","reparatur"].includes(a.status)).length, abh=S.auftraege.filter(a=>a.status==="fertig").length;
    const neuMon=S.auftraege.filter(a=>(a.created||"").startsWith(mon)).length;
    const kpi=(go,c,icon,big,label,sub,warn)=>`<button class="kpi${warn?" warn":""}${String(big).length>4?" long":""}" data-go="${go}">${bdg(c,icon)}<b class="num">${big}</b><span>${label}</span><small>${sub}</small></button>`;
    const qa=(act,c,icon,t1,t2)=>`<button class="qa" data-act="${act}">${bdg(c,icon)}<span><b>${t1}</b><small>${t2}</small></span></button>`;
    const recent=[
      ...S.auftraege.map(a=>({k:"job", d:a.updated||a.created||a.termin||"", o:a})),
      ...S.rechnungen.map(r=>({k:"doc", d:r.updated||r.created||r.datum||"", o:r}))
    ].sort((x,y)=>String(y.d).localeCompare(String(x.d))).slice(0,6);
    const recRow=e=> e.k==="job" ? jobCard(e.o) : docCard(e.o, true);
    const bezahltMon=invs.filter(r=>r.nr && (r.datum||"").startsWith(mon) && dStatus(r)==="bezahlt").reduce((x,r)=>x+calc(r).brutto,0);
    const eur0=v=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(v);
    if(NEU()){
      const pct=umsatz>0?Math.round(Math.min(1,bezahltMon/umsatz)*100):0, C=2*Math.PI*42;
      return guestBanner()+`<button class="revcard" data-go="rechnungen:alle" aria-label="Umsatz im ${monName}: ${eur(umsatz)}, davon ${pct} % bezahlt">
          <span class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="rgGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#14284a"/></linearGradient></defs>
            <circle class="rtrack" cx="50" cy="50" r="42"/><circle class="rval" cx="50" cy="50" r="42" stroke-dasharray="${(C*pct/100).toFixed(1)} ${C.toFixed(1)}"/></svg><b class="num">${pct}%</b><small>bezahlt</small></span>
          <span class="revtxt"><b class="num">${eur0(umsatz)}</b><span>Umsatz im ${monName}</span><small><i class="dot g"></i>${eur0(bezahltMon)} bezahlt</small><small><i class="dot b"></i>${eur0(Math.max(0,umsatz-bezahltMon))} offen</small></span></button>
        <div class="kpis two">
        ${kpi("rechnungen:offen", ueber.length?"red":"blue", ueber.length?LU.alert:LU.doc, offen.length, "Offene Rechnungen", ueber.length?`${ueber.length} überfällig`:eur(offenSum), ueber.length>0)}
        ${kpi("auftraege:offen", "indigo", LU.wrench, aktiv, "Offene Aufträge", abh?`${abh} abholbereit`:`${neuMon} neu im Monat`)}
        </div>
        ${homeRest()}`;
    }
    return guestBanner()+`<div class="kpis">
        ${kpi("rechnungen:offen", ueber.length?"red":"blue", ueber.length?LU.alert:LU.doc, offen.length, "Offene Rechnungen", ueber.length?`${ueber.length} überfällig`:eur(offenSum), ueber.length>0)}
        ${kpi("rechnungen:alle", "green", LU.trend, new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(umsatz), "Umsatz", `im ${monName}`)}
        ${kpi("auftraege:offen", "indigo", LU.wrench, aktiv, "Offene Aufträge", abh?`${abh} abholbereit`:`${neuMon} neu im Monat`)}
      </div>
      ${homeRest()}`;
    function homeRest(){ return `<h2 class="sech">Schnellaktionen</h2>
      <div class="qgrid">
        ${qa("qaRechnung","blue",LU.doc,"Rechnung","erstellen")}
        ${qa("qaAuftrag","indigo",LU.phone,"Auftrag","Gerät annehmen")}
        ${qa("qaKunde","teal",LU.user,"Kunde","hinzufügen")}
        ${qa("qaBeleg","amber",LU.scan,"Beleg scannen","Ausgabe per Foto")}
      </div>
      <h2 class="sech">Letzte Aktivitäten</h2>
      ${recent.length?`<div class="lgroup">${recent.map(recRow).join("")}</div>`
        :`<div class="lgroup"><div class="lrow static">${bdg("gray",LU.sparkle)}<span class="lmain"><b>Noch nichts los</b><small>Neue Aufträge und Rechnungen erscheinen hier.</small></span></div>${S.auftraege.length?"":`<button class="lrow" data-act="examples">${bdg("blue",LU.clip)}<span class="lmain"><b>Beispiel-Daten laden</b><small>Zum Ausprobieren, jederzeit löschbar</small></span>${CHEV}</button>`}</div>`}`; }
  }

  function jobCard(a){
    const t = a.termin ? `${deDate(a.termin)}${a.termin.length>10?", "+a.termin.slice(11,16):""}` : "";
    const k = kunde(a.kundeId);
    return `<button class="lrow st-${a.status}" data-job="${a.id}">${bdg(JOB_C[a.status]||"gray", LU.phone)}
      <span class="lmain"><b>${esc(k?k.name:(a.geraet||"Gerät"))}</b><small>${esc([k?(a.geraet||"Gerät"):"", "#"+a.nr, t].filter(Boolean).join(" · "))}</small></span>
      <span class="lend"><span class="pill s-${a.status}">${STATUS[a.status].l}</span></span>${CHEV}</button>`;
  }

  function vAuftraege(){
    const groups = {offen:a=>["angenommen","reparatur"].includes(a.status), fertig:a=>a.status==="fertig", abgeholt:a=>a.status==="abgeholt", alle:()=>true};
    const q = UI.q.trim().toLowerCase();
    const list = S.auftraege.filter(groups[UI.filter]).filter(a => !q || [a.geraet,a.nr,a.problem,a.imei,kName(a.kundeId)].join(" ").toLowerCase().includes(q))
      .sort((x,y)=> (x.termin||x.created||"").localeCompare(y.termin||y.created||"") * (UI.filter==="abgeholt"?-1:1));
    const cnt = k => S.auftraege.filter(groups[k]).length;
    const chips = [["offen","Offen"],["fertig","Abholbereit"],["abgeholt","Abgeholt"],["alle","Alle"]]
      .map(([k,l])=>`<button class="chip" data-f="${k}" aria-pressed="${UI.filter===k}">${l} (${cnt(k)})</button>`).join("");
    if(!S.auftraege.length) return `${hintHtml("auftraege","<b>Ihre Aufträge.</b> Jedes Gerät, das Sie annehmen, wird ein Auftrag – mit Termin, Fehler, Ersatzteilen und am Ende der Rechnung.")}
      <div class="empty">${emptyIcon("job")}<h2>Noch keine Aufträge</h2><p>Legen Sie das erste Gerät an, z. B. „iPhone 13 Pro – Display“. Termin und Reparaturdatum landen automatisch im Kalender.</p>
      <div class="btnrow" style="justify-content:center"><button class="btn accent" data-act="newjob">+ Ersten Auftrag anlegen</button><button class="btn ghost" data-act="examples">Beispiel ansehen</button></div></div>`;
    let html = `${hintHtml("auftraege","<b>Ihre Aufträge.</b> Tippen Sie auf einen Auftrag, um den Status zu ändern, Teile einzutragen oder Rechnung und Kostenvoranschlag zu erstellen.")}
      <label class="search">${ico.search}<input id="q" type="search" placeholder="Gerät, Kunde, IMEI suchen…" value="${esc(UI.q)}"></label>
      <div class="chips">${chips}</div>`;
    if(!list.length) return html + `<div class="empty">${emptyIcon("job",1)}<p>Keine Aufträge in dieser Ansicht.</p></div>`;
    let last=null;
    return html + groupedList(list, a=>(a.termin||a.created||"").slice(0,10), d=>d?longDate(d):"Ohne Termin", jobCard);
  }

  /* ---------- animierte Leer-Ansichten (je Tab eigenes Motiv) ---------- */
  let EMI_N=0;
  function emptyIcon(kind, sm){
    const c=`emi${sm?" sm":""}`, id="emi"+(++EMI_N);
    if(kind==="job") return `<svg class="${c}" viewBox="0 0 96 96" aria-hidden="true"><ellipse class="em-sh" cx="48" cy="88" rx="24" ry="3.5"/><g class="em-float">
      <g transform="translate(40 42) scale(2.25)"><g class="em-spin"><path class="em-gear" d="M0.00 -7.60 L1.95 -9.81 L3.83 -9.24 L4.22 -6.32 L5.37 -5.37 L8.31 -5.56 L9.24 -3.83 L7.45 -1.48 L7.60 0.00 L9.81 1.95 L9.24 3.83 L6.32 4.22 L5.37 5.37 L5.56 8.31 L3.83 9.24 L1.48 7.45 L0.00 7.60 L-1.95 9.81 L-3.83 9.24 L-4.22 6.32 L-5.37 5.37 L-8.31 5.56 L-9.24 3.83 L-7.45 1.48 L-7.60 0.00 L-9.81 -1.95 L-9.24 -3.83 L-6.32 -4.22 L-5.37 -5.37 L-5.56 -8.31 L-3.83 -9.24 L-1.48 -7.45 Z M3.40 0.00 A3.4 3.4 0 1 0 -3.40 0.00 A3.4 3.4 0 1 0 3.40 0.00 Z"/></g></g>
      <g transform="translate(70 22) scale(1.05)"><g class="em-spin rev"><path class="em-gear b" d="M0.00 -7.60 L1.95 -9.81 L3.83 -9.24 L4.22 -6.32 L5.37 -5.37 L8.31 -5.56 L9.24 -3.83 L7.45 -1.48 L7.60 0.00 L9.81 1.95 L9.24 3.83 L6.32 4.22 L5.37 5.37 L5.56 8.31 L3.83 9.24 L1.48 7.45 L0.00 7.60 L-1.95 9.81 L-3.83 9.24 L-4.22 6.32 L-5.37 5.37 L-8.31 5.56 L-9.24 3.83 L-7.45 1.48 L-7.60 0.00 L-9.81 -1.95 L-9.24 -3.83 L-6.32 -4.22 L-5.37 -5.37 L-5.56 -8.31 L-3.83 -9.24 L-1.48 -7.45 Z M3.40 0.00 A3.4 3.4 0 1 0 -3.40 0.00 A3.4 3.4 0 1 0 3.40 0.00 Z"/></g></g>
      <g transform="translate(24 74) rotate(-38) scale(.82)"><g class="em-swing"><path class="em-wr" d="M4 -5H45.1A12 12 0 0 1 67.3 -4H60V4H67.3A12 12 0 0 1 45.1 5H4A5 5 0 0 1 4 -5Z"/></g></g></g></svg>`;
    if(kind==="cal") return `<svg class="${c}" viewBox="0 0 96 96" aria-hidden="true"><ellipse class="em-sh" cx="48" cy="90" rx="24" ry="3.5"/><g class="em-float">
      <rect class="em-page" x="18" y="16" width="56" height="58" rx="9"/>
      <rect class="em-cal-b" x="14" y="12" width="56" height="60" rx="9"/><path class="em-cal-h" d="M23 12h38a9 9 0 0 1 9 9v6H14v-6a9 9 0 0 1 9-9z"/>
      <rect x="24" y="6" width="5" height="12" rx="2.5" fill="var(--fg)"/><rect x="55" y="6" width="5" height="12" rx="2.5" fill="var(--fg)"/>
      ${[0,1,2].map(r=>[0,1,2,3].map(k=>`<rect class="em-cal-d${r===1&&k===2?" on":""}" x="${22+k*11}" y="${36+r*10}" width="7" height="6" rx="2"/>`).join("")).join("")}
      <circle class="em-clock" cx="68" cy="66" r="17"/><line class="em-hand h" x1="68" y1="66" x2="68" y2="57" style="transform-origin:68px 66px"/><line class="em-hand m" x1="68" y1="66" x2="78" y2="66" style="transform-origin:68px 66px"/><circle cx="68" cy="66" r="2.4" fill="var(--fg)"/></g></svg>`;
    if(kind==="doc") return `<svg class="${c}" viewBox="0 0 96 96" aria-hidden="true"><defs><clipPath id="${id}c"><path d="M22 8h36l16 16v60a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z"/></clipPath>
      <linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#8fd0ff" stop-opacity="0"/><stop offset=".45" stop-color="#8fd0ff" stop-opacity=".55"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".95"/><stop offset=".55" stop-color="#8fd0ff" stop-opacity=".55"/><stop offset="1" stop-color="#8fd0ff" stop-opacity="0"/></linearGradient></defs>
      <ellipse class="em-sh" cx="46" cy="92" rx="24" ry="3"/><g class="em-float">
      <path class="em-doc" d="M22 8h36l16 16v60a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z"/><path d="M58 8v12a4 4 0 0 0 4 4h12" fill="none" stroke="var(--faint)" stroke-width="2.4"/>
      <path class="em-line a" d="M27 32h20"/><path class="em-line" d="M27 44h36M27 54h30M27 64h22"/>
      <g clip-path="url(#${id}c)"><rect class="em-shine" x="-20" y="-10" width="26" height="120" fill="url(#${id}g)" style="transform-origin:0 0"/></g>
      <g class="em-glow"><circle class="em-ok" cx="68" cy="74" r="14"/><path class="em-okc" d="M61.5 74.5l4.6 4.4 8.6-9.4"/></g></g></svg>`;
    return `<svg class="${c}" viewBox="0 0 96 96" aria-hidden="true"><circle class="em-ring" cx="48" cy="46" r="34"/><circle class="em-ring d2" cx="48" cy="46" r="34"/><ellipse class="em-sh" cx="48" cy="90" rx="22" ry="3"/>
      <g class="em-f2"><circle class="em-u b" cx="66" cy="34" r="8.5"/><path class="em-u b" d="M52 64c1.5-9 7-14 14-14s12.5 5 14 14z"/></g>
      <g class="em-float"><circle class="em-u" cx="44" cy="32" r="12"/><path class="em-u" d="M22 74c2-13 10.5-21 22-21s20 8 22 21z"/></g></svg>`;
  }
  function bigIcon(){ return `<svg width="64" height="64" viewBox="0 0 64 64" fill="none"><rect x="16" y="6" width="32" height="52" rx="7" fill="var(--grey-soft)" stroke="var(--faint)" stroke-width="2"/><path d="M28 50h8" stroke="var(--faint)" stroke-width="3" stroke-linecap="round"/><path d="M8 30h22l-3 8H5z" fill="var(--accent)"/><path d="M34 14l-6 36" stroke="var(--hi)" stroke-width="5" stroke-linecap="round"/></svg>`; }

  let hidden = {}; try{ hidden = JSON.parse(localStorage.getItem("rm-hints")||"{}"); }catch(e){}
  function hintHtml(k, txt){ return hidden[k] ? "" : `<div class="hint"><span>${txt}</span><button data-hint="${k}" aria-label="Hinweis schließen">×</button></div>`; }

  function eventsOn(day){
    const ev=[];
    for(const a of S.auftraege){
      if(a.termin && a.termin.slice(0,10)===day) ev.push({k:"t", t:a.termin.length>10?a.termin.slice(11,16):"", a, l:"Termin"});
      if(a.erledigt===day) ev.push({k:"r", t:"", a, l:"Repariert"});
      if(a.abgeholtAm===day) ev.push({k:"a", t:"", a, l:"Abgeholt"});
    }
    return ev.sort((x,y)=>(x.t||"99").localeCompare(y.t||"99"));
  }
  function calZoomSeg(){ const z=UI.calZoom||"month"; return `<div class="seg czseg" role="tablist" aria-label="Ansicht">${[["month","Monat"],["week","Woche"],["day","Tag"]].map(([k,l])=>`<button data-cz="${k}" aria-pressed="${z===k}">${l}</button>`).join("")}</div>`; }
  function evCard(e){ return `<button class="card" data-job="${e.a.id}"><div class="evt"><span class="time">${e.t||"—"}</span><div style="min-width:0;flex:1"><span class="kind ${e.k}">${e.l}</span><h3>${esc(e.a.geraet)}</h3><div class="meta"><span>${ico.user}${esc(kName(e.a.kundeId))}</span><span class="mono">#${esc(e.a.nr)}</span></div></div><span class="pill s-${e.a.status}">${STATUS[e.a.status].l}</span></div></button>`; }
  function weekStartOf(iso){ const d=new Date(iso+"T12:00"); d.setDate(d.getDate()-((d.getDay()+6)%7)); return d; }
  function isoWeek(d0){ const d=new Date(Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate())); const n=d.getUTCDay()||7; d.setUTCDate(d.getUTCDate()+4-n); const y0=new Date(Date.UTC(d.getUTCFullYear(),0,1)); return Math.ceil(((d-y0)/864e5+1)/7); }
  const shortDate = d => `${pad(d.getDate())}.${pad(d.getMonth()+1)}.`;
  function vKalWoche(){
    const ws=weekStartOf(UI.calDay), we=new Date(ws); we.setDate(ws.getDate()+6);
    let rows="", ter=0, rep=0;
    for(let i=0;i<7;i++){ const d=new Date(ws); d.setDate(ws.getDate()+i); const s=isoDay(d), ev=eventsOn(s);
      ter+=ev.filter(e=>e.k==="t").length; rep+=ev.filter(e=>e.k==="r").length;
      rows+=`<button class="wrow${s===today()?" today":""}${d.getDay()===0?" sun":""}" data-wday="${s}" aria-pressed="${s===UI.calDay}"><span class="wdn"><b>${["So","Mo","Di","Mi","Do","Fr","Sa"][d.getDay()]}</b><i>${d.getDate()}</i></span><span class="wev">${ev.length?ev.slice(0,4).map(e=>`<span class="wchip ${e.k}"><b>${e.t||e.l.slice(0,4)}</b><span>${esc(e.a.geraet)}</span></span>`).join("")+(ev.length>4?`<span class="wempty">+ ${ev.length-4} weitere</span>`:""):`<span class="wempty">—</span>`}</span></button>`; }
    return `${hintHtml("kalwoche","<b>Wochenansicht.</b> Tippen Sie auf einen Tag – oder ziehen Sie mit zwei Fingern weiter auf – für die Tagesansicht. Zusammenziehen führt zurück zum Monat.")}
      <div class="calhead"><h2>KW ${isoWeek(ws)}<small>${shortDate(ws)} – ${shortDate(we)}${we.getFullYear()}</small></h2><button class="navbtn" data-w="-1" aria-label="Vorige Woche">${ico.left}</button><button class="btn ghost sm" data-w="0">Heute</button><button class="navbtn" data-w="1" aria-label="Nächste Woche">${ico.right}</button></div>
      ${calZoomSeg()}
      <div class="stats"><div class="stat"><b class="num">${ter}</b><small>Termine in der Woche</small></div><div class="stat"><b class="num">${rep}</b><small>Geräte repariert</small></div></div>
      <div class="wlist" id="calZoomArea">${rows}</div>`;
  }
  function vKalTag(){
    const s=UI.calDay, ev=eventsOn(s), timed=ev.filter(e=>e.t), allday=ev.filter(e=>!e.t);
    const hrs=timed.map(e=>+e.t.slice(0,2)); const h0=Math.min(8,...hrs), h1=Math.max(19,...hrs);
    const nowH = s===today() ? new Date().getHours() : -1;
    let tl=""; for(let h=h0;h<=h1;h++){ const list=timed.filter(e=>+e.t.slice(0,2)===h); tl+=`<div class="hr${h===nowH?" now":""}"><span>${pad(h)}:00</span><div>${list.map(evCard).join("")}</div></div>`; }
    const d=new Date(s+"T12:00");
    return `<div class="calhead"><h2>${d.toLocaleDateString("de-DE",{weekday:"long"})}<small>${d.toLocaleDateString("de-DE",{day:"numeric",month:"long",year:"numeric"})}</small></h2><button class="navbtn" data-dd="-1" aria-label="Voriger Tag">${ico.left}</button><button class="btn ghost sm" data-dd="0">Heute</button><button class="navbtn" data-dd="1" aria-label="Nächster Tag">${ico.right}</button></div>
      ${calZoomSeg()}
      <div class="stats"><div class="stat"><b class="num">${ev.filter(e=>e.k==="t").length}</b><small>Termine an diesem Tag</small></div><div class="stat"><b class="num">${ev.filter(e=>e.k==="r").length}</b><small>Geräte repariert</small></div></div>
      <div id="calZoomArea" style="display:flex;flex-direction:column;gap:12px">
      ${allday.length?`<div class="group"><span class="glabel">Ganztägig</span>${allday.map(evCard).join("")}</div>`:""}
      ${ev.length?"":`<div class="empty" style="padding:8px 16px 0">${emptyIcon("cal",1)}<p>An diesem Tag ist noch nichts eingetragen.</p></div>`}
      <div class="tline">${tl}</div>
      <button class="btn" data-act="newjobday">+ Termin an diesem Tag</button></div>`;
  }
  function setCalZoom(z, px, py, from){
    const order=["month","week","day"], cur=UI.calZoom||"month", dir=order.indexOf(z)-order.indexOf(cur); if(!dir) return;
    const go=()=>{ UI.calZoom=z; if(z==="month") UI.calMonth=UI.calDay.slice(0,7); window.scrollTo(0,0); render(); };
    const v=$("#main .view");
    if(!v || !v.animate || reducedMotion()){ go(); return; }
    // alte Ansicht zoomt aus der aktuellen Fingerposition weiter (kein Zurückspringen), neue gleitet nahtlos herein
    const r=v.getBoundingClientRect(); if(px!=null) v.style.transformOrigin=`${px-r.left}px ${py-r.top}px`;
    const s0=from?.s ?? 1, o0=from?.o ?? 1;
    v.style.willChange="transform,opacity";
    const out=v.animate([{transform:`scale(${s0})`, opacity:o0},{transform:`scale(${dir>0?s0*1.14:s0*.88})`, opacity:0}], {duration:120, easing:"cubic-bezier(.4,0,1,1)", fill:"forwards"});
    v.style.transform=""; v.style.opacity="";
    out.onfinish=()=>{ go(); const nv=$("#main .view"); if(!nv) return;
      const nr=nv.getBoundingClientRect(); nv.style.transformOrigin = px!=null ? `${px-nr.left}px ${Math.max(0,py-nr.top)}px` : "50% 140px"; nv.style.willChange="transform,opacity";
      const inn=nv.animate([{transform:`scale(${dir>0?.9:1.1})`, opacity:0},{transform:"none", opacity:1}], {duration:230, easing:"cubic-bezier(.2,.85,.25,1)", fill:"backwards"});
      inn.onfinish=()=>{ nv.style.willChange=""; }; countUp(nv); };
  }
  function vKalender(){
    if(UI.calZoom==="week") return vKalWoche();
    if(UI.calZoom==="day") return vKalTag();
    const [y,m] = UI.calMonth.split("-").map(Number);
    const first = new Date(y, m-1, 1); const startOff = (first.getDay()+6)%7;
    const start = new Date(y, m-1, 1-startOff);
    let cells = ["Mo","Di","Mi","Do","Fr","Sa","So"].map(w=>`<div class="wd">${w}</div>`).join("");
    for(let i=0;i<42;i++){
      const d = new Date(start); d.setDate(start.getDate()+i); const s=isoDay(d);
      if(i>=35 && d.getMonth()!==m-1) break;
      const ev = eventsOn(s);
      const dots = ev.slice(0,6).map(e=>`<span class="dot ${e.k}"></span>`).join("");
      cells += `<button class="day${d.getMonth()!==m-1?" out":""}${s===today()?" today":""}${d.getDay()===0?" sun":""}" data-day="${s}" aria-pressed="${s===UI.calDay}" aria-label="${longDate(s)}, ${ev.length} Einträge"><span class="d">${d.getDate()}</span><span class="dots">${dots}</span></button>`;
    }
    const evs = eventsOn(UI.calDay);
    const monthName = first.toLocaleDateString("de-DE",{month:"long",year:"numeric"});
    const repMonth = S.auftraege.filter(a=>a.erledigt && a.erledigt.startsWith(UI.calMonth)).length;
    const terMonth = S.auftraege.filter(a=>a.termin && a.termin.startsWith(UI.calMonth)).length;
    return `${hintHtml("kalender","<b>Kalender.</b> Blau = Termin mit dem Kunden, Grün = an dem Tag repariert. Tippen Sie auf einen Tag und dann auf +, um dort einen Termin anzulegen. <b>Mit zwei Fingern aufziehen</b> zoomt in die Wochen- und Tagesansicht.")}
      <div class="calhead"><h2><span class="mlong">${monthName}</span><span class="mshort">${first.toLocaleDateString("de-DE",{month:"short"}).replace(/\.?$/,".")} ${y}</span><span class="kwpill">KW ${isoWeek(new Date(UI.calDay+"T12:00"))}</span></h2><button class="navbtn" data-m="-1" aria-label="Voriger Monat">${ico.left}</button><button class="btn ghost sm" data-m="0">Heute</button><button class="navbtn" data-m="1" aria-label="Nächster Monat">${ico.right}</button></div>
      ${calZoomSeg()}
      <div class="stats"><div class="stat"><b class="num">${terMonth}</b><small>Termine im Monat</small></div><div class="stat"><b class="num">${repMonth}</b><small>Geräte repariert</small></div></div>
      <div class="grid" id="calZoomArea">${cells}</div>
      <div class="legend"><span><i class="dot t"></i>Termin</span><span><i class="dot r"></i>Repariert</span><span><i class="dot a"></i>Abgeholt</span></div>
      <div class="daylabel">${longDate(UI.calDay)}</div>
      <div id="dayList" style="display:flex;flex-direction:column;gap:14px">${evs.length ? evs.map(evCard).join("")
        : `<div class="card calempty">${emptyIcon("cal",1)}<span style="color:var(--muted)">Nichts eingetragen.</span><button class="btn sm" data-act="newjobday">+ Termin an diesem Tag</button></div>`}</div>`;
  }

  const LOCKICO='<i class="lk" title="Gesperrt – nicht löschbar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></i>';
  const TESTB='<span class="testb">Test</span>';
  function docCard(r, noPick){
    const st=dStatus(r), t=dTyp(r);
    const inner = `${bdg(DOC_C[st]||"blue", t==="rechnung"?LU.doc:LU.clip)}
      <span class="lmain"><b>${isTest(r)?TESTB:""}${esc(kName(r.kundeId))}</b><small>${docLocked(r)?LOCKICO:""}${esc([shownNr(r), deDate(r.datum), t!=="rechnung"?TYP[t].l:"", r.geraet||""].filter(Boolean).join(" · "))}</small></span>
      <span class="lend"><strong class="num">${eur(calc(r).brutto)}</strong><span class="pill s-${st}">${DST[st]}</span></span>`;
    if(!noPick && UI.sel?.kind==="rechnungen" && UI.view==="rechnungen") return pickWrap("rechnungen", r.id, inner);
    const row=`<button class="lrow" data-doc="${r.id}">${inner}${CHEV}</button>`;
    // Offene Rechnungen in der Liste: nach rechts wischen = bezahlt
    return !noPick && UI.view==="rechnungen" && t==="rechnung" && ["offen","versendet","ueberfaellig"].includes(st)
      ? `<div class="swpay" data-swp="${r.id}"><div class="payact"><button type="button" data-swpay="${r.id}" aria-label="Als bezahlt markieren">${PAYICO}<span>Bezahlt</span></button></div>${row}</div>` : row;
  }
  function vRechnungen(){
    const isR = UI.docSeg==="rechnungen";
    const seg = `<div class="seg seg3"><button data-seg="rechnungen" aria-pressed="${isR}">Rechnungen</button><button data-seg="angebote" aria-pressed="${UI.docSeg==="angebote"}">Angebote &amp; KVA</button><button data-seg="ausgaben" aria-pressed="${UI.docSeg==="ausgaben"}">Ausgaben</button></div>`;
    if(UI.docSeg==="ausgaben") return vAusgaben(seg);
    const all = S.rechnungen.filter(r => isR ? dTyp(r)==="rechnung" : dTyp(r)!=="rechnung").sort((a,b)=>(b.datum||"").localeCompare(a.datum||"") || (b.nr||"").localeCompare(a.nr||""));
    const nT = r => !isTest(r), hatTests = isR && all.some(isTest);
    const F = isR
      ? {alle:nT, entwurf:r=>nT(r)&&dStatus(r)==="entwurf", offen:r=>nT(r)&&["offen","versendet","ueberfaellig"].includes(dStatus(r)), bezahlt:r=>nT(r)&&dStatus(r)==="bezahlt", storniert:r=>nT(r)&&dStatus(r)==="storniert", ...(hatTests?{test:isTest}:{})}
      : {alle:()=>true, entwurf:r=>dStatus(r)==="entwurf", offen:r=>["offen","versendet"].includes(dStatus(r)), akzeptiert:r=>dStatus(r)==="akzeptiert", abgelehnt:r=>dStatus(r)==="abgelehnt"};
    if(!F[UI.docFilter]) UI.docFilter="alle";
    const labels = {alle:"Alle", test:"Tests", entwurf:"Entwurf", offen:"Offen", bezahlt:"Bezahlt", storniert:"Storniert", akzeptiert:"Angenommen", abgelehnt:"Abgelehnt"};
    const chips = Object.keys(F).map(k=>`<button class="chip" data-df="${k}" aria-pressed="${UI.docFilter===k}">${labels[k]} (${all.filter(F[k]).length})</button>`).join("");
    const sumOf = fn => all.filter(r=>nT(r)&&fn(r)).reduce((s,r)=>s+calc(r).brutto,0);
    const tri = isR
      ? `<div class="tri"><div><small>Offen</small><b class="c-blue">${eur(sumOf(r=>["offen","versendet","ueberfaellig"].includes(dStatus(r))))}</b></div><div><small>Überfällig</small><b class="c-red">${eur(sumOf(r=>dStatus(r)==="ueberfaellig"))}</b></div><div><small>Bezahlt</small><b class="c-green">${eur(sumOf(r=>dStatus(r)==="bezahlt"))}</b></div></div>`
      : `<div class="tri"><div><small>Offen</small><b class="c-blue">${eur(sumOf(r=>["offen","versendet"].includes(dStatus(r))))}</b></div><div><small>Angenommen</small><b class="c-green">${eur(sumOf(r=>dStatus(r)==="akzeptiert"))}</b></div><div><small>Entwürfe</small><b>${all.filter(r=>dStatus(r)==="entwurf").length}</b></div></div>`;
    if(!all.length) return `${seg}${isR?hintHtml("rechnungen","<b>Rechnungen</b> erstellen Sie mit dem + oder direkt aus einem Auftrag. Firmendaten und Bankverbindung tragen Sie unter Einstellungen ein."):""}
      <div class="empty">${emptyIcon("doc")}<h2>${isR?"Noch keine Rechnungen":"Noch keine Angebote"}</h2><p>${isR?"Tippen Sie auf +, wählen Sie Kunde und Positionen, und sehen Sie sich das Blatt vor dem Erstellen in der Vorschau an.":"Angebote und Kostenvoranschläge erstellen Sie mit dem +. Wird ein Angebot angenommen, machen Sie mit einem Tipp eine Rechnung daraus."}</p>
      <div class="btnrow" style="justify-content:center"><button class="btn accent" data-act="newdoc">+ ${isR?"Rechnung":"Angebot"} erstellen</button>${isR?`<button class="btn ghost" data-act="importDocs">${ico.upl} Rechnungen importieren</button>`:""}</div></div>`;
    const qq = UI.q.trim().toLowerCase();
    const list = UI.selVis.rechnungen = all.filter(F[UI.docFilter]).filter(r => !qq || [kName(r.kundeId), r.nr, r.geraet, deDate(r.datum), ...(r.positionen||[]).map(p=>p.bez)].join(" ").toLowerCase().includes(qq));
    let html = `${seg}<label class="search">${ico.search}<input id="q" type="search" placeholder="Kunde, Nummer, Gerät suchen…" value="${esc(UI.q)}"></label><div class="iobar"><span class="cnt">${all.filter(nT).length} ${isR?(all.filter(nT).length===1?"Rechnung":"Rechnungen"):(all.length===1?"Beleg":"Belege")}</span>${isR?`<button class="btn ghost sm" data-act="importDocs">${ico.upl} Import</button>`:""}<button class="btn ghost sm" data-act="exportDocs">${ico.dl} Export</button>${UI.sel?.kind==="rechnungen" ? `<button class="btn sm" data-act="selDone">Fertig</button>` : `<button class="btn ghost sm" data-act="selStart" data-kind="rechnungen">${ico.checkc} Auswählen</button>`}</div><div class="chips">${chips}</div>${tri}`, last=null;
    if(!list.length) return html + `<div class="empty">${emptyIcon("doc",1)}<p>Nichts in dieser Ansicht.</p></div>`;
    return html + groupedList(list, r=>r.datum||"", d=>d?longDate(d):"Ohne Datum", r=>docCard(r)) + selBar("rechnungen");
  }

  function vKunden(){
    const q = UI.q.trim().toLowerCase();
    const list = UI.selVis.kunden = [...S.kunden].sort((a,b)=>(a.name||"").localeCompare(b.name||"","de")).filter(k=>!q || [k.name,k.firma,k.tel,k.mail,k.ort,k.plz,kundenNr(k)].join(" ").toLowerCase().includes(q));
    if(!S.kunden.length) return `<div class="empty">${emptyIcon("user")}<h2>Noch keine Kunden</h2><p>Kunden legen Sie hier an, direkt beim Auftrag, oder Sie übernehmen Ihre Kontaktliste als CSV (z. B. aus sevdesk oder Excel).</p><div class="btnrow" style="justify-content:center"><button class="btn accent" data-act="newkunde">+ Kunde anlegen</button><button class="btn ghost" data-act="importKunden">${ico.upl} Kontakte importieren</button></div></div>`;
    return `${ioBar("kunden", S.kunden.length, "Kontakt", "Kontakte")}<label class="search">${ico.search}<input id="q" type="search" placeholder="Name, Nr., Ort, Telefon suchen…" value="${esc(UI.q)}"></label>
      <div class="lgroup">${list.map(k=>{ const n=S.auftraege.filter(a=>a.kundeId===k.id).length;
        const ini=(k.name||"?").trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase();
        const ortTxt=k.ort?`${k.land&&!/^(de|deutschland|germany)$/i.test(k.land)?landCode(k.land)+"-":""}${k.plz||""} ${k.ort}`.trim():"";
        return kundeRowWrap(k, `<span class="bdg blue ini">${esc(ini)}</span><span class="lmain"><b>${esc(k.name)}</b><small>${esc([kundenNr(k), k.firma&&k.firma!==k.name?k.firma:"", ortTxt||k.tel].filter(Boolean).join(" · "))}</small></span><span class="lend"><small class="cnt">${n?`${n} Auftr${n===1?"ag":"äge"}`:""}</small></span>`); }).join("")}</div>${selBar("kunden")}${list.length||!q?"":`<div class="empty">${emptyIcon("user",1)}<p>Kein Kunde gefunden für „${esc(UI.q.trim())}“.</p></div>`}`;
  }

  /* small layout thumbnails for the PDF-Design picker */
  function layThumb(k){
    const a = (ACCENTS[S.firma.akzent]||ACCENTS.repair).c;
    const L = {
      modern:`<rect width="60" height="3" fill="${a}"/><rect x="6" y="8" width="18" height="5" rx="1" fill="#0c2340"/><rect x="6" y="22" width="20" height="2" fill="#9aa2ad"/><rect x="6" y="25" width="16" height="2" fill="#9aa2ad"/><rect x="5" y="36" width="50" height="22" rx="2" fill="none" stroke="#0c2340" stroke-width="1"/><rect x="5" y="36" width="50" height="4" fill="#eef3f8"/><rect x="36" y="62" width="19" height="3" fill="${a}"/>`,
      din:`<rect x="8" y="6" width="18" height="5" fill="#0c2340"/><rect x="8" y="20" width="22" height="2" fill="#9aa2ad"/><rect x="8" y="23" width="18" height="2" fill="#9aa2ad"/><rect x="38" y="20" width="14" height="6" fill="#d5d9df"/><line x1="1" y1="30" x2="4" y2="30" stroke="#9aa2ad"/><line x1="1" y1="56" x2="4" y2="56" stroke="#9aa2ad"/><rect x="8" y="36" width="44" height="1" fill="#151b24"/><rect x="8" y="40" width="44" height="1" fill="#d5d9df"/><rect x="8" y="44" width="44" height="1" fill="#d5d9df"/><rect x="36" y="62" width="16" height="3" fill="#151b24"/>`,
      neutral:`<rect x="21" y="4" width="18" height="6" fill="#0c2340"/><rect x="33" y="5" width="6" height="2.5" fill="#29aae1"/><rect x="5" y="15" width="18" height="1" fill="#151b24"/><rect x="5" y="18" width="14" height="1.5" fill="#9aa2ad"/><rect x="5" y="21" width="12" height="1.5" fill="#9aa2ad"/>${[15,17.5,20,22.5].map(y=>`<rect x="36" y="${y}" width="7" height="1" fill="#b8bec6"/><rect x="45" y="${y}" width="9" height="1" fill="#151b24"/>`).join("")}<rect x="5" y="30" width="22" height="2.4" fill="#151b24"/><rect x="5" y="36" width="50" height="3.4" fill="#e1e1e1"/>${[39.4,46.2].map(y=>`<rect x="5" y="${y}" width="50" height="3.4" fill="#fff"/>`).join("")}${[42.8,49.6].map(y=>`<rect x="5" y="${y}" width="50" height="3.4" fill="#f0f0f0"/>`).join("")}<rect x="5" y="55" width="50" height="3" fill="#ececec"/><rect x="5" y="61" width="50" height="3" fill="#ececec"/><rect x="44" y="61.8" width="10" height="1.4" fill="#151b24"/>`,
      minimal:`<rect x="6" y="6" width="10" height="3" fill="#0c2340"/><rect x="6" y="16" width="14" height="1.5" fill="#9aa2ad"/><rect x="6" y="19" width="26" height="6" fill="#151b24"/><rect x="40" y="16" width="14" height="8" fill="#e8ebef"/><rect x="6" y="29" width="48" height=".5" fill="#d5d9df"/>${[38,42,46,50].map(y=>`<rect x="6" y="${y}" width="48" height=".5" fill="#e3e6ea"/>`).join("")}<rect x="38" y="57" width="16" height="2.5" fill="#151b24"/>`,
      block:`<rect width="60" height="17" fill="${a}"/><rect x="5" y="4" width="17" height="8" rx="1.5" fill="#fff"/><rect x="8" y="6.5" width="11" height="3" fill="#0c2340"/><rect x="38" y="5" width="17" height="3" fill="#fff"/><rect x="44" y="10" width="11" height="2" fill="#fff" opacity=".8"/><rect x="5" y="23" width="18" height="2" fill="#9aa2ad"/><rect x="5" y="34" width="50" height="4" fill="#f4e3e3"/>${[41,45,49].map(y=>`<rect x="5" y="${y}" width="50" height=".7" fill="#d5d9df"/>`).join("")}<rect x="34" y="56" width="21" height="5" rx="1" fill="${a}"/>`,
      side:`<rect width="18" height="80" fill="#eef3f8"/><rect x="3" y="5" width="12" height="5" rx="1" fill="#fff"/><rect x="5" y="6.5" width="8" height="2" fill="#0c2340"/>${[16,19,22,30,33,41,44].map(y=>`<rect x="3" y="${y}" width="11" height="1.2" fill="#9aa2ad"/>`).join("")}<rect x="23" y="7" width="16" height="2" fill="#9aa2ad"/><rect x="23" y="18" width="14" height="3" fill="#0c2340"/><rect x="23" y="22.5" width="10" height="1.6" fill="${a}"/><rect x="23" y="30" width="32" height="1" fill="#0c2340"/>${[34,38,42].map(y=>`<rect x="23" y="${y}" width="32" height=".6" fill="#d5d9df"/>`).join("")}<rect x="40" y="50" width="15" height="2.5" fill="${a}"/>`,
      werkstatt:`<rect width="60" height="2" fill="${a}"/><rect x="5" y="6" width="16" height="4" fill="#0c2340"/><rect x="5" y="16" width="18" height="2" fill="#9aa2ad"/><rect x="5" y="25" width="50" height="10" rx="1" fill="#f6f7f9" stroke="#d5d9df" stroke-width=".4"/><rect x="5" y="25" width="1.2" height="10" fill="${a}"/><rect x="8" y="27.5" width="10" height="1.5" fill="#9aa2ad"/><rect x="24" y="27.5" width="12" height="1.5" fill="#9aa2ad"/><rect x="40" y="27.5" width="9" height="1.5" fill="#9aa2ad"/><rect x="8" y="30.5" width="12" height="2" fill="#151b24"/><rect x="24" y="30.5" width="14" height="2" fill="#151b24"/><rect x="5" y="39" width="50" height="3" fill="#eef3f8"/>${[44,47].map(y=>`<rect x="5" y="${y}" width="50" height=".6" fill="#d5d9df"/>`).join("")}<rect x="5" y="51" width="50" height="3" fill="#eef3f8"/><rect x="5" y="56" width="50" height=".6" fill="#d5d9df"/><rect x="38" y="62" width="17" height="3" fill="${a}"/>`,
      kompakt:`<rect x="5" y="4" width="14" height="4" fill="#0c2340"/><rect x="5" y="13" width="16" height="2" fill="#9aa2ad"/><rect x="5" y="22" width="50" height="1.4" fill="#0c2340"/>${[26,29,32,35,38,41,44,47].map(y=>`<rect x="5" y="${y}" width="50" height=".8" fill="#d5d9df"/>`).join("")}<rect x="38" y="52" width="17" height="3" fill="${a}"/>`
    };
    return `<svg viewBox="0 0 60 80" aria-hidden="true"><rect width="60" height="80" fill="#fff"/>${L[k]}</svg>`;
  }

  function vMehr(){
    const f=S.firma; const filled=["name","strasse","plz","ort","iban"].filter(k=>f[k]).length;
    const teile=UI.selVis.teile=[...S.teile].sort((a,b)=>(a.bez||"").localeCompare(b.bez||"","de"));
    const theme=getTheme(), akz=ACCENTS[f.akzent]?f.akzent:"repair", lay=pdfLayout();
    const texteSet=["textRechnung","textAngebot","haftung"].filter(k=>(f[k]||"").trim()).length;
    const invs=S.rechnungen.filter(r=>echteRe(r) && r.nr && dStatus(r)!=="entwurf");
    const years=[...new Set([String(new Date().getFullYear()), ...invs.map(r=>(r.datum||"").slice(0,4)).filter(Boolean), ...S.ausgaben.map(x=>(x.datum||"").slice(0,4)).filter(Boolean)])].sort().reverse();
    const csvCount=csvRows().length, ausCount=ausRowsFor(UI.csvYear + (UI.csvMonth ? "-"+UI.csvMonth : "")).length;
    const acc=(id,c,icon,title,meta,inner)=>`<div class="acc${UI.mopen===id?" open":""}" id="${id}"><button class="lrow" data-acc="${id}" aria-expanded="${UI.mopen===id}">${bdg(c,icon)}<span class="lmain"><b>${title}</b>${meta?`<small>${meta}</small>`:""}</span>${CHEV}</button><div class="accbody">${inner}</div></div>`;
    const nav=(act,c,icon,title,meta,end="")=>`<button class="lrow" data-act="${act}">${bdg(c,icon)}<span class="lmain"><b>${title}</b>${meta?`<small>${meta}</small>`:""}</span>${end?`<span class="lend">${end}</span>`:""}${CHEV}</button>`;
    const themeL={light:"Hell",dark:"Dunkel",system:"Wie das System"}[theme] + (NEU()?" · Plastisch":" · Klassisch");
    return `${accountGroup()}
      <div class="sgroup"><span class="glabel">Firma &amp; Vorlagen</span><div class="lgroup">
        ${nav("firma","blue",LU.building,"Firmendaten", f.name?esc(f.name)+(f.ort?" · "+esc(f.ort):""):"Name, Adresse, Bank, Logo", `<span class="pill ${filled===5?"s-bezahlt":"s-versendet"}">${filled===5?"Vollständig":filled+" von 5"}</span>`)}
        <div id="grpTexte">${nav("texte","indigo",LU.text,"Textbausteine", "Garantie, Angebote, Haftung", `<span class="pill ${texteSet?"s-bezahlt":"s-entwurf"}">${texteSet} von 3</span>`)}</div>
        ${acc("grpDesign","violet",LU.palette,"Design &amp; PDF-Layout", `${LAYOUTS[lay].l} · ${ACCENTS[akz].l}`, `<div class="card" style="gap:14px">
        <div class="setrow"><span class="lbl">Akzentfarbe der Belege (PDF)</span>
          <div class="swatches">${Object.entries(ACCENTS).map(([k,a])=>`<button class="sw" data-akzent="${k}" aria-pressed="${akz===k}"><i style="background:${a.c}"></i>${a.l}</button>`).join("")}</div></div>
        <div class="setrow"><span class="lbl">PDF-Design für Rechnungen &amp; Angebote</span>
          <div class="layouts">${Object.entries(LAYOUTS).map(([k,l])=>`<button class="lay" data-pdflayout="${k}" aria-pressed="${lay===k}">${layThumb(k)}<b>${l.l}</b><small>${l.d}</small></button>`).join("")}</div>
          <button class="linkbtn" data-act="pdfsample">${ico.preview} Beispiel-Blatt ansehen</button></div>
        <div class="lineform"><span><b style="font-weight:600">„BEZAHLT“-Stempel</b><br><small style="color:var(--muted)">Dezent auf bezahlten Rechnungen und im PDF</small></span><input type="checkbox" class="toggle" id="setStempel" ${f.stempel?"checked":""}></div>
      </div>`)}
      </div></div>
      <div class="sgroup"><span class="glabel">Datenverwaltung</span><div class="lgroup">
        ${acc("grpTeile","amber",LU.box,"Produkte &amp; Leistungen", `${S.teile.length} ${S.teile.length===1?"Eintrag":"Einträge"}`, `<div class="accpad">    ${ioBar("teile", S.teile.length, "Produkt", "Produkte")}
      ${teile.length? `<div class="box">${teile.map(t=>`<button class="kv${isPicked("teile",t.id)?" picked":""}" style="width:100%;background:none;border-left:0;border-right:0;border-bottom:0;text-align:left" ${UI.sel?.kind==="teile"?`data-pick="${t.id}"`:`data-teil="${t.id}"`}><span style="color:var(--fg);font-weight:600;display:flex;align-items:center;gap:10px;min-width:0">${UI.sel?.kind==="teile"?pickCircle():""}<span style="min-width:0">${t.artnr?`<span class="mono" style="color:var(--faint);margin-right:6px">${esc(t.artnr)}</span>`:""}${esc(t.bez)}${t.kategorie==="Dienstleistung"?` <span class="tag">Leistung</span>`:""}</span></span><span class="num">${eur(t.preis)}${t.kategorie==="Dienstleistung"?"":` · <span style="color:${(+t.bestand||0)<=1?"var(--red)":"var(--muted)"}">${+t.bestand||0} ${esc(t.einheit||"Stk.")}</span>`}</span></button>`).join("")}</div>${selBar("teile")}`
        : `<div class="card"><span style="color:var(--muted)">Legen Sie häufige Teile an (Display, Akku, Ladebuchse). Beim Auftrag und in der Rechnung wählen Sie sie dann mit einem Tipp aus, und der Bestand zählt mit.</span></div>`}
      <div class="btnrow"><button class="btn ghost" data-act="newteil">+ Produkt anlegen</button>${teile.length?"":`<button class="btn ghost" data-act="importTeile">${ico.upl} Produkte importieren</button>`}</div></div>`)}
        ${acc("grpBackup","green",LU.shield,"Datensicherung &amp; Backup", "Alles in einer Datei sichern", `
        <div class="card"><span style="color:var(--muted)">Sichert Firmendaten, Kunden, Aufträge, Rechnungen, Angebote, Ersatzteile und Ausgaben samt Belegfotos in einer Datei. Am besten regelmäßig herunterladen und z. B. in iCloud Drive ablegen.</span>
          <div class="btnrow"><button class="btn" data-act="backupExport">${ico.dl}Backup herunterladen</button><button class="btn ghost" data-act="backupImport">Backup wiederherstellen</button></div>
          <input type="file" id="backupFile" accept="application/json,.json" hidden>
          ${UI.pendingImport?`<div class="confirm"><span><b>Backup vom ${esc(deStamp(UI.pendingImport.exportiert)||"unbekannten Datum")} wiederherstellen?</b><br>${UI.pendingImport.kunden.length} Kunden, ${UI.pendingImport.auftraege.length} Aufträge, ${UI.pendingImport.rechnungen.length} Rechnungen/Angebote, ${UI.pendingImport.teile.length} Ersatzteile, ${UI.pendingImport.ausgaben.length} Ausgaben. Ihre aktuellen Daten werden dabei vollständig ersetzt.</span>
            <div class="btnrow"><button class="btn danger" data-act="backupApply">Ja, wiederherstellen</button><button class="btn ghost" data-act="backupCancel">Abbrechen</button></div></div>`:""}
        </div>
  `)}
        ${acc("grpCsv","teal",LU.table,"Buchhaltung (CSV / DATEV)", "Für den Steuerberater", `      <div class="card">
          <span style="color:var(--muted)">Rechnungen und Ausgaben eines Zeitraums als Tabellen für den Steuerberater. Öffnet sich in Excel, Numbers und DATEV-Importen.</span>
          <div class="csvrow"><select id="csvYear" class="input" aria-label="Jahr">${years.map(y=>`<option ${UI.csvYear===y?"selected":""}>${y}</option>`).join("")}</select>
            <select id="csvMonth" class="input" aria-label="Monat"><option value="">Ganzes Jahr</option>${MONTHS.map((n,i)=>`<option value="${pad(i+1)}" ${UI.csvMonth===pad(i+1)?"selected":""}>${n}</option>`).join("")}</select></div>
          <div class="exrow"><span><b>Rechnungen</b><small>${csvCount} im Zeitraum · Netto, MwSt., Brutto</small></span><button class="btn sm" data-act="csvExport" ${csvCount?"":"disabled"}>${ico.dl}CSV</button></div>
          <div class="exrow"><span><b>Ausgaben</b><small>${ausCount} im Zeitraum · Netto, Vorsteuer, Brutto</small></span><button class="btn sm" data-act="csvAus" ${ausCount?"":"disabled"}>${ico.dl}CSV</button></div>
          <div class="exrow"><span><b>Komplettpaket (ZIP)</b><small>Beide Tabellen plus alle Belegfotos und PDFs</small></span><button class="btn sm accent" data-act="paket" ${csvCount||ausCount?"":"disabled"}>${ico.dl}ZIP</button></div>
        </div>`)}
      </div></div>
      <div class="sgroup"><span class="glabel">App-Einstellungen</span><div class="lgroup">
        ${acc("grpLook","gray",LU.moon,"Erscheinungsbild", themeL, `<div class="card"><div class="setrow"><span class="lbl">Erscheinungsbild der App</span>
          <div class="seg">${[["light","Hell"],["dark","Dunkel"],["system","System"]].map(([k,l])=>`<button data-themeset="${k}" aria-pressed="${theme===k}">${l}</button>`).join("")}</div></div>
          <div class="setrow"><span class="lbl">Design</span>
          <div class="seg">${[["neu","Plastisch"],["klassisch","Klassisch"]].map(([k,l])=>`<button data-styleset="${k}" aria-pressed="${getStyle()===k}">${l}</button>`).join("")}</div></div>
        </div>`)}
        ${acc("grpBedienung","gray",LU.hand,"Bedienung", "Schütteln zum Rückgängigmachen", `<div class="card">
        <div class="exrow"><span><b>Schütteln zum Rückgängigmachen</b><small>${shakeInfo()}</small></span>${shakeBtn()}</div></div>`)}
        ${nav("tour","blue",LU.help,"Tour-Hilfe", "Kurze Einführung in die App")}
        ${S.auftraege.length?"":nav("examples","amber",LU.sparkle,"Beispiel-Daten laden","Zum Ausprobieren")}
      </div></div>
      <p class="syncnote">${GUEST?"Gastmodus: gespeichert nur auf diesem Gerät, nicht in der Cloud.":mode==="db"?"Gespeichert in Ihrem Konto – privat, auf allen Geräten gleich.":"Gespeichert in diesem Browser."}<br><small style="opacity:.7">WerkDoc · App-Stand ${APP_VER}</small></p>`;
  }

  /* ---------- view bindings ---------- */
  /* Aufklapp-Bereiche: Höhe weich animieren (auf und zu) */
  function accToggle(box, on){
    const body=box.querySelector(".accbody"), btn=box.querySelector("[data-acc]"); if(!body) return;
    btn?.setAttribute("aria-expanded", String(on));
    body.getAnimations().forEach(a=>a.cancel()); box.classList.remove("closing");
    if(reducedMotion() || !body.animate){ box.classList.toggle("open", on); return; }
    const ease="cubic-bezier(.3,.9,.3,1)";
    if(on){
      box.classList.add("open"); const h=body.scrollHeight;
      body.style.overflow="hidden";
      body.animate([{height:"0px",opacity:0,paddingTop:"0px",paddingBottom:"0px"},{height:h+"px",opacity:1}],{duration:380,easing:ease})
        .onfinish=()=>{ body.style.overflow=""; };
    } else {
      const h=body.offsetHeight; box.classList.add("closing"); box.classList.remove("open"); body.style.overflow="hidden";
      const an=body.animate([{height:h+"px",opacity:1},{height:"0px",opacity:0,paddingTop:"0px",paddingBottom:"0px"}],{duration:300,easing:"cubic-bezier(.4,0,.2,1)"});
      an.onfinish=()=>{ box.classList.remove("closing"); body.style.overflow=""; };
    }
  }
  let LIFT_DAY=null;
  function bindView(){
    const m=$("#main");
    if(LIFT_DAY && !$("#picker").hidden) $(`#main .day[data-day="${LIFT_DAY}"]`)?.classList.add("lifted");   // nach Neuzeichnen angehoben lassen
    // Langes Drücken auf einen Kalendertag → Aktionen für diesen Tag
    m.onpointerdown = e => {
      if(LP?.fired) LP=null;   // neuer Tipp: vorheriges Long-Press ist erledigt
      const d=e.target.closest(".day"); if(!d || (e.pointerType==="mouse" && e.button!==0)) return;
      clearTimeout(LP?.t); d.classList.add("pressing");
      LP={ d, x:e.clientX, y:e.clientY, fired:false, t:setTimeout(()=>{ LP.fired=true; LIFT_DAY=d.dataset.day; d.classList.remove("pressing"); d.classList.add("lp-done","lifted"); setTimeout(()=>d.classList.remove("lp-done"),420);
        try{ navigator.vibrate?.(40); }catch(_){} dayMenu(d.dataset.day); setTimeout(()=>{ if(LP?.fired) LP=null; }, 900); }, 500) };
    };
    const lpCancel=()=>{ if(LP && !LP.fired){ clearTimeout(LP.t); LP.d.classList.remove("pressing"); LP=null; } };
    m.onpointermove = e => { if(LP && !LP.fired && Math.hypot(e.clientX-LP.x, e.clientY-LP.y)>10) lpCancel(); };
    m.onpointerup = lpCancel; m.onpointercancel = lpCancel;
    m.oncontextmenu = e => { const d=e.target.closest(".day"); if(!d) return; e.preventDefault(); if(!LP?.fired && $("#picker").hidden){ lpCancel(); dayMenu(d.dataset.day); } };
    m.onclick = e => {
      if(LP?.fired){ LP=null; e.preventDefault(); return; }
      const t=e.target.closest("button"); if(!t) return;
      if(t.dataset.hint){ hidden[t.dataset.hint]=1; try{localStorage.setItem("rm-hints",JSON.stringify(hidden));}catch(e){} render(); return; }
      if(t.dataset.go){ const [v,f]=t.dataset.go.split(":"); if(v==="rechnungen"){ UI.docSeg="rechnungen"; UI.docFilter=f||"alle"; } else UI.filter=f||"offen"; switchView(v); return; }
      if(t.dataset.acc){ const id=t.dataset.acc, box=t.closest(".acc"), on=!box.classList.contains("open"); UI.mopen=on?id:null;
        $$("#main .acc.open").forEach(b=>{ if(b!==box) accToggle(b,false); });
        accToggle(box,on); if(on){ $$(".seg",box).forEach(sg=>segSync(sg,false)); setTimeout(()=>box.scrollIntoView({block:"nearest", behavior:reducedMotion()?"auto":"smooth"}), 380); } return; }
      if(t.dataset.f){ UI.filter=t.dataset.f; render(); return; }
      if(t.dataset.df){ UI.docFilter=t.dataset.df; render(); return; }
      if(t.dataset.seg){ UI.docSeg=t.dataset.seg; UI.docFilter="alle"; if(UI.sel?.kind==="rechnungen") UI.sel=null; render(); return; }
      if(t.dataset.styleset){ setStyle(t.dataset.styleset); toast(t.dataset.styleset==="neu"?"Design: Plastisch":"Design: Klassisch"); return; }
      if(t.dataset.themeset){ setTheme(t.dataset.themeset); toast({light:"Helles Design",dark:"Dunkles Design",system:"Design folgt dem System"}[t.dataset.themeset]); return; }
      if(t.dataset.akzent){ setFirma({akzent:t.dataset.akzent}); toast(`Akzentfarbe: ${ACCENTS[t.dataset.akzent].l}`); return; }
      if(t.dataset.pdflayout){ setFirma({pdfLayout:t.dataset.pdflayout}); toast(`PDF-Design: ${LAYOUTS[t.dataset.pdflayout].l}`); return; }
      if(t.dataset.pick && UI.sel){ const id=t.dataset.pick; UI.sel.ids.has(id) ? UI.sel.ids.delete(id) : UI.sel.ids.add(id); UI.sel.confirm=false; render(); return; }
      if(t.dataset.job) return morphOpen(t, ()=>openJobDetail(t.dataset.job));
      if(t.dataset.doc) return openDoc(t.dataset.doc);
      if(t.dataset.aus) return openAusgabe(t.dataset.aus);
      if(t.dataset.am!=null){ const d=+t.dataset.am; if(d===0) UI.ausMonth=today().slice(0,7); else { const [y,mo]=UI.ausMonth.split("-").map(Number); const n=new Date(y,mo-1+d,1); UI.ausMonth=`${n.getFullYear()}-${pad(n.getMonth()+1)}`; } render(); return; }
      if(t.dataset.kunde) return openKunde(t.dataset.kunde);
      if(t.dataset.teil) return openTeil(t.dataset.teil);
      if(t.dataset.day){ UI.calDay=t.dataset.day; render(); return; }
      if(t.dataset.cz){ setCalZoom(t.dataset.cz); return; }
      if(t.dataset.wday){ UI.calDay=t.dataset.wday; UI.calMonth=UI.calDay.slice(0,7); const r=t.getBoundingClientRect(); setCalZoom("day", r.left+r.width/2, r.top+r.height/2); return; }
      if(t.dataset.w!=null||t.dataset.dd!=null){ const n=+(t.dataset.w??t.dataset.dd), step=t.dataset.w!=null?7:1;
        if(n===0) UI.calDay=today(); else { const d=new Date(UI.calDay+"T12:00"); d.setDate(d.getDate()+n*step); UI.calDay=isoDay(d); }
        UI.calMonth=UI.calDay.slice(0,7); render(); const v=$("#main #calZoomArea"); if(v && v.animate && !reducedMotion() && n) v.animate([{opacity:0,transform:`translateX(${n*24}px)`},{opacity:1,transform:"none"}],{duration:260,easing:EASE_OUT}); return; }
      if(t.dataset.m!=null){ const d=+t.dataset.m; if(d===0){ UI.calMonth=today().slice(0,7); UI.calDay=today(); } else { const [y,mo]=UI.calMonth.split("-").map(Number); const n=new Date(y,mo-1+d,1); UI.calMonth=`${n.getFullYear()}-${pad(n.getMonth()+1)}`; } render(); return; }
      const a=t.dataset.act;
      if(a==="newjob") openAuftrag(); if(a==="newjobday") openAuftrag(null, UI.calDay);
      if(a==="examples") loadExamples(); if(a==="newdoc") openDocEditor({typ:UI.docSeg==="angebote"?"angebot":"rechnung"});
      if(a==="newkunde") openKunde(); if(a==="firma") openFirma(); if(a==="newteil") openTeil();
      if(a==="texte") openTexte();
      if(a==="qaRechnung") openDocEditor({typ:"rechnung"}); if(a==="qaAuftrag") openAuftrag(); if(a==="qaKunde") openKunde(); if(a==="qaBeleg") newAusgabe();
      if(a==="tour") startTour(UI.lastTab||"home");
      if(a==="shakeOn"){ shakeEnable().then(ok=>{ toast(ok?"Schütteln zum Rückgängigmachen ist an":"Bewegungssensor nicht freigegeben"); render(); }); return; }
      if(a==="shakeOff"){ shakeDisable(); toast("Schütteln ist aus"); render(); return; }
      if(a==="selStart"){ UI.sel={kind:t.dataset.kind, ids:new Set(), confirm:false}; render(); return; }
      if(a==="selDone"){ UI.sel=null; render(); return; }
      if(a==="selAll" && UI.sel){ const vis=UI.selVis[UI.sel.kind].map(x=>x.id); const all=vis.length && vis.every(id=>UI.sel.ids.has(id)); UI.sel.ids = all ? new Set() : new Set(vis); UI.sel.confirm=false; render(); return; }
      if(a==="selDel" && UI.sel?.ids.size){ UI.sel.confirm=true; render(); return; }
      if(a==="selNo" && UI.sel){ UI.sel.confirm=false; render(); return; }
      if(a==="selYes" && UI.sel){ const {kind}=UI.sel; let ids=[...UI.sel.ids]; UI.sel=null;
        const kept = kind==="rechnungen" ? ids.filter(id=>{ const r=S.rechnungen.find(x=>x.id===id); return r && docLocked(r); }) : [];
        ids=ids.filter(id=>!kept.includes(id)); if(ids.length) removeMany(kind,ids); else render();
        toast(`${ids.length} ${selWord(kind,ids.length)} gelöscht${kept.length?` · ${kept.length} erstellte Rechnung${kept.length===1?"":"en"} bleib${kept.length===1?"t":"en"} erhalten`:""}`); return; }
      if(a==="selStorno" && UI.sel){ const ids=UI.sel.ids; UI.sel=null; const list=S.rechnungen.filter(r=>ids.has(r.id) && dTyp(r)==="rechnung" && r.nr && !["entwurf","storniert"].includes(dStatus(r)));
        const upd=list.map(r=>({...r, status:"storniert", verlauf:[...(r.verlauf||[]), {t:nowStamp(), e:"Status: Storniert"}]})); delete upd.bezahlt;
        upd.forEach(o=>upsertLocal("rechnungen",o)); lsSave(); render();
        if(mode==="db") (async()=>{ for(const o of upd){ const {id,...b}=o; try{ await dbRefs.rechnungen.doc(id).set(b); }catch(e){ toast("Stornieren teilweise nicht gespeichert"); break; } } })();
        toast(`${upd.length} Rechnung${upd.length===1?"":"en"} storniert`); return; }
      if(a==="importKunden") pickCsv("kunden"); if(a==="importTeile") pickCsv("teile");
      if(a==="importDocs") pickCsv("rechnungen"); if(a==="exportDocs") exportDocsMenu();
      if(a==="exportKunden") exportMenu("kunden"); if(a==="exportTeile") exportMenu("teile");
      if(a==="pdfsample") openViewer(sampleDoc(), `<b>Beispiel-Blatt · ${LAYOUTS[pdfLayout()].l}</b><span>So sehen Ihre Belege mit den aktuellen Einstellungen aus.</span>`);
      if(a==="csvExport") exportCsv();
      if(a==="delAcct"){ openDelAcct(); return; }
      if(a==="logout"){ logout(); return; } if(a==="logoutYes"){ logoutNow(); return; } if(a==="logoutNo"){ LOGOUT_ASK=null; render(); return; }
      if(a==="syncNow"){ cloudSyncNow().then(()=>toast(CLOUD.status==="err"?CLOUD.msg:"Synchronisiert")); return; }
      if(a==="login"){ CLOUD.skip=false; showAuth("login"); return; }
      if(a==="guestReg"){ leaveGuest("register"); return; } if(a==="guestExit"){ leaveGuest("login"); return; } if(a==="guestReset"){ resetGuest(); return; }
      if(a==="newAus") newAusgabe(); if(a==="multiAus") pickMulti(); if(a==="ausExport") ausExportMenu();
      if(a==="csvAus") exportAusCsv(UI.csvYear + (UI.csvMonth ? "-"+UI.csvMonth : ""));
      if(a==="paket") exportPaket(UI.csvYear + (UI.csvMonth ? "-"+UI.csvMonth : ""), true);
      if(a==="backupExport") exportBackup();
      if(a==="backupImport") $("#backupFile").click();
      if(a==="backupApply") applyBackup(UI.pendingImport);
      if(a==="backupCancel"){ UI.pendingImport=null; render(); }
    };
    fillThumbs(m);
    const q=$("#q"); if(q) q.oninput = () => { UI.q=q.value; renderSoon(); };
    const bf=$("#backupFile"); if(bf) bf.onchange = importBackup;
    const st=$("#setStempel"); if(st) st.onchange = () => { setFirma({stempel:st.checked}); toast(st.checked?"„BEZAHLT“-Stempel an":"„BEZAHLT“-Stempel aus"); };
    const cy=$("#csvYear"); if(cy) cy.onchange = () => { UI.csvYear=cy.value; render(); };
    const cm=$("#csvMonth"); if(cm) cm.onchange = () => { UI.csvMonth=cm.value; render(); };
  }

  /* ---------- sheet ---------- */
  let sheetSave=null, sheetRight=null;
  function openSheet(title, body, onSave, saveLabel="Speichern", opts={}){
    $("#sTitle").innerHTML=title; pdfVorschauFrei($("#sBody")); $("#sBody").innerHTML=body; $("#sBody").scrollTop=0;
    const sb=$("#sSave"); sheetSave=onSave; sheetRight=opts.onRight||null;
    if(opts.onRight){ sb.hidden=false; sb.className="hbtn icon"; sb.innerHTML=opts.rightIcon; sb.setAttribute("aria-label",opts.rightLabel||""); }
    else { sb.className="hbtn go"; sb.textContent=saveLabel; sb.removeAttribute("aria-label"); sb.hidden=!onSave; }
    $("#sCancel").textContent = opts.cancelLabel || (onSave||opts.onRight ? "Abbrechen" : "Schließen");
    const f=$("#sFoot"); if(opts.foot){ f.innerHTML=opts.foot; f.hidden=false; } else { f.innerHTML=""; f.hidden=true; }
    if(!SHEET_INSTANT && $("#sheet").hidden) MORPH=null;
    SHEET_SNAP=null; setTimeout(()=>{ if(!$("#sheet").hidden) SHEET_SNAP=sheetSnap(); }, 0);   // Ausgangszustand merken (nach dem Befüllen)
    $("#scrim").hidden=false; $("#sheet").hidden=false;
    if(SHEET_INSTANT){ SHEET_INSTANT=false; const sh=$("#sheet"), sc=$("#scrim");                 // Morph: sofort im Endzustand (Animation übernimmt View Transition / clip-path)
      sh.classList.add("notrans","on"); sc.classList.add("notrans","on"); void sh.offsetWidth;
      requestAnimationFrame(()=>{ sh.classList.remove("notrans"); sc.classList.remove("notrans"); fitPapers(); }); return; }
    requestAnimationFrame(()=>{ $("#scrim").classList.add("on"); $("#sheet").classList.add("on"); fitPapers(); });
  }
  /* Karte → Detail: fließende Verwandlung (View Transitions API, sonst clip-path-Rückfall) */
  let MORPH=null, SHEET_INSTANT=false;
  const canVT = () => !!document.startViewTransition && !reducedMotion();
  function morphOpen(card, fn){
    if(!card || reducedMotion() || !$("#sheet").hidden){ fn(); return; }
    const r=card.getBoundingClientRect(); SHEET_INSTANT=true; fn(); MORPH={id:card.dataset.job};
    const sh=$("#sheet"), q=sh.getBoundingClientRect(); if(!sh.animate) return;
    const ins=`inset(${Math.max(0,r.top-q.top)}px ${Math.max(0,q.right-r.right)}px ${Math.max(0,q.bottom-r.bottom)}px ${Math.max(0,r.left-q.left)}px round 18px)`;
    // Fenster wächst ruhig aus der Karte heraus – Inhalt bleibt unverzerrt, blendet sanft ein
    sh.animate([{clipPath:ins, transform:"translateY(0)"},{clipPath:"inset(0px 0px 0px 0px round 22px)", transform:"none"}],{duration:460,easing:"cubic-bezier(.22,.9,.24,1)"});
    $("#sBody").animate([{opacity:0, transform:"translateY(14px)"},{opacity:1, transform:"none"}],{duration:340,delay:110,easing:"cubic-bezier(.2,.8,.2,1)",fill:"backwards"});
    $(".sheet-h")?.animate([{opacity:.0},{opacity:1}],{duration:260,delay:60,fill:"backwards"});
    $("#scrim").animate([{opacity:0},{opacity:1}],{duration:380,easing:"ease-out"});
  }
  function closeSheet(){
    SHEET_SNAP=null;
    const m=MORPH; MORPH=null; const sh=$("#sheet"), sc=$("#scrim");
    const card = m && !sh.hidden && !reducedMotion() && sh.animate ? $(`#main [data-job="${m.id}"]`) : null, cr=card?.getBoundingClientRect();
    if(card && cr.bottom>60 && cr.top<innerHeight-60){                                      // ruhig zurück in die Karte
      const q=sh.getBoundingClientRect();
      const ins=`inset(${Math.max(0,cr.top-q.top)}px ${Math.max(0,q.right-cr.right)}px ${Math.max(0,q.bottom-cr.bottom)}px ${Math.max(0,cr.left-q.left)}px round 18px)`;
      $("#sBody").animate([{opacity:1},{opacity:0}],{duration:160,fill:"forwards"});
      sc.animate([{opacity:1},{opacity:0}],{duration:320,fill:"forwards"});
      const an=sh.animate([{clipPath:"inset(0px 0px 0px 0px round 22px)", opacity:1},{clipPath:ins, opacity:.0}],{duration:340,easing:"cubic-bezier(.4,0,.2,1)",fill:"forwards"});
      an.onfinish=()=>{ sh.classList.add("notrans"); sc.classList.add("notrans"); sh.classList.remove("on"); sc.classList.remove("on"); sc.hidden=true; sh.hidden=true;
        pdfVorschauFrei($("#sBody")); $("#sBody").innerHTML=""; $("#sFoot").innerHTML=""; sh.getAnimations().forEach(a=>a.cancel()); sc.getAnimations().forEach(a=>a.cancel()); $("#sBody").getAnimations().forEach(a=>a.cancel());
        requestAnimationFrame(()=>{ sh.classList.remove("notrans"); sc.classList.remove("notrans"); });
        card.animate?.([{transform:"scale(.97)"},{transform:"none"}],{duration:260,easing:"cubic-bezier(.2,.9,.3,1.2)"}); };
      return;
    }
    $("#scrim").classList.remove("on"); $("#sheet").classList.remove("on");
    setTimeout(()=>{ $("#scrim").hidden=true; $("#sheet").hidden=true; pdfVorschauFrei($("#sBody")); $("#sBody").innerHTML=""; $("#sFoot").innerHTML=""; }, 230);
  }
  /* ---------- Segment-Knöpfe: gleitender Schieber wie bei iOS ---------- */
  const SEG_POS=new Map();
  const segKey = seg => { const b=seg.querySelector("button"); return b ? ([...b.attributes].map(a=>a.name).filter(n=>n.startsWith("data-")).join(",") || seg.className) : ""; };
  function segSync(seg, animate=true){
    const on=seg.querySelector(':scope > button[aria-pressed="true"]'); let th=seg.querySelector(":scope > .seg-thumb");
    if(!on){ if(th) th.style.opacity="0"; return; }
    if(!seg.offsetWidth || !on.offsetWidth) return;      // Layout-Maße: unabhängig von laufenden Zoom-/Blatt-Animationen
    if(!th){ th=document.createElement("i"); th.className="seg-thumb"; th.setAttribute("aria-hidden","true"); seg.prepend(th); seg.classList.add("has-thumb"); }
    const x=on.offsetLeft, w=on.offsetWidth, k=segKey(seg), prev=SEG_POS.get(k);
    const put=(x,w)=>{ th.style.transform=`translateX(${x}px)`; th.style.width=w+"px"; };
    if(!animate || reducedMotion() || (!th.dataset.ready && !prev)){ th.style.transition="none"; put(x,w); void th.offsetWidth; th.style.transition=""; }
    else if(!th.dataset.ready){ th.style.transition="none"; put(prev.x,prev.w); void th.offsetWidth; th.style.transition=""; put(x,w); }
    else put(x,w);
    th.style.opacity="1"; th.dataset.ready="1"; SEG_POS.set(k,{x,w});
  }
  let SEG_RAF=0;
  const segAll = (animate=true) => { cancelAnimationFrame(SEG_RAF); SEG_RAF=requestAnimationFrame(()=>$$(".seg").forEach(s=>segSync(s,animate))); };
  new MutationObserver(muts=>{
    for(const m of muts){ if(m.type==="childList" ? [...m.addedNodes].some(n=>n.nodeType===1 && !n.classList?.contains("seg-thumb")) : m.target.closest?.(".seg")) return segAll(); }
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-pressed"]});
  addEventListener("resize", ()=>segAll(false));
  segAll(false);

  /* ---------- Rechnungen: nach rechts wischen = als bezahlt markieren ---------- */
  const PAYICO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  function docBezahlt(id){
    const r=S.rechnungen.find(x=>x.id===id); if(!r) return;
    setDocStatus(r, "bezahlt", false);
    toastAction(`${shownNr(r)} bezahlt · ${eur(calc(r).brutto)}`, "Rückgängig", ()=>undoLast());
  }
  (()=>{
    let g=null, OPEN=null, suppress=0;
    const ACT=96;
    const W = row => row.getBoundingClientRect().width;
    const btnOf = row => row.querySelector(":scope > .lrow");
    const setX = (row, x, anim) => { const b=btnOf(row); if(!b) return; const tr = anim ? "transform .32s cubic-bezier(.2,.9,.3,1)" : "none";
      b.style.transition=tr; b.style.transform = x ? `translateX(${x}px)` : "";
      const a=row.querySelector(".payact"); if(a){ a.style.transition = anim ? "width .32s cubic-bezier(.2,.9,.3,1)" : "none"; a.style.width = Math.max(0,x)+"px"; } };
    const close = (row, anim=true) => { if(!row) return; setX(row, 0, anim); row.classList.remove("open","armed","swiping"); if(OPEN===row) OPEN=null; };
    const pay = row => { const id=row.dataset.swp; setX(row, W(row), true); row.classList.add("armed");
      try{ navigator.vibrate?.(20); }catch(_){}
      setTimeout(()=>{ OPEN=null; docBezahlt(id); }, 300); };
    document.addEventListener("touchstart", e => {
      if(e.touches.length!==1){ g=null; return; }
      const row=e.target.closest?.("#main .swpay");
      if(OPEN && OPEN!==row && !e.target.closest?.(".payact")){ close(OPEN); suppress=Date.now(); }
      if(!row || UI.sel || e.target.closest(".payact")) return;
      const t=e.touches[0];
      g={row, x:t.clientX, y:t.clientY, lock:0, base: row.classList.contains("open") ? ACT : 0, cur:0, t0:performance.now()};
      g.cur=g.base;
    }, {passive:true, capture:true});
    document.addEventListener("touchmove", e => {
      if(!g) return; const t=e.touches[0], dx=t.clientX-g.x, dy=t.clientY-g.y;
      if(!g.lock){ if(Math.abs(dx)<9 && Math.abs(dy)<9) return; g.lock = Math.abs(dx)>Math.abs(dy)*1.15 ? 1 : -1; if(g.lock===1) g.row.classList.add("swiping"); }
      if(g.lock!==1) return;
      if(e.cancelable) e.preventDefault();
      let x=g.base+dx; if(x<0) x=x*.25;                           // nach links nur leicht nachgeben
      g.cur=x; setX(g.row, x, false); g.row.classList.toggle("armed", x > W(g.row)*.5);
    }, {passive:false, capture:true});
    const end = () => {
      if(!g) return; const s=g; g=null;
      if(s.lock!==1) return;
      suppress=Date.now(); s.row.classList.remove("swiping");
      const v=(s.cur-s.base)/Math.max(1,performance.now()-s.t0);
      if(s.cur > W(s.row)*.5 || (v > 1.1 && s.cur > ACT)) return pay(s.row);          // ganz durchgewischt → bezahlt
      if(s.cur > ACT*.5 || v > .45){ setX(s.row, ACT, true); s.row.classList.add("open"); s.row.classList.remove("armed"); OPEN=s.row; return; }
      close(s.row);
    };
    document.addEventListener("touchend", end, {capture:true});
    document.addEventListener("touchcancel", end, {capture:true});
    document.addEventListener("click", e => {
      const b=e.target.closest?.("[data-swpay]");
      if(b){ e.preventDefault(); e.stopPropagation(); const row=b.closest(".swpay"); if(row) pay(row); return; }
      if(Date.now()-suppress<450 && e.target.closest?.("#main")){ e.preventDefault(); e.stopPropagation(); return; }
      if(OPEN && e.target.closest?.("#main")){ e.preventDefault(); e.stopPropagation(); close(OPEN); }
    }, true);
  })();
  
  /* ---------- Rechnungen & Angebote: Halten = Schnellmenü (wie bei den Kunden) ---------- */
  function docMenu(id, row){
    const r=S.rechnungen.find(x=>x.id===id); if(!r) return;
    const t=dTyp(r), T=TYP[t], st=dStatus(r), isR=t==="rechnung", nr=shownNr(r), k=kunde(r.kundeId);
    const O=[]; const add=(label,sub,fn,cls)=>O.push({label,sub,fn,cls});
    if(st==="entwurf"){
      add("Bearbeiten", "Positionen, Kunde und Texte ändern", ()=>openDocEditor({id:r.id}));
      add(T.make, "Nummer vergeben und fertigstellen", ()=>{ openDocEditor({id:r.id}); setTimeout(()=>$("#eMake")?.click(),0); });
      add("Vorschau ansehen", "So sieht das Blatt aus", ()=>openViewer(r, `<b>Entwurf</b><span>Die Nummer wird beim Erstellen vergeben.</span>`));
      add("Entwurf löschen", "Rückgängig per Hinweis oder Schütteln", ()=>{ remove("rechnungen", r.id); toastAction("Entwurf gelöscht", "Rückgängig", ()=>undoLast()); }, "danger");
    } else {
      if(!["storniert","abgelehnt"].includes(st)) add("Versenden", k?.mail ? `PDF teilen – z. B. an ${k.mail}` : "PDF teilen per WhatsApp, E-Mail oder AirDrop", ()=>{ savePdf(r); if(st==="offen") setTimeout(()=>toastAction("Als versendet markieren?", "Ja", ()=>setDocStatus(r,"versendet",false), 7000), 900); });
      if(st==="offen") add("Als versendet markieren", "Rechnung ist beim Kunden", ()=>setDocStatus(r,"versendet",false));
      if(isR && ["offen","versendet","ueberfaellig"].includes(st)) add("Als bezahlt markieren", `Geld ist eingegangen (${eur(calc(r).brutto)}) – Datum wählen`, ()=>pickPaidDate(r, d=>setDocStatus(r,"bezahlt",false,d)));
      if(isR && st==="bezahlt") add("Zahlungsdatum ändern", r.bezahltAm?`Aktuell: ${deDate(r.bezahltAm)}`:"Noch kein Datum hinterlegt", ()=>pickPaidDate(r, d=>setDocStatus(r,"bezahlt",false,d)));
      if(isR && st==="bezahlt") add("Zahlung zurücknehmen", "Wieder als offen führen", ()=>setDocStatus(r,"offen",false));
      if(!isR && ["offen","versendet"].includes(st)){ add("Angenommen", "Kunde hat zugesagt", ()=>setDocStatus(r,"akzeptiert",false)); add("Abgelehnt", "Kunde hat abgesagt", ()=>setDocStatus(r,"abgelehnt",false)); }
      if(!isR && st!=="abgelehnt") add("In Rechnung umwandeln", "Positionen werden übernommen", ()=>{ const d=newDocFrom({typ:"rechnung", from:r}); renderEditor(d,false); });
      add("Ansehen", "Blatt und Verlauf öffnen", ()=>openDoc(r.id));
      if(isR && st!=="storniert") add("Korrigieren", "Stornieren und als neue Rechnung kopieren", ()=>docStorno(r, true));
      if(isR && st==="storniert") add("Als neue Rechnung kopieren", "Gleiche Positionen, neue Nummer", ()=>{ const d=newDocFrom({typ:"rechnung", from:r}); renderEditor(d,false); });
      if(isR && st!=="storniert") add("Stornieren", "Ungültig – bleibt 10 Jahre zur Nachweisführung", ()=>docStorno(r, false), "danger");
    }
    row?.classList.add("lifted");
    openPicker(`${T.l} ${st==="entwurf"?"(Entwurf)":nr}${k?` · ${k.name}`:""}`, O.map((o,i)=>({label:o.label, sub:o.sub, cls:o.cls, i})), o=>O[o.i].fn());
  }
  // Stornieren mit Rückfrage; auf Wunsch gleich eine korrigierte Kopie öffnen
  function docStorno(r, korrektur){
    setTimeout(()=>openPicker(`${shownNr(r)} stornieren?`, [
      {label: korrektur ? "Stornieren & neu erstellen" : "Ja, stornieren", sub: korrektur ? "Danach öffnet sich eine Kopie zum Korrigieren" : "Kann über „Status ändern“ zurückgesetzt werden", v:"ja", cls:"danger"}],
      () => { setDocStatus(r, "storniert", false); if(korrektur){ const d=newDocFrom({typ:"rechnung", from:r}); renderEditor(d,false); } }), 260);
  }
  (()=>{
    let g=null, suppress=0;
    const cancel=()=>{ if(!g) return; clearTimeout(g.t); g.b.classList.remove("pressing"); };
    document.addEventListener("touchstart", e => {
      g=null; if(e.touches.length!==1 || UI.sel) return;
      const b=e.target.closest?.("#main .lrow[data-doc]"); if(!b) return;
      const t=e.touches[0]; g={b, x:t.clientX, y:t.clientY, fired:false};
      b.classList.add("pressing");
      g.t=setTimeout(()=>{ if(!g || g.b!==b) return; g.fired=true; b.classList.remove("pressing"); try{ navigator.vibrate?.(35); }catch(_){} docMenu(b.dataset.doc, b); }, 520);
    }, {passive:true, capture:true});
    document.addEventListener("touchmove", e => { if(!g || g.fired) return; const t=e.touches[0]; if(Math.hypot(t.clientX-g.x, t.clientY-g.y)>9){ cancel(); g=null; } }, {passive:true, capture:true});
    const end=()=>{ if(!g) return; const s=g; cancel(); g=null; if(s.fired) suppress=Date.now(); };
    document.addEventListener("touchend", end, {capture:true}); document.addEventListener("touchcancel", end, {capture:true});
    document.addEventListener("click", e => { if(Date.now()-suppress<450 && e.target.closest?.("#main [data-doc]")){ e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener("contextmenu", e => { const b=e.target.closest?.("#main .lrow[data-doc]"); if(!b || UI.sel) return; e.preventDefault(); docMenu(b.dataset.doc, b); });
  })();

  /* ---------- Kundenliste: Halten = Menü (Bearbeiten/Löschen), nach links wischen = Löschen ---------- */
const TRASH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>`;
function kundeRowWrap(k, inner){
  const row = pickWrap("kunden", k.id, inner);
  if(UI.sel?.kind==="kunden") return row;
  return `<div class="swrow" data-swk="${k.id}"><div class="swact"><button type="button" data-swdel="${k.id}" aria-label="${esc(k.name)} löschen">${TRASH}<span>Löschen</span></button></div>${row}</div>`;
}
function toastAction(msg, label, fn, ms=6000){
  const t=$("#toast"); t.innerHTML=`<span>${esc(msg)}</span><button type="button">${esc(label)}</button>`; t.classList.add("on","act");
  t.querySelector("button").onclick=()=>{ t.classList.remove("on","act"); fn(); };
  clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove("on","act"), ms);
}
function kundeLoeschen(id){
  const k=kunde(id); if(!k) return;
  const n=S.auftraege.filter(a=>a.kundeId===id).length;
  remove("kunden", id);
  toastAction(`${k.name} gelöscht${n?` · ${n} Auftr${n===1?"ag":"äge"} ohne Kunde`:""}`, "Rückgängig", ()=>undoLast());
}
function kundeMenu(id, row){
  const k=kunde(id); if(!k) return;
  row?.classList.add("lifted");
  openPicker(k.name, [
    {label:"Bearbeiten", sub:"Kontakt und Adresse ändern", v:"edit"},
    {label:"Löschen", sub:"Rückgängig per Hinweis oder Schütteln", v:"del", cls:"danger"}],
    o => o.v==="edit" ? openKunde(id) : kundeLoeschen(id));
}
(()=>{
  let g=null, OPEN=null, suppress=0;
  const ACT=96;   // Breite des aufgedeckten Löschen-Knopfs
  const W = row => row.getBoundingClientRect().width;
  const btnOf = row => row.querySelector(":scope > .lrow");
  const setX = (row, x, anim) => { const b=btnOf(row); if(!b) return; b.style.transition = anim ? "transform .32s cubic-bezier(.2,.9,.3,1)" : "none"; b.style.transform = x ? `translateX(${x}px)` : "";
    const a=row.querySelector(".swact"); if(a){ a.style.transition = anim ? "width .32s cubic-bezier(.2,.9,.3,1)" : "none"; a.style.width = Math.max(0,-x)+"px"; } };
  const close = (row, anim=true) => { if(!row) return; setX(row, 0, anim); row.classList.remove("open","armed","swiping"); if(OPEN===row) OPEN=null; };
  const wipe = row => { const id=row.dataset.swk, h=row.offsetHeight; setX(row, -W(row), true); row.classList.add("armed");
    setTimeout(()=>{ row.style.transition="height .25s ease, opacity .2s ease"; row.style.height=h+"px"; void row.offsetHeight; row.style.height="0px"; row.style.opacity="0"; }, 200);
    setTimeout(()=>{ OPEN=null; kundeLoeschen(id); }, 430); };
  const lpDone = row => { if(!g) return; g.fired=true; btnOf(row)?.classList.remove("pressing"); try{ navigator.vibrate?.(35); }catch(e){} kundeMenu(row.dataset.swk, btnOf(row)); };
  document.addEventListener("touchstart", e => {
    if(e.touches.length!==1){ g=null; return; }
    const row=e.target.closest?.("#main .swrow");
    if(OPEN && OPEN!==row && !e.target.closest?.(".swact")){ close(OPEN); suppress=Date.now(); }
    if(!row || UI.sel || e.target.closest(".swact")) return;
    const t=e.touches[0], base=row.classList.contains("open") ? -ACT : 0;
    g={row, x:t.clientX, y:t.clientY, dx:0, lock:0, base, cur:base, fired:false, t0:performance.now()};
    btnOf(row)?.classList.add("pressing");
    g.lp=setTimeout(()=>{ if(g && g.row===row && !g.lock) lpDone(row); }, 520);
  }, {passive:true, capture:true});
  document.addEventListener("touchmove", e => {
    if(!g) return; const t=e.touches[0], dx=t.clientX-g.x, dy=t.clientY-g.y;
    if(!g.lock){ if(Math.abs(dx)<9 && Math.abs(dy)<9) return; g.lock = Math.abs(dx)>Math.abs(dy)*1.15 ? 1 : -1; clearTimeout(g.lp); btnOf(g.row)?.classList.remove("pressing");
      if(g.lock===1) g.row.classList.add("swiping"); }
    if(g.lock!==1 || g.fired) return;
    if(e.cancelable) e.preventDefault();
    let x=g.base+dx; if(x>0) x=x*.25;                          // nach rechts nur leicht nachgeben
    g.cur=x; setX(g.row, x, false); g.row.classList.toggle("armed", x < -W(g.row)*.5);
  }, {passive:false, capture:true});
  const end = () => {
    if(!g) return; const s=g; g=null; clearTimeout(s.lp); btnOf(s.row)?.classList.remove("pressing");
    if(s.fired){ suppress=Date.now(); return; }
    if(s.lock!==1) return;
    suppress=Date.now(); s.row.classList.remove("swiping");
    const v=(s.cur-s.base)/Math.max(1,performance.now()-s.t0);           // Geschwindigkeit (px/ms)
    if(s.cur < -W(s.row)*.5 || (v < -1.1 && s.cur < -ACT)) return wipe(s.row);   // ganz durchgewischt → löschen
    if(s.cur < -ACT*.5 || v < -.45){ setX(s.row, -ACT, true); s.row.classList.add("open"); s.row.classList.remove("armed"); OPEN=s.row; return; }
    close(s.row);
  };
  document.addEventListener("touchend", end, {capture:true});
  document.addEventListener("touchcancel", end, {capture:true});
  // Klick direkt nach dem Wischen/Halten nicht als „Öffnen“ werten
  document.addEventListener("click", e => {
    const del=e.target.closest?.("[data-swdel]");
    if(del){ e.preventDefault(); e.stopPropagation(); const row=del.closest(".swrow"); if(row) wipe(row); return; }
    if(Date.now()-suppress<450 && e.target.closest?.("#main")){ e.preventDefault(); e.stopPropagation(); return; }
    if(OPEN && e.target.closest?.("#main")){ e.preventDefault(); e.stopPropagation(); close(OPEN); }
  }, true);
  // Computer: Rechtsklick auf einen Kunden öffnet das Menü
  document.addEventListener("contextmenu", e => { const row=e.target.closest?.("#main .swrow"); if(!row || UI.sel) return; e.preventDefault(); kundeMenu(row.dataset.swk, btnOf(row)); });
})();

/* ---------- Schutz vor versehentlichem Schließen mit ungespeicherten Eingaben ---------- */
  let SHEET_SNAP=null;
  function sheetSnap(){
    return $$("#sBody input, #sBody textarea, #sBody select, #sFoot input, #sFoot textarea, #sFoot select")
      .filter(e=>e.type!=="file" && e.type!=="search" && !e.readOnly && !e.closest("[data-noguard]"))
      .map(e=>e.type==="checkbox"||e.type==="radio" ? (e.checked?"1":"0") : e.value).join("\u0001");
  }
  const sheetDirty = () => SHEET_SNAP!==null && !$("#sheet").hidden && sheetSnap()!==SHEET_SNAP;
  function sheetSaveAction(){
    if($("#eDraft")) return {label:"Als Entwurf speichern", sub:"Später fertigstellen", run:()=>$("#eDraft").click()};
    if(sheetSave && !sheetRight && !$("#sSave").hidden) return {label:"Speichern", sub:"Eingaben übernehmen", run:()=>$("#sSave").click()};
    return null;
  }
  const sheetGuarded = () => !!sheetSaveAction() && sheetDirty();
  function requestCloseSheet(){
    if(!sheetGuarded()){ closeSheet(); return; }
    const act=sheetSaveAction();
    openPicker("Änderungen nicht gespeichert", [
      {label:act.label, sub:act.sub, v:"save"},
      {label:"Verwerfen", sub:"Eingaben gehen verloren", v:"drop", cls:"danger"}],
      o => o.v==="save" ? act.run() : closeSheet());
    const c=$("#pkClose"); if(c){ c.textContent="Weiter bearbeiten"; }
    try{ navigator.vibrate?.(12); }catch(e){}
  }
  $("#sCancel").onclick=requestCloseSheet; $("#scrim").onclick=requestCloseSheet;
  document.addEventListener("keydown", e=>{ if(e.key!=="Escape") return; if(!$("#viewer").hidden) return closeViewer(); if(!$("#picker").hidden) return closePicker(); if(!$("#sheet").hidden) requestCloseSheet(); });
  $("#sSave").onclick=()=>{ if(sheetRight) return sheetRight(); if(sheetSave && sheetSave()!==false) closeSheet(); };
  const val = id => ($("#"+id)?.value ?? "").trim();

  function openPicker(title, opts, onPick){
    const p=$("#picker"), sc=$("#pscrim"); clearTimeout(PK_T); p.classList.remove("out"); sc.classList.remove("out");
    p.innerHTML=`<h3>${esc(title)}</h3>${opts.map((o,i)=>`<button class="opt${o.cls?" "+o.cls:""}" data-i="${i}" style="--i:${i}"><span>${esc(o.label)}${o.sub?`<small>${esc(o.sub)}</small>`:""}</span>${o.pill?`<span class="pill s-${o.pill}">${DST[o.pill]||""}</span>`:""}</button>`).join("")}<button class="btn ghost wide" id="pkClose" style="--i:${opts.length}">Abbrechen</button>`;
    const fresh = p.hidden; sc.hidden=false; p.hidden=false; PK_OPEN=Date.now();
    if(fresh){ p.classList.remove("in"); void p.offsetWidth; p.classList.add("in"); }
    p.onclick=e=>{ if(Date.now()-PK_OPEN<450) return; const b=e.target.closest("[data-i]"); if(b){ closePicker(true); onPick(opts[+b.dataset.i]); } else if(e.target.closest("#pkClose")) closePicker(); };
  }
  let PK_T=0;
  function closePicker(instant){
    const p=$("#picker"), sc=$("#pscrim"); LIFT_DAY=null; $$(".day.lifted, .lrow.lifted").forEach(d=>d.classList.remove("lifted"));
    if(p.hidden) return;
    if(instant || reducedMotion()){ p.hidden=true; sc.hidden=true; p.classList.remove("in","out"); sc.classList.remove("out"); return; }
    p.classList.add("out"); sc.classList.add("out");
    PK_T=setTimeout(()=>{ p.hidden=true; sc.hidden=true; p.classList.remove("in","out"); sc.classList.remove("out"); }, 230);
  }
  let PK_OPEN=0;
  $("#pscrim").onclick=()=>{ if(Date.now()-PK_OPEN<450) return; closePicker(); };

  function paperBox(r){
    if(layOf(r)==="neutral" || isTest(r)) return pdfBox(r);   // Testrechnung: echtes PDF, damit das Wasserzeichen sichtbar ist
    return `<div class="pscale" data-zoomdoc><div class="pinner">${paperHtml(r)}</div></div>`; }
  // Layout „Neutral“: Die Vorschau ist das echte PDF (rechnungPdf.js), mit pdf.js gezeichnet – kein HTML-Nachbau.
  // So sieht man in WerkDoc exakt das Blatt, das auch als PDF rausgeht und das die Website verschickt.
  const PDF_PREV=new Map(); let PDFJS=null;
  function ladePdfJs(){
    if(!PDFJS) PDFJS=Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.js?url")])
      .then(([lib,w])=>{ lib.GlobalWorkerOptions.workerSrc=w.default; return lib; }).catch(e=>{ PDFJS=null; throw e; });
    return PDFJS;
  }
  function pdfBox(r){
    const id="pv"+uid(); PDF_PREV.set(id, r); setTimeout(()=>zeichnePdfVorschau(id), 0);
    return `<div class="pscale" data-zoomdoc><div class="pinner pdfprev" id="${id}"><div class="pdfseite"></div></div></div>`;
  }
  // v76: Jede Vorschau räumt hinter sich auf – pdf.js-Dokument zerstören (Worker-Speicher), Seiten-Ressourcen freigeben,
  // laufendes Zeichnen abbrechen, wenn die Vorschau geschlossen oder durch einen anderen Beleg ersetzt wurde,
  // und Canvas-Bitmaps sofort freigeben (iPhone/Safari hat ein knappes Canvas-Speicherlimit).
  const PDF_LAUF=new Map();   // id → { abbruch, task }
  const canvasFrei = c => { try{ c.width=0; c.height=0; }catch(e){} };
  function pdfVorschauFrei(root){
    if(!root) return;
    root.querySelectorAll(".pdfprev").forEach(el=>{ PDF_PREV.delete(el.id); const l=PDF_LAUF.get(el.id); if(l){ l.abbruch=true; try{ l.task?.cancel(); }catch(e){} } });
    root.querySelectorAll(".pdfprev canvas").forEach(canvasFrei);
  }
  async function zeichnePdfVorschau(id){
    const r=PDF_PREV.get(id); PDF_PREV.delete(id); const el=document.getElementById(id); if(!el||!r) return;
    const lauf={abbruch:false, task:null, laden:null}; PDF_LAUF.set(id, lauf);
    const weg = () => lauf.abbruch || !el.isConnected;          // Vorschau inzwischen geschlossen/ersetzt → Ergebnis verwerfen
    let seiten=[];
    try{
      await SCHRIFT_P; if(weg()) return; const lib=await ladePdfJs(); if(weg()) return;
      lauf.laden=lib.getDocument({data:buildPdfDoc(r).output("arraybuffer"), isEvalSupported:false});
      const pdf=await lauf.laden.promise;
      const px=2.5;   // 2,5 Bildpunkte je Blatt-Pixel: scharf auch beim Vergrößern
      for(let i=1;i<=pdf.numPages;i++){
        if(weg()) return;
        const page=await pdf.getPage(i), vp1=page.getViewport({scale:1}), vp=page.getViewport({scale:794/vp1.width*px});
        const c=document.createElement("canvas"); c.width=Math.round(vp.width); c.height=Math.round(vp.height); seiten.push(c);
        c.style.height=Math.round(vp.height/px)+"px";
        lauf.task=page.render({canvasContext:c.getContext("2d"), viewport:vp});
        try{ await lauf.task.promise; } finally{ lauf.task=null; page.cleanup(); }
      }
      if(weg()) return;
      el.replaceChildren(...seiten); seiten=[]; fitPapers();
    }catch(e){
      if(weg() || e?.name==="RenderingCancelledException") return;
      console.warn("PDF-Vorschau:", e); el.innerHTML=`<div class="pdfseite pdffehler">Vorschau nicht verfügbar – bitte „PDF speichern / teilen“ nutzen.</div>`;
    }finally{
      PDF_LAUF.delete(id);
      seiten.forEach(canvasFrei);                                  // nicht angezeigte Seiten sofort freigeben
      lauf.laden?.destroy().catch(()=>{});                         // pdf.js-Dokument + eigenen Worker beenden (Bild ist schon im Canvas)
    }
  }
  function fitPapers(root=document){
    $$(".pscale", root).forEach(el=>{ const inner=$(".pinner",el); const pe=el.parentElement, cs=getComputedStyle(pe); const w=pe.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight); const s=Math.min(w/794, 2.5)*(+el.dataset.z||1);
      el.style.width=(794*s)+"px"; inner.style.transform=`scale(${s})`; el.style.height=(inner.offsetHeight*s)+"px"; });
  }
  window.addEventListener("resize", ()=>fitPapers());
  function openViewer(r, note){
    $("#vTitle").textContent = TYP[dTyp(r)].l;
    const n=$("#vNote"); if(note){ n.innerHTML=note; n.hidden=false; } else n.hidden=true;
    pdfVorschauFrei($("#vBody")); $("#vBody").innerHTML = paperBox(r); $("#viewer").hidden=false;
    const imgs=$$("#vBody img"); fitPapers($("#viewer")); imgs.forEach(i=>i.complete||i.addEventListener("load",()=>fitPapers($("#viewer")),{once:true}));
  }
  function closeViewer(){ $("#viewer").hidden=true; pdfVorschauFrei($("#vBody")); $("#vBody").innerHTML=""; }
  function zoomViewer(dir){ const el=$("#vBody .pscale"); if(!el) return; let z=+el.dataset.z||1; z=Math.max(1,Math.min(3, z+(dir>0?.5:-.5))); el.dataset.z=z; fitPapers($("#viewer")); }
  $("#vClose").onclick=closeViewer; $("#vIn").onclick=()=>zoomViewer(1); $("#vOut").onclick=()=>zoomViewer(-1);

  /* ---------- position editor (shared) ---------- */
  let POS_IMEI="";   // IMEI des Belegs im Editor (für die Zeile „Serien-/IMEI-Nr.“ bei neuen Ersatzteil-Positionen)
  function einhOpts(sel){ const s=sel||"Stk."; const list=EINH.some(e=>e[0]===s)?EINH:[...EINH,[s,s]]; return list.map(([k,l])=>`<option value="${esc(k)}" ${k===s?"selected":""}>${esc(l)} (${esc(k)})</option>`).join(""); }
  function posRow(p={}){
    return `<div class="pcard" ${p.teilId?`data-teil="${p.teilId}"`:""}>
      <div class="prow1"><input class="pt" placeholder="Titel der Position" value="${esc(p.bez)}" aria-label="Titel der Position"><button class="x" type="button" aria-label="Position entfernen">×</button></div>
      <textarea class="pd" rows="${String(p.text||"").split("\n").length>1?2:1}" placeholder="Beschreibung unter dem Titel (optional)" aria-label="Beschreibung der Position">${esc(p.text||"")}</textarea>
      <div class="prow2"><label>Menge<span class="qstep"><button type="button" class="qm" data-qd="-1" aria-label="Menge verringern">−</button><input class="pm r" inputmode="decimal" value="${numIn(p.menge??1)}"><button type="button" class="qm" data-qd="1" aria-label="Menge erhöhen">+</button></span></label><label>Einheit<select class="pe">${einhOpts(p.einheit)}</select></label><label><span class="pplbl">${priceLabel()}</span><input class="pp r" inputmode="decimal" placeholder="0,00" value="${numIn(p.preis)}"></label></div>
      <div class="ptot">${eur((+p.menge||0)*(+p.preis||0))}</div><div class="ptax tm-${posTax().m}">${posTaxNote((+p.menge||0)*(+p.preis||0))}</div></div>`;
  }
  function posSection(pos, title="Positionen"){
    const opts = S.teile.map(t=>`<option value="${t.id}">${esc(t.bez)} – ${eur(t.preis)}</option>`).join("");
    return `<div class="sec"><h4>${ico.list}<span class="sp">${title}</span><button type="button" class="btn sm" id="addPos" aria-label="Position hinzufügen">${ico.plus}</button></h4>
      <div class="ptools"><button type="button" class="btn ghost sm" id="addLabor">+ Arbeitszeit</button>${S.teile.length?`<select id="addTeil" class="btn ghost sm" aria-label="Ersatzteil hinzufügen"><option value="">+ Ersatzteil…</option>${opts}</select>`:""}</div>
      <div id="posRows" style="display:flex;flex-direction:column;gap:10px">${(pos||[]).map(posRow).join("")}</div>
      <div class="lineform" style="border-top:1px solid var(--line);padding-top:10px"><span class="lbl">Positionen gesamt <small class="ptag tm-${posTax().m}" id="posSumTag">${posSumTag()}</small></span><strong class="num" id="posSum">${eur(sumPos(pos))}</strong></div></div>`;
  }
  function bindPos(onChange=()=>{}){
    const rows=$("#posRows");
    const upd=(silent)=>{ const m=posTax().m;
      $$(".pcard",rows).forEach(c=>{ const a=parseNum($(".pm",c).value)*parseNum($(".pp",c).value); $(".ptot",c).textContent=eur(a);
        const t=$(".ptax",c); if(t){ t.textContent=posTaxNote(a); t.className="ptax tm-"+m; } const l=$(".pplbl",c); if(l) l.textContent=priceLabel(); });
      $("#posSum").textContent=eur(sumPos(readPos())); const tg=$("#posSumTag"); if(tg){ tg.textContent=posSumTag(); tg.className="ptag tm-"+m; }
      if(silent!==true) onChange(); };
    rows._upd=()=>upd(true);
    const add=p=>{ rows.insertAdjacentHTML("beforeend",posRow(p)); upd(); };
    $("#addPos").onclick=()=>{ add({menge:1,einheit:"Stk."}); rows.lastElementChild.querySelector(".pt").focus(); };
    $("#addLabor").onclick=()=>add({bez:"Arbeitszeit / Reparatur", menge:1, einheit:"psch.", preis:S.firma.pauschale??39});
    // Ersatzteil = Reparatur zum Festpreis – gleiches Muster wie auf der Website (rechnungPdf.js)
    const at=$("#addTeil"); if(at) at.onchange=()=>{ const t=S.teile.find(x=>x.id===at.value); if(t){
      // Reinigung und Glastausch haben auch als Dienstleistung eine Garantie-Zeile
      const imei=($("#fImei")?.value ?? POS_IMEI ?? "").trim(), dienst=t.kategorie==="Dienstleistung" && !leistungsArt(t.bez)?.garantie;
      add(dienst ? {bez:t.bez, menge:1, einheit:t.einheit||"Stk.", preis:t.preis, teilId:t.id}
        : {bez:positionsTitel(t.bez,"",""), text:positionsText(t.garantie, imei, t.bez, S.firma.garantie), menge:1, einheit:t.einheit||"Stk.", preis:t.preis, teilId:t.id}); }
      at.value=""; };
    rows.oninput=upd; rows.onchange=upd;
    rows.onclick=e=>{ if(e.target.classList.contains("x")){ e.target.closest(".pcard").remove(); upd(); return; }
      const q=e.target.closest(".qm"); if(q){ e.preventDefault(); const inp=$(".pm",q.parentNode); const v=Math.max(0, Math.round((parseNum(inp.value)+(+q.dataset.qd))*100)/100); inp.value=numIn(v||0); upd(); } };
  }
  function readPos(){ return $$("#posRows .pcard").map(r=>{ const tx=($(".pd",r)?.value||"").trim(); return {bez:$(".pt",r).value.trim(), ...(tx?{text:tx}:{}), menge:parseNum($(".pm",r).value), einheit:$(".pe",r).value, preis:parseNum($(".pp",r).value), ...(r.dataset.teil?{teilId:r.dataset.teil}:{})}; }).filter(p=>p.bez||p.preis); }

  function kundeSelect(sel, idp){
    const kOpts = [...S.kunden].sort((x,y)=>x.name.localeCompare(y.name,"de")).map(k=>`<option value="${k.id}" ${sel===k.id?"selected":""}>${esc(k.name)}</option>`).join("");
    return `<select id="${idp}Kunde" class="input"><option value="">Bitte wählen</option>${kOpts}</select>
      <button type="button" class="linkbtn" id="${idp}NewK"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="var(--link)"/><path d="M12 7v10M7 12h10" stroke="var(--surface)" stroke-width="2.2" stroke-linecap="round"/></svg>Neuen Kunden anlegen</button>
      <div id="${idp}NewKBox" hidden style="display:flex;flex-direction:column;gap:8px"><input class="input" id="${idp}KName" placeholder="Vor- und Nachname"><input class="input" id="${idp}KTel" inputmode="tel" placeholder="Telefon (optional)"></div>`;
  }
  function bindKundeSelect(idp){
    $(`#${idp}NewK`).onclick=()=>{ const b=$(`#${idp}NewKBox`); b.hidden=!b.hidden; if(!b.hidden){ $(`#${idp}Kunde`).value=""; $(`#${idp}KName`).focus(); } };
  }
  function readKunde(idp){
    const box=$(`#${idp}NewKBox`);
    if(box && !box.hidden){ const n=val(idp+"KName"); if(!n) return {err:"Bitte den Kundennamen eintragen"}; const k={id:uid(),nr:nextKundenNr(),name:n,tel:val(idp+"KTel"),created:today()}; return {neu:k, id:k.id}; }
    return {id:val(idp+"Kunde")};
  }

  /* ---------- Auftrag form ---------- */
  function openAuftrag(id, presetDay){
    POS_TAX=null;
    const a = id ? S.auftraege.find(x=>x.id===id) : null;
    const t = a?.termin || ((presetDay||today())+"T10:00");
    openSheet(a?`Auftrag <small>#${esc(a.nr)}</small>`:"Neuer Auftrag", `
      <div class="group"><span class="glabel">Gerät</span><div class="box">
        <div class="field stack"><label for="fGeraet">Gerät &amp; Reparatur</label><input id="fGeraet" placeholder="z. B. iPhone 13 Pro – Display" value="${esc(a?.geraet)}"></div>
        <div class="field stack micfield"><label for="fProblem">Fehlerbeschreibung</label><textarea id="fProblem" placeholder="Was ist kaputt? Zustand bei Annahme? – oder Mikrofon antippen und einsprechen">${esc(a?.problem)}</textarea>${micBtn("fProblem","problem")}</div>
        <div class="field stack micfield"><label for="fBericht">Reparaturbericht <small>(für den Kunden)</small></label><textarea id="fBericht" placeholder="Was wurde gemacht? – Mikrofon antippen und frei erzählen, die KI formuliert den Bericht">${esc(a?.bericht)}</textarea>${micBtn("fBericht","bericht")}</div>
        <div class="field"><label for="fImei">IMEI / Seriennr.</label><input id="fImei" class="mono" placeholder="optional" value="${esc(a?.imei)}"></div>
        <div class="field"><label for="fZubehoer">Zubehör</label><input id="fZubehoer" placeholder="z. B. Hülle, Ladekabel" value="${esc(a?.zubehoer)}"></div>
      </div></div>
      <div class="group"><span class="glabel">Zustand bei Annahme · Fotos</span><div class="box jfbox"><div class="jfgrid" id="jfGrid"></div><p class="help">Bis zu 4 Fotos von Kratzern, Glasbruch &amp; Co. vor der Reparatur – mit Datum und Uhrzeit. Schützt vor falschen Reklamationen.</p></div></div>
      <div class="sec"><h4>${ico.card}Kunde</h4>${kundeSelect(a?.kundeId,"a")}</div>
      <div class="group"><span class="glabel">Termin &amp; Status</span><div class="box">
        <div class="field"><label for="fDate">Termin</label><input id="fDate" type="date" value="${t.slice(0,10)}"></div>
        <div class="field"><label for="fTime">Uhrzeit</label><input id="fTime" type="time" value="${t.length>10?t.slice(11,16):""}"></div>
        <div class="field"><label for="fErl">Repariert am</label><input id="fErl" type="date" value="${esc(a?.erledigt||"")}"></div>
        <div class="field"><label for="fStatus">Status</label><select id="fStatus">${Object.entries(STATUS).map(([k,v])=>`<option value="${k}" ${(a?.status||"angenommen")===k?"selected":""}>${v.l}</option>`).join("")}</select></div>
      </div><p class="help">„Repariert am“ erscheint grün im Kalender.</p></div>
      ${posSection(a?.positionen, "Positionen (Teile & Arbeit)")}
      ${a?`<button class="btn danger" id="delJob">Auftrag löschen</button><div id="delConfirm"></div>`:""}
    `, () => {
      const geraet=val("fGeraet"); if(!geraet){ toast("Bitte das Gerät eintragen"); $("#fGeraet").focus(); return false; }
      const k=readKunde("a"); if(k.err){ toast(k.err); return false; } if(k.neu) save("kunden",k.neu);
      const d=val("fDate"), tm=val("fTime");
      let status=val("fStatus"), erledigt=val("fErl");
      if(erledigt && STATUS[status].n<3) status="fertig";
      const obj={...(a||{id:uid(),nr:nextJobNr(),created:today()}), geraet, problem:val("fProblem"), bericht:$("#fBericht").value.trim(), imei:val("fImei"), zubehoer:val("fZubehoer"), kundeId:k.id, termin:d?(tm?`${d}T${tm}`:d):"", erledigt, status, positionen:readPos()};
      jfCommit(obj);
      if(status==="abgeholt" && !obj.abgeholtAm) obj.abgeholtAm=today();
      save("auftraege",obj); toast(a?"Auftrag gespeichert":`Auftrag #${obj.nr} angelegt`);
      if(!a) setTimeout(()=>openSigPad(obj.id,"annahme",{neu:true}), 420);
      if(d){ UI.calMonth=d.slice(0,7); UI.calDay=d; }
    });
    bindPos(); bindKundeSelect("a"); jfInit(a);
    bindMics($("#sBody"), () => ({ geraet:val("fGeraet"), problem:val("fProblem"), positionen:readPos() }));
    if(!S.kunden.length && !a){ $("#aNewKBox").hidden=false; }
    const dj=$("#delJob"); if(dj) dj.onclick=()=>confirmBox(`Auftrag #${esc(a.nr)} endgültig löschen? Rechnungen bleiben erhalten.`, ()=>{ remove("auftraege",a.id); closeSheet(); toast("Auftrag gelöscht"); });
  }
  function confirmBox(text, yes){
    const c=$("#delConfirm"); c.innerHTML=`<div class="confirm"><span>${text}</span><div class="btnrow"><button class="btn danger" id="delYes">Ja, löschen</button><button class="btn ghost" id="delNo">Behalten</button></div></div>`;
    $("#delYes").onclick=yes; $("#delNo").onclick=()=>{ c.innerHTML=""; }; c.scrollIntoView({block:"nearest",behavior:"smooth"});
  }

  /* ---------- Auftrag detail ---------- */
  function openJobDetail(id){
    const a=S.auftraege.find(x=>x.id===id); if(!a) return; pushRecent("job",id);
    const k=kunde(a.kundeId); const docs=S.rechnungen.filter(r=>r.auftragId===a.id);
    openSheet(`Auftrag <small>#${esc(a.nr)}</small>`, `
      <div><span class="pill s-${a.status}">${STATUS[a.status].l}</span><h2 style="font-family:var(--f-display);font-size:26px;margin:8px 0 2px;text-wrap:balance">${esc(a.geraet)}</h2>
      <div class="meta"><span>${ico.user}${esc(k?.name||"Ohne Kunde")}</span>${k?.tel?`<span>${ico.phone}<span style="user-select:all">${esc(k.tel)}</span></span>`:""}</div></div>
      ${a.fotos?.length?`<div class="group"><span class="glabel">Zustand bei Annahme</span><div class="jfgrid ro">${a.fotos.map((f,i)=>`<button class="jf" data-jfv="${f.id}" data-jfi="${i}" aria-label="Zustandsfoto ${i+1}"><span class="jfimg" data-thumb="${f.id}"></span><small>${jfStamp(f.ts)}</small></button>`).join("")}</div></div>`:""}
      <div class="group"><span class="glabel">Unterschrift des Kunden</span><div class="sigs-box">${sigTile(a,"annahme")}${sigTile(a,"abholung")}</div></div>
      <div class="group"><span class="glabel">Status ändern</span><div class="steps">${Object.entries(STATUS).map(([s,v])=>`<button class="step a${v.n}" data-st="${s}" aria-pressed="${a.status===s}">${v.l}</button>`).join("")}</div>
      ${a.status!=="fertig"&&a.status!=="abgeholt"?`<button class="btn accent" id="doneToday">${ico.check} Heute repariert</button>`:""}</div>
      <div class="box">
        <div class="kv"><span>Termin</span><span>${a.termin?deDate(a.termin)+(a.termin.length>10?", "+a.termin.slice(11,16)+" Uhr":""):"—"}</span></div>
        <div class="kv"><span>Repariert am</span><span>${a.erledigt?deDate(a.erledigt):"—"}</span></div>
        ${a.abgeholtAm?`<div class="kv"><span>Abgeholt am</span><span>${deDate(a.abgeholtAm)}</span></div>`:""}
        ${a.imei?`<div class="kv"><span>IMEI / Seriennr.</span><span class="mono">${esc(a.imei)}</span></div>`:""}
        ${a.zubehoer?`<div class="kv"><span>Zubehör</span><span>${esc(a.zubehoer)}</span></div>`:""}
        ${a.problem?`<div class="kv" style="flex-direction:column;gap:4px"><span>Fehler</span><span style="text-align:left;font-weight:500;white-space:pre-line">${esc(a.problem)}</span></div>`:""}
        ${a.bericht?`<div class="kv" style="flex-direction:column;gap:4px"><span>Reparaturbericht</span><span style="text-align:left;font-weight:500;white-space:pre-line">${esc(a.bericht)}</span></div>`:""}
      </div>
      <div class="group"><span class="glabel">Positionen</span><div class="box">
        ${(a.positionen||[]).map(p=>`<div class="kv"><span style="color:var(--fg)">${numIn(p.menge)} ${esc(p.einheit||"Stk.")} · ${esc(p.bez)}</span><span class="num">${eur(p.menge*p.preis)}</span></div>`).join("") || `<div class="kv"><span>Noch keine Positionen</span><span></span></div>`}
        <div class="total"><span>Summe</span><span class="num">${eur(sumPos(a.positionen))}</span></div></div></div>
      ${docs.length?`<div class="group"><span class="glabel">Dokumente zu diesem Auftrag</span><div class="lgroup">${docs.map(r=>docCard(r,true)).join("")}</div></div>`:""}
      ${jobAusHtml(a)}
      ${msgButtons(a,k)}
      <div class="btnrow">
        <button class="btn" id="mkInv">${ico.doc} Rechnung erstellen</button>
        <button class="btn ghost" id="mkKva">Kostenvoranschlag</button>
        <button class="btn ghost" id="editJob">Bearbeiten</button>
      </div>`, null);
    $$(".step").forEach(b=>b.onclick=()=>{ const s=b.dataset.st; const o={...a,status:s}; if(s==="fertig"&&!o.erledigt) o.erledigt=today(); if(s==="abgeholt"){ if(!o.erledigt) o.erledigt=today(); if(!o.abgeholtAm) o.abgeholtAm=today(); } save("auftraege",o); toast(STATUS[s].l); openJobDetail(a.id);
      if(s==="abgeholt" && a.status!=="abgeholt" && !a.sign?.abholung) setTimeout(()=>openSigPad(a.id,"abholung"), 350); });
    $$("#sBody [data-sig]").forEach(b=>b.onclick=()=>sigTap(a.id, b.dataset.sig));
    const dt=$("#doneToday"); if(dt) dt.onclick=()=>{ save("auftraege",{...a,status:"fertig",erledigt:today()}); toast("Als repariert eingetragen"); openJobDetail(a.id); };
    $("#editJob").onclick=()=>openAuftrag(a.id);
    $$("#sBody [data-jfv]").forEach(b=>b.onclick=async()=>{ const r=await BILD.get(b.dataset.jfv); if(r) showBeleg(r,{title:`Zustand bei Annahme · Foto ${+b.dataset.jfi+1} · ${jfStamp(a.fotos[+b.dataset.jfi]?.ts)}`}); else toast("Foto nicht verfügbar"); });
    $("#mkInv").onclick=()=>openDocEditor({typ:"rechnung", auftragId:a.id});
    $("#mkKva").onclick=()=>openDocEditor({typ:"kva", auftragId:a.id});
    $$("#sBody [data-doc]").forEach(b=>b.onclick=()=>openDoc(b.dataset.doc));
    $$("#sBody [data-aus]").forEach(b=>b.onclick=()=>openAusgabe(b.dataset.aus)); fillThumbs($("#sBody"));
    $("#jobAus").onclick=()=>newAusgabe(a.id);
  }

  /* ---------- Dokument-Editor ---------- */
  function newDocFrom({typ="rechnung", auftragId="", kundeId="", from=null}){
    const f=S.firma, d=today();
    const base = { id:uid(), typ, nr:"", status:"entwurf", kundeId, auftragId, geraet:"", imei:"", datum:d, leistung:d,
      faellig:addDays(d, typ==="rechnung" ? +(f.ziel??14) : 30), positionen:[], ku:!!f.kleinunternehmer, mwst:f.kleinunternehmer?0:19, brutto:!f.netto, rabatt:0, notiz:defaultNote(typ), verlauf:[], created:nowStamp() };
    if(from){ Object.assign(base, {kundeId:from.kundeId, auftragId:from.auftragId||"", geraet:from.geraet||"", imei:from.imei||"", positionen:(from.positionen||[]).map(p=>({...p})), ku:dKu(from), mwst:dMwst(from), brutto:dBrutto(from), rabatt:from.rabatt||0, ausDoc:from.id}); }
    if(auftragId){ const a=S.auftraege.find(x=>x.id===auftragId); if(a) Object.assign(base, {kundeId:a.kundeId, geraet:a.geraet, imei:a.imei||"", leistung:a.erledigt||d, positionen:(a.positionen||[]).map(p=>({einheit:"Stk.",...p}))}); }
    return base;
  }
  function openDocEditor(o){
    const existing = o.id ? S.rechnungen.find(r=>r.id===o.id) : null;
    const d = existing ? JSON.parse(JSON.stringify(existing)) : newDocFrom(o);
    if(!d.verlauf) d.verlauf=[];
    renderEditor(d, !!existing);
  }
  function collectEditor(d){
    const k=readKunde("e"); d._kundeNeu=null; d._kErr=null;
    if(k.neu){ d._kundeNeu=k.neu; d.kundeId=k.id; } else if(!k.err) d.kundeId=k.id; else d._kErr=k.err;
    d.auftragId=val("eAuftrag"); d.datum=val("eDatum")||today(); d.faellig=val("eFaellig"); d.leistung=val("eLeistung")||d.datum;
    d.geraet=val("eGeraet"); d.positionen=readPos();
    if($("#eTest")) d.test=$("#eTest").checked; if(d.typ!=="rechnung" || !d.test) delete d.test;
    d.ku=$("#eKu").checked; d.mwst=d.ku?0:Math.max(0,parseNum(val("eMwst"))); d.rabatt=Math.max(0,Math.min(100,parseNum(val("eRabatt")))); d.brutto=$("#eBrutto").checked; d.notiz=$("#eNotiz").value.trim();
    return d;
  }
  function renderEditor(d, isEdit){
    const T=TYP[d.typ]; POS_TAX={m:docTaxMode(d), p:dKu(d)?0:(d.mwst??19)}; POS_IMEI=d.imei||"";
    const jobs=S.auftraege.filter(a=>!d.kundeId || a.kundeId===d.kundeId).sort((x,y)=>(y.created||"").localeCompare(x.created||""));
    const jOpts=jobs.map(a=>`<option value="${a.id}" ${d.auftragId===a.id?"selected":""}>#${esc(a.nr)} · ${esc(a.geraet)}</option>`).join("");
    const title = isEdit ? `${T.l} bearbeiten` : ({rechnung:"Neue Rechnung", angebot:"Neues Angebot", kva:"Neuer Kostenvoranschlag"})[d.typ];
    const ek=d.ekRef, ekAus=d.ausgabeId ? S.ausgaben.find(a=>a.id===d.ausgabeId) : null;
    openSheet(title, `
      ${ek?`<div class="hint" id="eEkHint"><span><b>Aus Händlerbeleg:</b> ${esc(ekRefTxt(ek))}<br><small style="color:var(--muted)">Nur intern – steht nicht auf der Rechnung. ${d.nr?"":"Jetzt noch <b>Kunde</b> und <b>Verkaufspreis</b> eintragen, dann „Erstellen“."}</small>${ekAus?`<br><button type="button" class="linkbtn" id="eEkOpen">Händlerbeleg ansehen</button>`:""}</span></div>`:""}
      <div class="sec"><h4>${ico.doc}Dokumenttyp</h4>
        <div class="seg">${Object.entries(TYP).map(([k,v])=>`<button type="button" data-typ="${k}" aria-pressed="${d.typ===k}">${k==="kva"?"KVA":v.l}</button>`).join("")}</div>
        ${d.typ==="kva"?`<p class="help">Kostenvoranschlag: unverbindliche Schätzung vor der Reparatur.</p>`:""}
        ${d.typ==="rechnung" && !d.nr && (testErlaubt() || d.test) ? `<div class="lineform"><span><b style="font-weight:600">Testrechnung</b><br><small style="color:var(--muted)">Nummer ${esc(fmtNr("test",1).replace("001","…"))}, „TESTRECHNUNG – ungültig“ auf dem PDF, kein GiroCode. Zählt nirgends mit und lässt sich löschen.</small></span><input type="checkbox" class="toggle" id="eTest" ${d.test?"checked":""}></div>`:""}</div>
      <div class="sec"><h4>${ico.card}Kunde &amp; Auftrag</h4>
        <span class="lbl">Kunde *</span>${kundeSelect(d.kundeId,"e")}
        <div style="border-top:1px solid var(--line);padding-top:10px;display:flex;flex-direction:column;gap:6px"><span class="lbl">Verknüpfter Auftrag (optional)</span>
        <select id="eAuftrag" class="input"><option value="">Auftrag hinzufügen…</option>${jOpts}</select>
        <input id="eGeraet" class="input" placeholder="Gerät / Betreff, z. B. iPhone X – Ladebuchse" value="${esc(d.geraet)}"></div></div>
      <div class="sec"><h4>${ico.cal}Datum</h4>
        <div class="lineform"><span>${d.typ==="rechnung"?"Rechnungsdatum":"Datum"}</span><input type="date" class="input" id="eDatum" value="${d.datum}"></div>
        <div class="lineform"><span>${T.dateL}</span><input type="date" class="input" id="eFaellig" value="${d.faellig||""}"></div>
        <div class="lineform"><span>Leistungsdatum</span><input type="date" class="input" id="eLeistung" value="${d.leistung||d.datum}"></div></div>
      ${posSection(d.positionen)}
      <div class="sec"><h4>${ico.pct}Steuern &amp; Rabatt</h4>
        <span class="glabel tmhead">Steuer-Modus für diesen Beleg</span>
        ${taxModeHtml("eTax", docTaxMode(d), dKu(d)?19:(d.mwst||19))}
        <input type="checkbox" id="eKu" hidden ${dKu(d)?"checked":""}><input type="checkbox" id="eBrutto" hidden ${dBrutto(d)?"checked":""}>
        <div class="lineform" id="eMwstRow" ${dKu(d)?"hidden":""}><span>MwSt.-Satz (%)</span><input class="input" id="eMwst" inputmode="decimal" value="${numIn(dKu(d)?0:d.mwst)}" ${dKu(d)?"disabled":""}></div>
        <div class="tmnow tm-${docTaxMode(d)}" id="eBruttoTxt"></div>
        <div class="kuhint" id="eKuHint" ${dKu(d)?"":"hidden"}>${ico.doc}<span><b>Brutto = Netto.</b> Auf dem Beleg steht automatisch:<br><i>„Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.“</i></span></div>
        <div class="lineform"><span>Rabatt (%)</span><input class="input" id="eRabatt" inputmode="decimal" placeholder="0" value="${d.rabatt?numIn(d.rabatt):""}"></div>
        <div class="sumlines" id="docSum">${sumLinesHtml(calc(d))}</div></div>
      <div class="sec"><h4>${ico.text}<span class="sp">Hinweis auf dem Blatt</span>${defaultNote(d.typ)?`<button type="button" class="linkbtn" id="eNoteStd">Standardtext</button>`:""}</h4><textarea id="eNotiz" class="input" rows="4" placeholder="${d.typ==="rechnung"?"z. B. Garantie-Hinweis – Standardtext unter Einstellungen › Textbausteine":"z. B. Reparaturdauer – Standardtext unter Einstellungen › Textbausteine"}">${esc(d.notiz)}</textarea>
        ${S.firma.haftung?`<p class="help" style="margin:0">Der Haftungsausschluss aus den Textbausteinen steht zusätzlich klein unten auf dem Blatt.</p>`:""}</div>
      ${isEdit?`<button class="btn danger" id="delDoc">Entwurf löschen</button><div id="delConfirm"></div>`:""}
    `, null, "", {
      onRight:()=>{ collectEditor(d); openViewer(d, `<b>Vorschau – noch nicht gespeichert</b><span>${d.nr?"":"Entwurf · Die Nummer wird beim Erstellen vergeben."}</span>`); },
      rightIcon:ico.preview, rightLabel:"Vorschau",
      foot:`<button class="btn wide" id="eDraft">${ico.checkc} Als Entwurf speichern</button><button class="btn accent wide" id="eMake">${T.make}</button>`
    });
    bindKundeSelect("e");
    const refreshSum=()=>{ const ku=$("#eKu").checked; const t={...d, positionen:readPos(), ku, mwst:ku?0:parseNum(val("eMwst")), rabatt:parseNum(val("eRabatt")), brutto:$("#eBrutto").checked}; $("#docSum").innerHTML=sumLinesHtml(calc(t)); };
    const bruttoTxt=()=>{ const ku=$("#eKu").checked, m=ku?"ku":$("#eBrutto").checked?"brutto":"netto", p=ku?0:parseNum(val("eMwst"));
      POS_TAX={m, p}; const el=$("#eBruttoTxt");
      el.className="tmnow tm-"+m;
      el.innerHTML = m==="ku" ? `<b>Ihre Preise = Endpreise.</b> Es wird keine Umsatzsteuer berechnet oder ausgewiesen.`
        : m==="brutto" ? `<b>Ihre Preise werden als BRUTTO gewertet</b> (inkl. ${numIn(p)} % MwSt.). Die MwSt. wird herausgerechnet.`
        : `<b>Ihre Preise werden als NETTO gewertet.</b> ${numIn(p)} % MwSt. kommen oben drauf.`;
      $("#posRows")?._upd?.(); };
    let mwstMerk = dKu(d) ? (d.mwst||19) : d.mwst;
    const kuSync=()=>{ const ku=$("#eKu").checked, m=$("#eMwst");
      if(ku){ if(!m.disabled){ const v=parseNum(m.value); mwstMerk = v>0 ? v : (mwstMerk||19); } m.value="0"; m.disabled=true; }
      else if(m.disabled){ m.disabled=false; m.value=numIn(mwstMerk>0?mwstMerk:19); }
      $("#eMwstRow").hidden=ku; $("#eKuHint").hidden=!ku; bruttoTxt(); refreshSum(); };
    bindPos(refreshSum); bruttoTxt();
    $("#eMwst").oninput=()=>{ bruttoTxt(); refreshSum(); }; $("#eRabatt").oninput=refreshSum;
    bindTaxMode("eTax", m=>{ $("#eKu").checked = m==="ku"; if(m!=="ku") $("#eBrutto").checked = m==="brutto"; kuSync(); });
    const keepK=()=>{ if(d._kundeNeu){ save("kunden",d._kundeNeu); d._kundeNeu=null; } };
    const ns=$("#eNoteStd"); if(ns) ns.onclick=()=>{ $("#eNotiz").value=defaultNote(d.typ); };
    { const t=$("#eNotiz"); if(t && !t.closest(".micfield")){ const w=document.createElement("div"); w.className="micfield"; t.before(w); w.appendChild(t); w.insertAdjacentHTML("beforeend", micBtn("eNotiz","notiz")); }
      bindMics($("#sBody"), () => ({ geraet:d.geraet||"", problem:"", positionen:readPos() })); }
    $$("[data-typ]").forEach(b=>b.onclick=()=>{ collectEditor(d); keepK(); const old=d.typ; d.typ=b.dataset.typ;
      if(old!==d.typ && (old==="rechnung")!==(d.typ==="rechnung")){ d.faellig=addDays(d.datum, d.typ==="rechnung"?+(S.firma.ziel??14):30); if(!d.notiz || d.notiz===defaultNote(old)) d.notiz=defaultNote(d.typ); }
      renderEditor(d,isEdit); });
    $("#eKunde").onchange=()=>{ collectEditor(d); keepK(); renderEditor(d,isEdit); };
    $("#eAuftrag").onchange=()=>{ collectEditor(d); keepK(); const a=S.auftraege.find(x=>x.id===d.auftragId); if(a){ d.kundeId=a.kundeId||d.kundeId; d.geraet=a.geraet; d.imei=a.imei||""; d.leistung=a.erledigt||d.leistung; if(!d.positionen.length) d.positionen=(a.positionen||[]).map(p=>({einheit:"Stk.",...p})); } renderEditor(d,isEdit); };
    const finish=async(make)=>{
      collectEditor(d);
      if(d._kErr){ toast(d._kErr); return; }
      if(make){ if(!d.kundeId){ toast("Bitte einen Kunden wählen"); $("#eKunde").focus(); return; } if(!d.positionen.length){ toast("Bitte mindestens eine Position eintragen"); return; } }
      let nr="";
      if(make){ const b=$("#eMake"); if(b) b.disabled=true;
        try{ nr=await reserveNr(nrKind(d)); }
        catch(e){ if(b) b.disabled=false; make=false; toast(navigator.onLine===false || /offline/.test(e?.message||"") ? "Keine Internetverbindung – die Nummer wird online vergeben. Als Entwurf gespeichert." : "Nummer konnte nicht vergeben werden – als Entwurf gespeichert. Bitte später erneut erstellen."); } }
      if(d._kundeNeu) save("kunden", d._kundeNeu);
      const kd=kunde(d.kundeId)||d._kundeNeu||{};
      const out={...d}; delete out._kundeNeu; delete out._kErr; delete out.bezahlt; delete out.kleinunternehmer;
      if(make){
        out.nr=nr; out.status="offen"; out.verlauf=[...(out.verlauf||[]), {t:nowStamp(), e:"Erstellt"}];
        // Anschrift + Kundennummer fest in den Beleg: ändert sich später nie mehr, auch wenn der Kunde umzieht
        out.empfaenger=empfaengerZeilen(kd); out.kundenNr=kundenNr(kd);
        if(echteRe(out)) for(const p of out.positionen) if(p.teilId){ const t=S.teile.find(x=>x.id===p.teilId); if(t && t.kategorie!=="Dienstleistung") save("teile",{...t,bestand:Math.max(0,(+t.bestand||0)-(+p.menge||0))}); }
        if(out.ausDoc && !isTest(out)){ const src=S.rechnungen.find(x=>x.id===out.ausDoc); if(src && dStatus(src)!=="akzeptiert") save("rechnungen",{...src,status:"akzeptiert",verlauf:[...(src.verlauf||[]),{t:nowStamp(),e:`In Rechnung ${out.nr} übernommen`}]}); }
      } else if(!out.verlauf.length) out.verlauf=[{t:nowStamp(), e:"Entwurf angelegt"}];
      save("rechnungen", out); UI.view="rechnungen"; UI.docSeg = out.typ==="rechnung"?"rechnungen":"angebote"; UI.docFilter=isTest(out)?"test":"alle";
      toast(make?`${isTest(out)?"Testrechnung":TYP[out.typ].l} ${out.nr} erstellt`:"Entwurf gespeichert");
      openDoc(out.id);
    };
    $("#eDraft").onclick=()=>finish(false); $("#eMake").onclick=()=>finish(true);
    if(ek){ const eo=$("#eEkOpen"); if(eo) eo.onclick=()=>{ collectEditor(d); keepK(); if(!d.nr){ const out={...d}; delete out._kundeNeu; delete out._kErr; save("rechnungen", out); } openAusgabe(ekAus.id); };
      // Preisfeld hervorheben, solange noch kein Verkaufspreis eingetragen ist
      const pp=$$("#posRows .pcard .pp").find(i=>!(parseNum(i.value)>0));
      if(pp){ const mark=()=>{ const on=!(parseNum(pp.value)>0); pp.style.boxShadow=on?"0 0 0 2px var(--accent)":""; pp.placeholder=on?"VK-Preis":"0,00"; };
        mark(); pp.addEventListener("input", mark);
        setTimeout(()=>{ if(!pp.isConnected) return; pp.closest(".pcard")?.scrollIntoView({block:"center", behavior:reducedMotion()?"auto":"smooth"});
          pp.animate?.([{boxShadow:"0 0 0 2px var(--accent)"},{boxShadow:"0 0 0 7px transparent"},{boxShadow:"0 0 0 2px var(--accent)"}],{duration:900,iterations:2}); }, 380); } }
    const dd=$("#delDoc"); if(dd) dd.onclick=()=>confirmBox("Diesen Entwurf löschen?", ()=>{ remove("rechnungen",d.id); closeSheet(); toast("Entwurf gelöscht"); });
  }
  function sumLinesHtml(c){
    return `${c.rab?`<div><span>Positionen</span><span>${eur(c.sum)}</span></div><div><span>Rabatt</span><span>− ${eur(c.rab)}</span></div>`:""}
      ${c.p?`<div><span>Zwischensumme (netto)</span><span>${eur(c.netto)}</span></div><div><span>MwSt. (${numIn(c.p)} %)</span><span>${eur(c.mwst)}</span></div>`:""}
      <div class="g"><span>${c.p?"Gesamtbetrag (brutto)":"Gesamtbetrag"}</span><span>${eur(c.brutto)}</span></div>`;
  }

  /* ---------- Dokument-Übersicht ---------- */
  function openDoc(id){
    const r=S.rechnungen.find(x=>x.id===id); if(!r) return; pushRecent("doc",id);
    const t=dTyp(r), T=TYP[t], st=dStatus(r), c=calc(r), k=kunde(r.kundeId), job=S.auftraege.find(a=>a.id===r.auftragId);
    const missing=!S.firma.name||!S.firma.iban;
    const impHint = r.importiert ? `<div class="hint"><span><b>Importierter Beleg.</b> Das Blatt hier ist eine Nachbildung aus den importierten Daten. Das Original-PDF bleibt Ihr Beleg – bitte im sevdesk-Archiv aufbewahren (10 Jahre).</span></div>` : "";
    const verlauf=[...(r.verlauf||[])].reverse();
    openSheet(`${T.l}<small>${esc(shownNr(r))}</small>`, `
      <div class="card" style="gap:10px">
        <div class="row"><span class="pill s-${st}">${DST[st]}</span><span class="tag mono" style="font-size:12.5px">${isTest(r)?TESTB:""}${docLocked(r)&&NEU()?`<span class="lockb">${LOCKICO}</span>`:""}${esc(shownNr(r))}</span></div>
        <div class="big">${eur(c.brutto)}</div>
        <div class="meta"><span>${ico.cal}Erstellt: ${deDate(r.datum)}</span>${r.faellig?`<span>${ico.clock}${T.dateL}: ${deDate(r.faellig)}</span>`:""}${st==="bezahlt"&&r.bezahltAm?`<span style="color:var(--green)">${ico.check}bezahlt ${deDate(r.bezahltAm)}</span>`:""}</div>
        ${NEU() ? `<div class="pillrow"><button class="btn soft" id="dView">${ico.preview} Blatt ansehen</button><button class="btn" id="dPdfTop">${ico.share} PDF teilen</button></div>`
          : `<button class="btn soft wide" id="dView">${ico.preview} Blatt ansehen</button>`}
        ${st==="entwurf"?`<div class="btnrow"><button class="btn" id="dEdit" style="flex:1">Bearbeiten</button></div>`:""}
        ${t!=="rechnung" && st!=="entwurf" && st!=="abgelehnt"?`<button class="btn accent wide" id="dToInv">${ico.doc} In Rechnung umwandeln</button>`:""}
      </div>
      ${r.ekRef?`<div class="hint"><span><b>Händlerbeleg (intern):</b> ${esc(ekRefTxt(r.ekRef))}${c.brutto>0?` · Differenz zum EK <b class="num">${eur(c.brutto-(+r.ekRef.brutto||0))}</b>`:""}${S.ausgaben.some(a=>a.id===r.ausgabeId)?` · <button type="button" class="linkbtn" id="dEkOpen">ansehen</button>`:""}</span></div>`:""}
      ${impHint}${missing?`<div class="hint"><span><b>Firmendaten fehlen.</b> Name und IBAN unter Einstellungen eintragen, dann stehen sie auf dem Blatt.</span></div>`:""}
      <div class="card"><h4>${ico.card}Kunde &amp; Auftrag</h4>
        <div class="row" style="padding:4px 0"><span style="display:flex;align-items:center;gap:10px;font-weight:700;font-size:16.5px"><span style="color:var(--link);display:inline-flex;width:20px">${ico.user}</span>${esc(k?.name||"Ohne Kunde")}</span>${k?`<button class="linkbtn" id="dKunde">Kunde öffnen ${ico.right}</button>`:""}</div>
        ${job?`<div class="row" style="padding:4px 0"><span style="color:var(--muted)">#${esc(job.nr)} · ${esc(job.geraet)}</span><button class="linkbtn" id="dJob">Auftrag ${ico.right}</button></div>`:(r.geraet?`<div class="meta">${ico.phone}${esc(r.geraet)}</div>`:"")}</div>
      <div class="card"><div class="row"><h4>${ico.list}Positionen</h4><span style="color:var(--muted)">${r.positionen.length} Pos.</span></div>
        <div class="plist"><div class="ph"><span>Pos. Beschreibung</span><span>Gesamt</span></div>
        ${r.positionen.map((p,i)=>`<div class="pi"><span class="n">${i+1}.</span><span>${esc(p.bez)}</span><strong class="num">${eur(p.menge*p.preis)}</strong><small>${numIn(p.menge)} ${esc(p.einheit||"Stk.")} × ${eur(p.preis)}</small></div>`).join("")}</div>
        <div class="sumlines">${sumLinesHtml(c)}</div></div>
      <div class="card"><h4>${ico.hist}Verlauf</h4><div class="tl">${verlauf.length?verlauf.map(v=>`<div><i></i><b>${esc(v.e)}</b><small>${deStamp(v.t)}</small></div>`).join(""):`<span style="color:var(--muted)">Noch keine Einträge</span>`}</div></div>
      ${st!=="entwurf"?`<div class="card"><h4>${ico.send}Versenden</h4>
        <span style="color:var(--muted)">PDF speichern oder teilen, dann per E-Mail, WhatsApp oder Post an den Kunden. Den Text dazu können Sie kopieren.</span>
        ${k?.mail?`<div class="meta"><span>An: <span style="user-select:all;color:var(--fg)">${esc(k.mail)}</span></span></div>`:""}
        <textarea class="mailtext" id="dMail" readonly>${esc(mailText(r))}</textarea>
        <div class="btnrow"><button class="btn" id="dCopy">${ico.copy} Text kopieren</button>${st==="offen"?`<button class="btn ghost" id="dSent">Als versendet markieren</button>`:""}</div></div>`:""}
      <div class="card"><h4>${ico.doc}${T.l} als PDF</h4>
        <span><b>${st==="entwurf"?"Entwurf":"Original"}</b> <span style="color:var(--muted)">· ${st==="entwurf"?"Nummer folgt beim Erstellen.":"Gespeicherte Fassung des Belegs."} · Design: ${LAYOUTS[layOf(r)].l}</span></span>
        <div class="btnrow"><button class="btn soft" id="dPdf">${ico.share} PDF speichern / teilen</button></div>
        <div id="dThumb" style="margin-top:6px">${paperBox(r)}</div>
        <span style="color:var(--muted)">Zum Vergrößern auf das Blatt tippen.</span></div>
      ${docLocked(r) ? `<div class="hint"><span><b>Erstellte Rechnungen lassen sich nicht löschen.</b> Zum Korrigieren den Status „Storniert“ setzen und eine neue Rechnung erstellen – die stornierte bleibt zur Nachweisführung erhalten (10 Jahre).</span></div>`
        : `${isTest(r)&&r.nr?`<div class="hint"><span><b>Testrechnung</b> – ungültig, zählt nirgends mit und darf gelöscht werden.</span></div>`:""}<button class="btn danger" id="dDel">${st==="entwurf"?"Entwurf löschen":isTest(r)?"Testrechnung löschen":"Löschen"}</button>`}<div id="delConfirm"></div>
    `, null, "", { cancelLabel:"Zurück", foot: st==="entwurf"
        ? `<button class="btn accent wide" id="dMake">${T.make}</button>`
        : `<button class="btn ghost wide" id="dStatus">${ico.sync} Status ändern</button>` });
    const note = st==="entwurf" ? `<b>Entwurf</b><span>Die Nummer wird beim Erstellen vergeben.</span>` : r.importiert ? `<b>Nachbildung</b><span>Importierter Beleg – das Original ist die PDF aus sevdesk.</span>` : "";
    $$("#dThumb img").forEach(i=>i.complete||i.addEventListener("load",()=>fitPapers($("#sheet")),{once:true}));
    $("#dView").onclick=()=>openViewer(r, note);
    $("#dThumb").onclick=()=>openViewer(r, note);
    const de=$("#dEdit"); if(de) de.onclick=()=>openDocEditor({id:r.id});
    const dm=$("#dMake"); if(dm) dm.onclick=()=>{ openDocEditor({id:r.id}); setTimeout(()=>$("#eMake")?.click(),0); };
    const ti=$("#dToInv"); if(ti) ti.onclick=()=>{ const d=newDocFrom({typ:"rechnung", from:r}); renderEditor(d,false); };
    const dk=$("#dKunde"); if(dk) dk.onclick=()=>openKunde(k.id);
    const dj=$("#dJob"); if(dj) dj.onclick=()=>openJobDetail(job.id);
    $("#dPdf").onclick=()=>savePdf(r);
    const pTop=$("#dPdfTop"); if(pTop) pTop.onclick=()=>savePdf(r);
    const cp=$("#dCopy"); if(cp) cp.onclick=()=>{ const ta=$("#dMail"); const done=()=>toast("Text kopiert"); try{ navigator.clipboard.writeText(ta.value).then(done,()=>{ ta.focus(); ta.select(); toast("Text markiert – jetzt kopieren"); }); }catch(e){ ta.focus(); ta.select(); toast("Text markiert – jetzt kopieren"); } };
    const sn=$("#dSent"); if(sn) sn.onclick=()=>setDocStatus(r,"versendet");
    const ds=$("#dStatus"); if(ds) ds.onclick=()=>{
      const opts = t==="rechnung" ? ["offen","versendet","bezahlt","storniert"] : ["offen","versendet","akzeptiert","abgelehnt"];
      const subs = {offen:"Erstellt, noch nicht verschickt", versendet:"An den Kunden geschickt", bezahlt:"Geld ist eingegangen – Datum wählst du gleich", storniert:"Rechnung ungültig, bleibt zur Nachweisführung erhalten", akzeptiert:"Kunde hat zugesagt", abgelehnt:"Kunde hat abgesagt"};
      const liste = opts.filter(s=>s!==(r.status||"offen")).map(s=>({label:DST[s], sub:subs[s], pill:s, value:s}));
      if(r.status==="bezahlt") liste.unshift({label:"Zahlungsdatum ändern", sub:r.bezahltAm?`Aktuell: ${deDate(r.bezahltAm)}`:"Noch kein Datum hinterlegt", value:"_datum"});
      openPicker("Status ändern", liste, o=> o.value==="bezahlt"||o.value==="_datum"
        ? pickPaidDate(r, d=>setDocStatus(r,"bezahlt",true,d))
        : setDocStatus(r,o.value));
    };
    const eko=$("#dEkOpen"); if(eko) eko.onclick=()=>openAusgabe(r.ausgabeId);
    const dl=$("#dDel"); if(dl) dl.onclick=()=>confirmBox(st==="entwurf"?"Diesen Entwurf löschen?":`${T.l} ${esc(r.nr)} wirklich löschen?`, ()=>{ remove("rechnungen",r.id); closeSheet(); toast("Gelöscht"); });
  }
  function setDocStatus(r, s, reopen=true, am){
    const nurDatum = s==="bezahlt" && r.status==="bezahlt";
    const e = nurDatum ? `Zahlungsdatum: ${deDate(am||today())}` : `Status: ${DST[s]}${s==="bezahlt"&&am&&am!==today()?` (am ${deDate(am)})`:""}`;
    const o={...r, status:s, verlauf:[...(r.verlauf||[]), {t:nowStamp(), e}]};
    if(s==="bezahlt") o.bezahltAm=am||today(); else if(r.status==="bezahlt") o.bezahltAm="";
    delete o.bezahlt; save("rechnungen",o); toast(nurDatum?`Bezahlt am ${deDate(o.bezahltAm)}`:`Status: ${DST[s]}`); if(reopen) openDoc(r.id);
  }
  // Zahlungsdatum wählen: schnelle Vorschläge + freies Datum (Standard heute, nicht in der Zukunft)
  function pickPaidDate(r, done){
    const h=today(), g=addDays(h,-1), wt = d => new Date(d+"T12:00").toLocaleDateString("de-DE",{weekday:"long"});
    const vor=[{label:"Heute", sub:`${wt(h)}, ${deDate(h)}`, d:h}, {label:"Gestern", sub:`${wt(g)}, ${deDate(g)}`, d:g}];
    if(r.datum && r.datum<g) vor.push({label:"Am Rechnungsdatum", sub:`${wt(r.datum)}, ${deDate(r.datum)}`, d:r.datum});
    openPicker("Wann wurde bezahlt?", vor, o=>done(o.d));
    const p=$("#picker"), start=(r.status==="bezahlt"&&r.bezahltAm)||h;
    $("#pkClose").insertAdjacentHTML("beforebegin", `<div class="opt pkdate" style="--i:${vor.length}"><label for="pkDate">Anderes Datum<input type="date" class="input" id="pkDate" value="${start}" max="${h}"></label><button class="btn accent" id="pkDateOk">Übernehmen</button></div>`);
    $("#pkDateOk").onclick=e=>{ e.stopPropagation(); const d=$("#pkDate").value;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return toast("Bitte ein Datum wählen");
      if(d>h) return toast("Das Datum liegt in der Zukunft");
      closePicker(true); done(d); };
  }
  function mailText(r){
    const k=kunde(r.kundeId)||{}, f=S.firma, t=dTyp(r), c=calc(r);
    const anrede = k.name ? `Hallo ${k.name},` : "Guten Tag,";
    const body = t==="rechnung"
      ? `anbei erhalten Sie unsere Rechnung ${r.nr} über ${eur(c.brutto)}${r.geraet?` für die Reparatur „${r.geraet}“`:""}.${f.iban?`\nBitte überweisen Sie den Betrag auf folgendes Konto:\nIBAN ${f.iban}${f.bank?` (${f.bank})`:""}`:""}\nVerwendungszweck: ${r.nr}`
      : `anbei erhalten Sie unser${t==="kva"?"en Kostenvoranschlag":" Angebot"} ${r.nr} über ${eur(c.brutto)}${r.geraet?` für „${r.geraet}“`:""}.\nEs gilt bis zum ${deDate(r.faellig)}. Geben Sie uns einfach kurz Bescheid, ob wir die Reparatur durchführen sollen.`;
    return `${anrede}\n\n${body}\n\nVielen Dank und freundliche Grüße\n${f.name||""}${f.tel?`\nTel. ${f.tel}`:""}`;
  }

  /* ---------- Belegtexte (shared by paper + PDF) ---------- */
  function docTexts(r){
    const f=S.firma, t=dTyp(r), c=calc(r), k=kunde(r.kundeId)||r._kundeNeu||{};
    const intro = t==="rechnung" ? "vielen Dank für Ihren Auftrag. Für die erbrachten Leistungen berechnen wir Ihnen:" : t==="kva" ? "gerne schätzen wir die Kosten der Reparatur wie folgt:" : "gerne unterbreiten wir Ihnen folgendes Angebot:";
    const pay = t==="rechnung"
      ? (dStatus(r)==="bezahlt" ? `Betrag dankend erhalten${r.bezahltAm?" am "+deDate(r.bezahltAm):""}.` : "")
      : t==="kva" ? `Dieser Kostenvoranschlag ist unverbindlich und gilt bis zum ${deDate(r.faellig)}. Sollten sich die Kosten wesentlich erhöhen, informieren wir Sie vorher.`
      : `Dieses Angebot gilt bis zum ${deDate(r.faellig)}. Wir freuen uns auf Ihren Auftrag.`;
    return { k, intro, pay, anrede: k.name?`Hallo ${k.name},`:"Sehr geehrte Damen und Herren,", klein: !c.p && dKu(r),
      stamp: !!f.stempel && t==="rechnung" && dStatus(r)==="bezahlt" };
  }

  /* ---------- A4 paper ---------- */
  const berichtOf = r => { if(r.berichtAus) return ""; const a=r.auftragId && S.auftraege.find(x=>x.id===r.auftragId); return a?.bericht && dTyp(r)==="rechnung" ? a.bericht : ""; };
  // Notiz auf dem Beleg. Die Zahlungsaufforderung der Website („Bitte bezahle …“) entfällt, sobald die Rechnung bezahlt ist.
  const belegNotiz = r => (r.notiz && dStatus(r)==="bezahlt" && /^Bitte bezahle /.test(r.notiz)) ? "" : (r.notiz||"");
  const noteBody = (X,r) => [berichtOf(r) ? `<b>Durchgeführte Arbeiten</b><br>${esc(berichtOf(r)).replace(/\n/g,"<br>")}` : "", X.pay, belegNotiz(r) ? esc(belegNotiz(r)).replace(/\n/g,"<br>") : ""].filter(Boolean).join("<br><br>");
  function kundenNr(k){ if(!k||!k.id) return k?.nr?String(k.nr):""; if(k.nr) return String(k.nr);
    const sorted=[...S.kunden].sort((a,b)=>(a.created||"").localeCompare(b.created||"")||a.id.localeCompare(b.id)); const i=sorted.findIndex(x=>x.id===k.id); return i<0?"":String(1001+i); }
  function nextKundenNr(){ return String(Math.max(1000, ...S.kunden.map(k=>parseInt(kundenNr(k))||0))+1); }
  const eurTxt = n => new Intl.NumberFormat("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2}).format(+n||0)+" EUR";
  const qtyTxt = n => new Intl.NumberFormat("de-DE",{minimumFractionDigits:2,maximumFractionDigits:3}).format(+n||0);
  const LABOR_RX=/arbeit|lohn|pauschal|diagnose|einbau|montage|service|reinigung|software|datenrettung|fehlersuche|reparatur$/i;
  const posGroup = p => p.teilId ? (S.teile.find(x=>x.id===p.teilId)?.kategorie==="Dienstleistung" ? "lohn" : "teil") : (["Std.","Min."].includes(p.einheit) || LABOR_RX.test((p.bez||"").trim())) ? "lohn" : "teil";
  function docParts(r){
    const f=S.firma, c=calc(r), t=dTyp(r), T=TYP[t], X=docTexts(r), k=X.k, job=S.auftraege.find(a=>a.id===r.auftragId);
    const firm=[f.strasse, [f.plz,f.ort].filter(Boolean).join(" ")].filter(Boolean);
    const meta=[[t==="rechnung"?"Rechnungsdatum":"Datum", deDate(r.datum)],[T.dateL, deDate(r.faellig)],["Leistungsdatum", deDate(r.leistung||r.datum)],[`${T.l}s-Nr.`, r.nr||"—"]];
    // Anschrift aus dem Beleg (beim Erstellen festgeschrieben); nur Entwürfe und alte Belege nehmen den Kundenstamm
    const addr=r.empfaenger?.length ? r.empfaenger : [k.firma&&k.firma!==k.name?k.firma:"",k.name,k.strasse,[k.plz,k.ort].filter(Boolean).join(" "),k.land].filter(Boolean);
    const due = t==="rechnung" ? (dStatus(r)==="bezahlt" ? `bezahlt${r.bezahltAm?" am "+deDate(r.bezahltAm):""}` : `fällig am ${deDate(r.faellig)}`) : `gültig bis ${deDate(r.faellig)}`;
    const devItems=[["Gerät",r.geraet||job?.geraet],["IMEI / Seriennr.",r.imei||job?.imei],["Auftrag",job?"#"+job.nr:""],["Zubehör",job?.zubehoer],["Angenommen",job?.created?deDate(job.created):""],["Repariert am",job?.erledigt?deDate(job.erledigt):""]].filter(x=>x[1]);
    return {f,c,t,T,X,k,job,firm,meta,addr,due,devItems, problem:job?.problem||"", sender:[f.name,...firm].filter(Boolean).join(" · ")};
  }
  function paperHtml(r){
    const D=docParts(r), {f,c,t,T,X}=D, lay=pdfLayout(), e=esc, br=a=>a.map(esc).join("<br>");
    const logo = docLogo() ? `<img class="logo" src="${docLogo()}" alt="">` : `<div class="logo logotxt">${e(f.name||"Ihr Firmenname")}</div>`;
    const contact=`<b>${e(f.name)}</b><br>${br(D.firm)}${f.tel?`<br>Tel. ${e(f.tel)}`:""}${f.mail?`<br>${e(f.mail)}`:""}`;
    const meta=`<div class="meta2">${D.meta.map(([a,b])=>`<b>${e(a)}:</b><span>${e(b)}</span>`).join("")}</div>`;
    const nrHtml = r.nr?e(r.nr):`<span class="draft">${e(shownNr(r))}</span>`;
    const title=`<div class="title">${T.up} ${nrHtml}</div>`;
    const sub=r.geraet?`<div class="sub">Gerät: ${e(r.geraet)}${r.imei?` · IMEI/SN ${e(r.imei)}`:""}</div>`:"";
    const intro=`<div class="intro">${e(X.anrede)}<br>${X.intro}</div>`;
    const row=(p,i)=>`<tr><td>${i}</td><td>${e(p.bez)}${p.text?`<br><small>${e(p.text).replace(/\n/g,"<br>")}</small>`:""}</td><td class="r">${numIn(p.menge)}</td><td class="c">${e(p.einheit||"Stk.")}</td><td class="r">${eur(p.preis)}</td><td class="r"><b>${eur(p.menge*p.preis)}</b></td></tr>`;
    const thead=`<thead><tr><th style="width:44px">Pos.</th><th>Beschreibung</th><th class="r">Menge</th><th class="c">Einheit</th><th class="r">Einzelpreis</th><th class="r">Gesamt</th></tr></thead>`;
    const empty=`<tr><td colspan="6" style="color:var(--ink-2)">Noch keine Positionen</td></tr>`;
    let rows;
    if(lay==="werkstatt"){
      let n=0; const g={lohn:[],teil:[]}; r.positionen.forEach(p=>g[posGroup(p)].push(p));
      const sec=(key,label)=> g[key].length?`<tr class="grp"><td colspan="6">${label}</td></tr>${g[key].map(p=>row(p,++n)).join("")}<tr class="sub"><td colspan="5">Summe ${label}</td><td class="r">${eur(sumPos(g[key]))}</td></tr>`:"";
      rows=sec("lohn","Arbeitsleistung")+sec("teil","Ersatzteile &amp; Material") || empty;
    } else rows=r.positionen.length?r.positionen.map((p,i)=>row(p,i+1)).join(""):empty;
    const table=`<div class="tbl"><table>${thead}<tbody>${rows}</tbody></table></div>`;
    const sum=`<div class="sum">${c.rab?`<div><span>Summe Positionen</span><span>${eur(c.sum)}</span></div><div><span>Rabatt (${numIn(r.rabatt)} %)</span><span>− ${eur(c.rab)}</span></div>`:""}${c.p?`<div><span>Zwischensumme (netto)</span><span>${eur(c.netto)}</span></div><div><span>MwSt. (${numIn(c.p)} %)</span><span>${eur(c.mwst)}</span></div>`:""}<div class="g"><span>${c.p?"Gesamtbetrag (brutto)":"Gesamtbetrag"}</span><span>${eur(c.brutto)}</span></div></div>`;
    const note=`<div class="note">${garantieHinweis(r.positionen)?e(garantieHinweis(r.positionen))+"<br>":""}${X.klein?"Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.<br>":""}${noteBody(X,r)}</div>`;
    const greet=`<div class="greet">Mit freundlichen Grüßen<b>${e(f.name||"")}</b></div>`;
    const haft=sigPaper(r)+(f.haftung?`<div class="haft">${e(f.haftung).replace(/\n/g,"<br>")}</div>`:"");
    const foot=`<div class="foot"><div>${e(f.name)}<br>${br(D.firm)}</div><div>${f.bank?e(f.bank)+"<br>":""}${f.iban?"IBAN "+e(f.iban)+"<br>":""}${f.bic?"BIC "+e(f.bic):""}</div><div>${f.tel?"Tel. "+e(f.tel)+"<br>":""}${f.stnr?"Steuernr. "+e(f.stnr)+"<br>":""}${f.ustid?"USt-IdNr. "+e(f.ustid):""}</div></div>`;
    const stamp=X.stamp?`<div class="stamp">BEZAHLT${r.bezahltAm?`<small>am ${deDate(r.bezahltAm)}</small>`:""}</div>`:"";
    const addrBlock=`<div><span class="sender">${e(D.sender)}</span><div class="addr">${br(D.addr)}</div></div>`;
    const body=(withSub=true)=>`${withSub?sub:""}${intro}${table}${sum}${note}${greet}<div class="spacer"></div>${haft}`;
    const devbox = (D.devItems.length||D.problem) ? `<div class="devbox"><div class="dv-grid">${D.devItems.map(([a,b])=>`<div><label>${a}</label><b>${e(b)}</b></div>`).join("")}</div>${D.problem?`<div class="dv-prob"><label>Fehlerbeschreibung</label>${e(D.problem)}</div>`:""}</div>` : "";

    if(lay==="minimal") return `<div class="paper lay-minimal">${stamp}
      <div class="mn-top">${logo}<span class="mn-from">${e(D.sender)}</span></div>
      <div class="mn-hero"><div><div class="mn-kicker">${T.l} · ${nrHtml}</div><div class="mn-amount">${eur(c.brutto)}</div><div class="mn-due">${e(D.due)}</div></div>${meta}</div>
      <div class="mn-cols"><div><label>An</label>${br(D.addr)||"—"}</div><div><label>Von</label>${contact}</div></div>
      ${body()}${foot}</div>`;
    if(lay==="block") return `<div class="paper lay-block">${stamp}
      <div class="hb"><div class="hb-logo">${logo}</div><div class="hb-title"><span>${T.up}</span><b>${nrHtml}</b><small>${e(D.meta[0][0])}: ${e(D.meta[0][1])} · ${e(D.meta[1][0])}: ${e(D.meta[1][1])}</small></div></div>
      <div class="ph2">${addrBlock}<div class="fcontact">${contact}<br><br>Leistungsdatum: ${e(D.meta[2][1])}</div></div>${body()}${foot}</div>`;
    if(lay==="side") return `<div class="paper lay-side">${stamp}
      <aside class="sb"><div class="sb-logo">${logo}</div><div class="sb-sec">${contact}</div>
        ${(f.bank||f.iban)?`<div class="sb-sec"><label>Bankverbindung</label>${f.bank?e(f.bank)+"<br>":""}${f.iban?"IBAN "+e(f.iban)+"<br>":""}${f.bic?"BIC "+e(f.bic):""}</div>`:""}
        ${(f.stnr||f.ustid)?`<div class="sb-sec"><label>Steuer</label>${f.stnr?"Steuernr. "+e(f.stnr)+"<br>":""}${f.ustid?"USt-IdNr. "+e(f.ustid):""}</div>`:""}
        <div class="sb-sec"><label>${T.l}</label>${D.meta.map(([a,b])=>`<span>${e(a)}</span><b>${e(b)}</b>`).join("")}</div></aside>
      <section class="sm"><div class="addr"><label>${t==="rechnung"?"Rechnung an":"Für"}</label>${br(D.addr)||"—"}</div>${title}${body()}</section></div>`;
    return `<div class="paper lay-${lay}">${lay==="modern"||lay==="werkstatt"?`<div class="stripe"></div>`:""}
      ${lay==="din"?`<i class="fm" style="top:397px"></i><i class="fm" style="top:561px;width:28px"></i><i class="fm" style="top:794px"></i>`:""}${stamp}
      <div class="ph1"><div>${logo}</div><div class="fcontact">${contact}</div></div>
      <div class="ph2">${addrBlock}${meta}</div>${title}${lay==="werkstatt"?devbox:""}${body(lay!=="werkstatt")}${foot}</div>`;
  }
  function sampleDoc(){
    const real=[...S.rechnungen].filter(r=>echteRe(r)&&r.nr).sort((a,b)=>(b.datum||"").localeCompare(a.datum||""))[0];
    if(real) return {...real, websiteAuftrag:"", quelle:"", status:S.firma.stempel?"bezahlt":real.status, bezahltAm:real.bezahltAm||today()};   // Beispiel immer im eingestellten Layout
    return { typ:"rechnung", nr:fmtNr("rechnung",1), status:S.firma.stempel?"bezahlt":"offen", bezahltAm:today(), _kundeNeu:{name:"Max Mustermann (Beispiel)", strasse:"Hauptstraße 5", plz:"12345", ort:"Musterstadt"},
      geraet:"iPhone X – Ladebuchse", imei:"35 291611 482736 4", datum:today(), leistung:today(), faellig:addDays(today(),+(S.firma.ziel??14)), mwst:S.firma.kleinunternehmer?0:19, brutto:!S.firma.netto, rabatt:0, notiz:defaultNote("rechnung"),
      positionen:[{bez:"Ladebuchse iPhone X",menge:1,einheit:"Stk.",preis:29},{bez:"Arbeitszeit / Reparatur",menge:1,einheit:"psch.",preis:S.firma.pauschale??39}] };
  }

  /* ---------- PDF (seven layouts, vector text) ---------- */
  async function savePdf(r){
    if(!window.jspdf){ toast("PDF-Erstellung nicht verfügbar"); return; }
    const dl = await getDownloader();
    if(!dl){ toast("Speichern ist in dieser Ansicht nicht möglich"); return; }
    const doc=buildPdfDoc(r), T=TYP[dTyp(r)];
    try{ await dl.save({filename:`${r.nr||"Entwurf-"+T.l}.pdf`, data:doc.output("blob")}); toast("PDF bereit");
      if(r.nr && r.id){ const cur=S.rechnungen.find(x=>x.id===r.id); if(cur) save("rechnungen",{...cur, verlauf:[...(cur.verlauf||[]),{t:nowStamp(),e:"PDF gespeichert"}]}); } }
    catch(e){ if(e && !["cancelled","declined","aborted"].includes(e.code)) toast("PDF konnte nicht gespeichert werden"); }
  }
  // Schrift Open Sans fürs PDF (wie die Vorlage) – wird im Hintergrund nachgeladen, bis dahin Helvetica
  let PDF_SCHRIFT=null; const SCHRIFT_P=import("../assets/openSans.js").then(m=>{ PDF_SCHRIFT=m.default; }).catch(()=>{});
  // Beleg-Datensatz fürs gemeinsame Layout „Neutral“ (rechnungPdf.js – dieselbe Datei nutzt die Website).
  // Empfänger und Kundennummer kommen aus dem Beleg selbst (beim Erstellen festgeschrieben).
  // Nur alte Belege ohne gespeicherte Anschrift (vor dem 12.11.2026) fallen auf den Kundenstamm zurück.
  function belegFuerPdf(r){
    const k=kunde(r.kundeId)||r._kundeNeu||{};
    return {...r, typ:dTyp(r), status:dStatus(r)==="ueberfaellig"?"offen":dStatus(r), ku:dKu(r), mwst:dMwst(r), brutto:dBrutto(r),
      empfaenger: r.empfaenger?.length ? r.empfaenger : empfaengerZeilen(k), kundenNr: r.kundenNr || kundenNr(k)};
  }
  function neutralDaten(r){ return belegDaten(belegFuerPdf(r), {firma:S.firma, logo:docLogo(), schrift:PDF_SCHRIFT, qr:isTest(r)?null:qrMatrix, nrAnzeige:shownNr(r)}); }
  // Testrechnung: auf jeder Seite schräg „TESTRECHNUNG – ungültig“
  function buildPdfDoc(r){ const doc=buildPdfDocRoh(r); if(isTest(r)) testStempel(doc); return doc; }
  function testStempel(doc){
    const n=doc.getNumberOfPages();
    for(let i=1;i<=n;i++){ doc.setPage(i);
      try{ doc.saveGraphicsState(); doc.setGState(new doc.GState({opacity:.16})); }catch(e){}
      doc.setTextColor(200,30,30); doc.setFont("helvetica","bold"); doc.setFontSize(54); doc.text("TESTRECHNUNG",105,165,{align:"center",angle:35});
      doc.setFontSize(26); doc.text("ungültig – nicht bezahlen",118,190,{align:"center",angle:35});
      try{ doc.restoreGraphicsState(); }catch(e){} }
    doc.setPage(n); return doc; }
  function buildPdfDocRoh(r){
    const {jsPDF}=window.jspdf; const doc=new jsPDF({unit:"mm",format:"a4"});
    const lay=layOf(r);
    if(lay==="neutral") return zeichneRechnung(doc, neutralDaten(r));   // ausschließlich das gemeinsame Modul – keine Zusätze
    const D=docParts(r), {f,c,t,T,X,job}=D;
    const NAVY=[12,35,64], GREY=[93,102,115], INK=[21,27,36], LINE=[222,226,231], TINT=[238,243,248], WHITE=[255,255,255];
    const ACC=hexRgb((ACCENTS[f.akzent]||ACCENTS.repair).c), ACCT=ACC.map(v=>Math.round(255-(255-v)*.12));
    const txt=(s,x,yy,o)=>doc.text(Array.isArray(s)?s:String(s??""),x,yy,o);
    const col=a=>doc.setTextColor(...a);
    const fnt=(st,sz)=>{ doc.setFont("helvetica",st); if(sz) doc.setFontSize(sz); };
    const lh=sz=>sz*.4234;
    const nrTxt=shownNr(r);
    const contactLines=[f.name,...D.firm, f.tel&&"Tel. "+f.tel, f.mail].filter(Boolean);
    const bankLines=[f.bank, f.iban&&"IBAN "+f.iban, f.bic&&"BIC "+f.bic].filter(Boolean);
    const taxLines=[f.stnr&&"Steuernr. "+f.stnr, f.ustid&&"USt-IdNr. "+f.ustid].filter(Boolean);

    // layout configuration
    const CFG = {
      modern:   {L:20,R:190,FS:9.5,foot:276,head:"box", headCol:NAVY,totalCol:ACC, totalLine:NAVY,rowGap:2.4,stampY:126},
      neutral:  {L:20,R:190,FS:8.3,foot:274,head:"line",headCol:INK, totalCol:INK, totalLine:INK, rowGap:2.4,stampY:132},
      werkstatt:{L:20,R:190,FS:9.5,foot:276,head:"fill",headCol:NAVY,totalCol:ACC, totalLine:NAVY,rowGap:2.4,stampY:150},
      din:      {L:25,R:190,FS:10, foot:276,head:"line",headCol:INK, totalCol:INK, totalLine:INK, rowGap:2.4,stampY:134},
      kompakt:  {L:15,R:195,FS:8.5,foot:281,head:"line",headCol:NAVY,totalCol:ACC, totalLine:NAVY,rowGap:1.5,stampY:98},
      minimal:  {L:22,R:188,FS:9.5,foot:278,head:"caps",headCol:GREY,totalCol:INK, totalLine:LINE,rowGap:3.2,stampY:122,rowLine:[236,238,241]},
      block:    {L:20,R:190,FS:9.5,foot:276,head:"fill",headCol:INK, totalCol:WHITE,totalLine:ACC, rowGap:2.4,stampY:122,total:"fill",headFill:ACCT},
      side:     {L:76,R:192,FS:9,  foot:286,head:"line",headCol:NAVY,totalCol:ACC, totalLine:NAVY,rowGap:2.2,stampY:120,contTop:22}
    }[lay];
    const {L,R,FS}=CFG; const SW=64;
    fnt("normal",7); const haftLines = f.haftung ? doc.splitTextToSize(f.haftung, R-L) : [];
    const bottom = CFG.foot-(lay==="side"?4:8)-haftLines.length*3.2-(haftLines.length?3:0);
    const RH=()=>lh(FS)*1.2;
    let y=0;

    const logoAt=(x,yy,mw,mh,plate)=>{ try{ const src=docLogo(), p=doc.getImageProperties(src), ra=p.width/p.height; let w=mw,h=w/ra; if(h>mh){h=mh;w=h*ra;}
        if(plate){ doc.setFillColor(...WHITE); doc.roundedRect(x-2.5,yy-2.5,w+5,h+5,2,2,"F"); }
        doc.addImage(src, src.startsWith("data:image/png")?"PNG":"JPEG", x,yy,w,h); return {w,h}; }
      catch(e){ fnt("bold",16); col(NAVY); txt(f.name||"",x,yy+7); return {w:60,h:9}; } };
    const lines=(arr,x,yy,sz,color,o={})=>{ arr.forEach((s,i)=>{ fnt(o.boldFirst&&i===0?"bold":"normal",sz); col(o.boldFirst&&i===0&&o.firstCol?o.firstCol:color); txt(s,x,yy+i*lh(sz)*1.18,o.align?{align:o.align}:undefined); }); return yy+arr.length*lh(sz)*1.18; };
    const metaAt=(x,xr,yy,sz,lc,vc)=>{ D.meta.forEach(([a,b],i)=>{ fnt("bold",sz); col(lc); txt(a+":",x,yy+i*lh(sz)*1.3); fnt("normal",sz); col(vc); txt(b,xr,yy+i*lh(sz)*1.3,{align:"right"}); }); };
    const senderLine=(x,yy)=>{ fnt("normal",6.5); col(GREY); txt(D.sender,x,yy); doc.setDrawColor(...GREY); doc.setLineWidth(.15); doc.line(x,yy+.8,x+Math.min(85,doc.getTextWidth(D.sender)),yy+.8); };
    const pageDeco=(first)=>{
      if(lay==="modern"||lay==="werkstatt"){ doc.setFillColor(...ACC); doc.rect(0,0,210,3.2,"F"); }
      if(lay==="block"){ doc.setFillColor(...ACC); doc.rect(0,0,210,first?44:3,"F"); }
      if(lay==="din"&&first){ doc.setDrawColor(150); doc.setLineWidth(.2); doc.line(4,105,9,105); doc.line(4,148.5,11,148.5); doc.line(4,210,9,210); }
      if(lay==="side"){ doc.setFillColor(...TINT); doc.rect(0,0,SW,297,"F"); }
    };
    const cols=()=>{ const narrow=(R-L)<130; return {pos:L+1.5, desc:L+11, menge:R-(narrow?56:64), einh:R-(narrow?46:52), ep:R-(narrow?22:25), ges:R-1.5}; };
    function tableHead(){
      const cx=cols(), hd=CFG.head; fnt("bold",FS-1);
      if(hd==="box"){ doc.setFillColor(...TINT); doc.setDrawColor(...NAVY); doc.setLineWidth(.4); doc.roundedRect(L,y-5,R-L,8,1.5,1.5,"FD"); doc.setDrawColor(...ACC); doc.setLineWidth(.6); doc.line(L+.5,y+3,R-.5,y+3); col(NAVY); }
      else if(hd==="fill"){ doc.setFillColor(...(CFG.headFill||TINT)); doc.rect(L,y-5,R-L,8,"F"); doc.setDrawColor(...ACC); doc.setLineWidth(.6); doc.line(L,y+3,R,y+3); col(CFG.headCol); }
      else if(hd==="caps"){ fnt("bold",6.8); col(GREY); }
      else col(CFG.headCol);
      const lab = hd==="caps" ? ["POS.","BESCHREIBUNG","MENGE","EINHEIT","EINZELPREIS","GESAMT"] : ["Pos.","Beschreibung","Menge","Einheit","Einzelpreis","Gesamt"];
      const o = hd==="caps" ? {charSpace:.4} : {};
      txt(lab[0],cx.pos,y,o); txt(lab[1],cx.desc,y,o); txt(lab[2],cx.menge,y,{...o,align:"right"}); txt(lab[3],cx.einh,y,{...o,align:"center"}); txt(lab[4],cx.ep,y,{...o,align:"right"}); txt(lab[5],cx.ges,y,{...o,align:"right"});
      if(hd==="line"||hd==="caps"){ doc.setDrawColor(...(hd==="caps"?LINE:CFG.headCol)); doc.setLineWidth(hd==="caps"?.25:.45); doc.line(L,y+2,R,y+2); }
      fnt("normal",FS); col(INK); y += (hd==="box"||hd==="fill") ? 9 : 7.5;
    }
    const ensure=(need,inTable)=>{ if(y+need>bottom){ doc.addPage(); pageDeco(false); y=CFG.contTop||25; if(inTable) tableHead(); } };
    function posRows(list,n){
      const cx=cols(), dw=(cx.menge-9)-cx.desc;
      list.forEach(p=>{ fnt("normal",FS); const ls=[p.bez||"", ...String(p.text||"").split("\n").filter(Boolean)].flatMap(z=>doc.splitTextToSize(z,dw)); ensure(ls.length*RH()+2,true);
        col(INK); txt(String(++n),cx.pos,y); txt(ls,cx.desc,y); txt(numIn(p.menge),cx.menge,y,{align:"right"}); txt(p.einheit||"Stk.",cx.einh,y,{align:"center"}); txt(eur(p.preis),cx.ep,y,{align:"right"});
        fnt("bold",FS); txt(eur(p.menge*p.preis),cx.ges,y,{align:"right"}); fnt("normal",FS);
        y+=ls.length*RH()+CFG.rowGap; doc.setDrawColor(...(CFG.rowLine||[228,231,235])); doc.setLineWidth(.2); doc.line(L,y-RH()+.4,R,y-RH()+.4); });
      return n;
    }
    function positions(){
      tableHead();
      if(lay!=="werkstatt"){ posRows(r.positionen,0); return; }
      const g={lohn:[],teil:[]}; r.positionen.forEach(p=>g[posGroup(p)].push(p)); let n=0; const cx=cols();
      [["lohn","ARBEITSLEISTUNG","Arbeitsleistung"],["teil","ERSATZTEILE & MATERIAL","Ersatzteile & Material"]].forEach(([key,cap,label])=>{
        if(!g[key].length) return; ensure(16,true);
        doc.setFillColor(...TINT); doc.rect(L,y-4,R-L,6,"F"); fnt("bold",7.5); col(NAVY); txt(cap,L+1.5,y,{charSpace:.3}); y+=6.5;
        n=posRows(g[key],n);
        fnt("normal",FS-1); col(GREY); txt(`Summe ${label}`,cx.ep,y-1.2,{align:"right"}); fnt("bold",FS-1); col(INK); txt(eur(sumPos(g[key])),cx.ges,y-1.2,{align:"right"}); y+=5.5; });
    }
    function totals(){
      const cx=cols(), sx=R-((R-L)<130?66:78); ensure(32,false);
      const line=(a,b)=>{ fnt("normal",FS); col(INK); txt(a,sx,y); txt(b,cx.ges,y,{align:"right"}); y+=RH()+.6; };
      if(c.rab){ line("Summe Positionen",eur(c.sum)); line(`Rabatt (${numIn(r.rabatt)} %)`,"− "+eur(c.rab)); }
      if(c.p){ line("Zwischensumme (netto)",eur(c.netto)); line(`MwSt. (${numIn(c.p)} %)`,eur(c.mwst)); }
      y+=1; const lbl=c.p?"Gesamtbetrag (brutto)":"Gesamtbetrag";
      if(CFG.total==="fill"){ doc.setFillColor(...ACC); doc.roundedRect(sx-3,y-1,cx.ges-sx+4.5,10,1.5,1.5,"F"); fnt("bold",FS+2.5); col(WHITE); txt(lbl,sx,y+5.8); txt(eur(c.brutto),cx.ges,y+5.8,{align:"right"}); y+=17; }
      else { doc.setDrawColor(...CFG.totalLine); doc.setLineWidth(CFG.totalLine===LINE?.25:.5); doc.line(sx,y,cx.ges,y); y+=6; fnt("bold",FS+2.5); col(INK); txt(lbl,sx,y); col(CFG.totalCol); txt(eur(c.brutto),cx.ges,y,{align:"right"}); y+=lay==="kompakt"?9:12; }
      col(INK); fnt("normal",FS);
    }
    function intro(){ fnt("normal",FS); col(INK); ensure(14,false); txt(X.anrede,L,y); y+=RH(); const ls=doc.splitTextToSize(X.intro,R-L); txt(ls,L,y); y+=ls.length*RH()+RH()*.9; }
    function deviceLine(){ if(!r.geraet) return; fnt("normal",FS); col(GREY); const ls=doc.splitTextToSize(`Gerät: ${r.geraet}${r.imei?"  ·  IMEI/SN "+r.imei:""}`,R-L); txt(ls,L,y); col(INK); y+=ls.length*RH()+1; }
    function deviceBox(){
      if(!D.devItems.length && !D.problem) return;
      const colW=(R-L-8)/3, rows=Math.ceil(D.devItems.length/3);
      fnt("normal",FS-.5); const pl = D.problem ? doc.splitTextToSize(D.problem,R-L-8) : [];
      const h = 4 + rows*9.5 + (pl.length ? 6+pl.length*lh(FS-.5)*1.18 : 0) + 1;
      doc.setFillColor(250,251,252); doc.setDrawColor(...LINE); doc.setLineWidth(.25); doc.roundedRect(L,y,R-L,h,1.5,1.5,"FD"); doc.setFillColor(...ACC); doc.rect(L,y,1.3,h,"F");
      let yy=y+5;
      D.devItems.forEach(([a,b],i)=>{ const x=L+4+(i%3)*colW, ry=yy+Math.floor(i/3)*9.5; fnt("bold",6.3); col(GREY); txt(a.toUpperCase(),x,ry,{charSpace:.3}); fnt("bold",FS-.5); col(INK); txt(doc.splitTextToSize(String(b),colW-3)[0],x,ry+4.2); });
      yy+=rows*9.5;
      if(pl.length){ doc.setDrawColor(...LINE); doc.line(L+4,yy-3,R-4,yy-3); fnt("bold",6.3); col(GREY); txt("FEHLERBESCHREIBUNG",L+4,yy+1,{charSpace:.3}); fnt("normal",FS-.5); col(INK); txt(pl,L+4,yy+5.2); }
      y+=h+5; col(INK);
    }
    function notesGreet(){
      const arr=[...(garantieHinweis(r.positionen)?[garantieHinweis(r.positionen)]:[]), ...(X.klein?["Gemäß § 19 UStG wird keine Umsatzsteuer berechnet."]:[]), ...(X.pay?[X.pay]:[]), ...(belegNotiz(r)?[...(X.pay?[""]:[]), belegNotiz(r)]:[])];
      fnt("normal",FS); col(INK);
      arr.forEach(n=>{ const ls=n?doc.splitTextToSize(n,R-L):[""]; ensure(ls.length*RH(),false); txt(ls,L,y); y+=ls.length*RH(); });
      y += lay==="kompakt"?5:8; ensure(12,false); txt("Mit freundlichen Grüßen",L,y); fnt("bold",FS); txt(f.name||"",L,y+RH()+1.5); fnt("normal",FS);
    }

    // ---- page 1 head, per layout
    pageDeco(true);
    if(["modern","werkstatt","din","kompakt"].includes(lay)){
      const P={modern:{top:12,lw:72,lh:24,sendY:52,addrY:57,metaX:128,metaY:54,titleY:94,tfs:13}, werkstatt:{top:12,lw:72,lh:24,sendY:52,addrY:57,metaX:128,metaY:54,titleY:94,tfs:13},
               din:{top:9,lw:75,lh:28,sendY:58,addrY:63,metaX:125,metaY:55,titleY:102,tfs:12}, kompakt:{top:9,lw:56,lh:17,sendY:34,addrY:39,metaX:140,metaY:36,titleY:66,tfs:11}}[lay];
      logoAt(L,P.top,P.lw,P.lh,false);
      lines(contactLines,R,P.top+3,FS-1,GREY,{align:"right",boldFirst:true,firstCol:INK});
      senderLine(L,P.sendY); lines(D.addr,L,P.addrY,FS+1,INK);
      metaAt(P.metaX,R,P.metaY,FS-.5,lay==="din"?INK:NAVY,INK);
      y=P.titleY; fnt("bold",P.tfs); col(lay==="din"?INK:NAVY); txt(`${T.up} ${nrTxt}`,L,y); y+=RH()+2;
      if(lay==="werkstatt"){ y+=1; deviceBox(); } else deviceLine();
      y+=RH()*.8;
    } else if(lay==="minimal"){
      logoAt(L,16,44,13,false);
      fnt("normal",7.5); col(GREY); txt(doc.splitTextToSize(D.sender,90),R,20,{align:"right"});
      fnt("bold",8); col(GREY); txt(`${T.up}  ·  ${nrTxt}`,L,46,{charSpace:.4});
      fnt("bold",28); col(INK); txt(eur(c.brutto),L,59);
      fnt("normal",10); col(t==="rechnung"&&dStatus(r)==="bezahlt"?[29,125,69]:GREY); txt(D.due,L,66);
      metaAt(128,R,46,8.5,GREY,INK);
      doc.setDrawColor(...LINE); doc.setLineWidth(.25); doc.line(L,73,R,73);
      fnt("bold",6.8); col(GREY); txt("AN",L,82,{charSpace:.8}); txt("VON",112,82,{charSpace:.8});
      const ya=lines(D.addr.length?D.addr:["—"],L,88,FS+.5,INK), yb=lines(contactLines,112,88,FS-.5,INK,{boldFirst:true});
      y=Math.max(ya,yb)+8; deviceLine(); y+=2;
    } else if(lay==="block"){
      logoAt(L+2.5,13,62,18,true);
      fnt("bold",20); col(WHITE); txt(T.up,R,21,{align:"right",charSpace:.5});
      fnt("normal",11); txt(nrTxt,R,28.5,{align:"right"});
      fnt("normal",8.5); txt(`${D.meta[0][0]}: ${D.meta[0][1]}   ·   ${D.meta[1][0]}: ${D.meta[1][1]}`,R,36,{align:"right"});
      senderLine(L,56); lines(D.addr,L,61,FS+1,INK);
      const yc=lines(contactLines,R,58,FS-1,GREY,{align:"right",boldFirst:true,firstCol:INK});
      fnt("normal",FS-1); col(GREY); txt(`Leistungsdatum: ${D.meta[2][1]}`,R,yc+3,{align:"right"});
      y=Math.max(92,yc+12); deviceLine(); y+=2;
    } else if(lay==="side"){
      const x=10, w=SW-20; let yy=16;
      const lg=logoAt(x+2.5,yy,w-5,18,true); yy+=lg.h+12;
      fnt("bold",9.5); col(INK); const nm=doc.splitTextToSize(f.name||"",w); txt(nm,x,yy); yy+=nm.length*4.2+1;
      fnt("normal",8); [...D.firm, f.tel&&"Tel. "+f.tel, f.mail].filter(Boolean).forEach(s=>{ const ls=doc.splitTextToSize(s,w); txt(ls,x,yy); yy+=ls.length*3.6; });
      const sec=(title,arr)=>{ if(!arr.length) return; yy+=6; fnt("bold",6.8); col(ACC); txt(title,x,yy,{charSpace:.6}); yy+=4.2; fnt("normal",8); col(INK); arr.forEach(s=>{ const ls=doc.splitTextToSize(s,w); txt(ls,x,yy); yy+=ls.length*3.6; }); };
      sec("BANKVERBINDUNG",bankLines); sec("STEUER",taxLines);
      yy+=6; fnt("bold",6.8); col(ACC); txt(T.l.toUpperCase(),x,yy,{charSpace:.6}); yy+=4.5;
      D.meta.forEach(([a,b])=>{ fnt("normal",7.2); col(GREY); txt(a,x,yy); yy+=3.6; fnt("bold",8.5); col(INK); txt(b,x,yy); yy+=5; });
      fnt("bold",6.8); col(GREY); txt(t==="rechnung"?"RECHNUNG AN":"FÜR",L,24,{charSpace:.6});
      lines(D.addr.length?D.addr:["—"],L,30,FS+1.5,INK);
      y=70; fnt("bold",16); col(NAVY); txt(T.up,L,y); fnt("normal",11); col(ACC); txt(nrTxt,L,y+6.5); y+=15;
      deviceLine();
    }
    intro(); positions(); y+=2; totals(); notesGreet();

    // ---- every page: stamp, liability note, footer
    const pages=doc.getNumberOfPages();
    for(let pg=1; pg<=pages; pg++){ doc.setPage(pg); const fy=CFG.foot;
      if(X.stamp && pg===1){ try{ doc.saveGraphicsState(); doc.setGState(new doc.GState({opacity:.28})); doc.setTextColor(29,125,69); fnt("bold",46); txt("BEZAHLT",lay==="side"?122:118,CFG.stampY,{angle:14}); fnt("bold",13); if(r.bezahltAm) txt(`am ${deDate(r.bezahltAm)}`,lay==="side"?136:132,CFG.stampY+4,{angle:14}); doc.restoreGraphicsState(); }catch(e){} }
      if(haftLines.length){ fnt("normal",7); col(GREY); txt(haftLines,L,(lay==="side"?fy-2:fy-7)-(haftLines.length-1)*3.2); }
      if(lay!=="side"){
        doc.setDrawColor(...(lay==="minimal"?LINE:GREY)); doc.setLineWidth(.2); doc.line(L,fy-4,R,fy-4); fnt("normal",7.3); col(GREY);
        const cw=(R-L)/3;
        [[f.name,...D.firm],bankLines,[f.tel&&"Tel. "+f.tel,...taxLines].filter(Boolean)].forEach((cl,ci)=>cl.filter(Boolean).forEach((s,i)=>txt(s,L+ci*cw,fy+i*3.4)));
      }
      fnt("normal",7.3); col(GREY); txt(`Seite ${pg} von ${pages} · ${T.l} ${nrTxt}`,lay==="side"?(L+R)/2:105,293,{align:"center"}); col(INK);
    }
    return doc;
  }

  /* ---------- Kunden ---------- */
  function openKunde(id){
    const k=id?kunde(id):null; if(k) pushRecent("kunde",id); const jobs=k?S.auftraege.filter(a=>a.kundeId===k.id):[]; const docs=k?S.rechnungen.filter(r=>r.kundeId===k.id):[];
    const fld=(i,l,v,ph="",type="text")=>`<div class="field"><label for="${i}">${l}</label><input id="${i}" type="${type}" placeholder="${ph}" value="${esc(v)}"></div>`;
    openSheet(k?"Kunde":"Neuer Kunde", `
      <div class="group"><span class="glabel">Kontakt</span><div class="box">${fld("kName","Name",k?.name,"Vor- und Nachname")}${fld("kFirma","Firma",k?.firma,"optional")}${fld("kTel","Telefon",k?.tel,"optional","tel")}${fld("kMail","E-Mail",k?.mail,"optional","email")}${fld("kNr","Kunden-Nr.",k?.nr||"",k?kundenNr(k):nextKundenNr())}</div></div>
      <div class="group"><span class="glabel glrow">Adresse (für die Rechnung)<button type="button" class="mapbtn" id="kMap" aria-label="Adresse in Karten öffnen"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2Z"/></svg><span>Karte</span></button></span><div class="box">${fld("kStr","Straße, Nr.",k?.strasse,"optional")}<div class="two">${fld("kPlz","PLZ",k?.plz,"")}${fld("kOrt","Ort",k?.ort,"")}</div>${fld("kLand","Land",k?.land,"optional, z. B. Deutschland")}</div></div>
      ${jobs.length?`<div class="group"><span class="glabel">Aufträge</span><div class="lgroup">${jobs.map(jobCard).join("")}</div></div>`:""}
      ${docs.length?`<div class="group"><span class="glabel">Rechnungen &amp; Angebote</span><div class="lgroup">${docs.map(r=>docCard(r,true)).join("")}</div></div>`:""}
      ${k?`<button class="btn danger" id="delK">Kunde löschen</button><div id="delConfirm"></div>`:""}`, () => {
        const name=val("kName"); if(!name){ toast("Bitte einen Namen eintragen"); $("#kName").focus(); return false; }
        save("kunden",{...(k||{id:uid(),created:today()}), nr:val("kNr")||(k?kundenNr(k):nextKundenNr()), name, firma:val("kFirma"), tel:val("kTel"), mail:val("kMail"), strasse:val("kStr"), plz:val("kPlz"), ort:val("kOrt"), land:val("kLand")}); toast(k?"Kunde gespeichert":"Kunde angelegt"); });
    $$("#sBody [data-job]").forEach(b=>b.onclick=()=>openJobDetail(b.dataset.job));
    $("#kMap").onclick=()=>{ const a=[val("kStr"), [val("kPlz"),val("kOrt")].filter(Boolean).join(" "), val("kLand")].filter(Boolean).join(", ");
      if(!a){ toast("Bitte zuerst eine Adresse eintragen"); $("#kStr").focus(); return; }
      const apple=/iPhone|iPad|Macintosh/.test(navigator.userAgent);
      window.open(apple ? "https://maps.apple.com/?q="+encodeURIComponent(a) : "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(a), "_blank", "noopener"); };
    $$("#sBody [data-doc]").forEach(b=>b.onclick=()=>openDoc(b.dataset.doc));
    const d=$("#delK"); if(d) d.onclick=()=>confirmBox(`${esc(k.name)} löschen?${jobs.length?` ${jobs.length} Auftrag/Aufträge bleiben ohne Kunde.`:""}`, ()=>{ remove("kunden",k.id); closeSheet(); toast("Kunde gelöscht"); });
  }

  /* ---------- Ersatzteile ---------- */
  function openTeil(id){
    const t=id?S.teile.find(x=>x.id===id):null;
    openSheet(t?"Produkt":"Neues Produkt", `<div class="group"><span class="glabel">Pflichtfeld</span><div class="box"><div class="field stack"><label for="tBez">Bezeichnung</label><input id="tBez" placeholder="z. B. Display iPhone 13 Pro (OLED)" value="${esc(t?.bez)}"></div></div></div>
      <div class="group"><span class="glabel">Details</span><div class="box">
        <div class="field"><label for="tKat">Kategorie</label><select id="tKat">${["Artikel","Dienstleistung"].map(x=>`<option ${(t?.kategorie||"Artikel")===x?"selected":""}>${x}</option>`).join("")}</select></div>
        <div class="field"><label for="tEinh">Einheit</label><select id="tEinh">${einhOpts(t?.einheit||"Stk.")}</select></div>
        <div class="field"><label for="tArt">Artikelnr.</label><input id="tArt" class="mono" placeholder="optional" value="${esc(t?.artnr)}"></div>
        <div class="field"><label for="tPreis">Verkaufspreis €</label><input id="tPreis" inputmode="decimal" placeholder="0,00" value="${numIn(t?.preis)}"></div>
        <div class="field"><label for="tEk">Einkaufspreis €</label><input id="tEk" inputmode="decimal" placeholder="optional" value="${numIn(t?.ek)}"></div>
        <div class="field"><label for="tBest">Bestand (Stk.)</label><input id="tBest" inputmode="numeric" placeholder="0" value="${numIn(t?.bestand)}"></div>
        <div class="field"><label for="tLager">Lagerort</label><input id="tLager" placeholder="optional, z. B. Schublade 2" value="${esc(t?.lager)}"></div>
        <div class="field"><label for="tGar">Garantie</label><input id="tGar" placeholder="${esc(S.firma.garantie||GARANTIE_STANDARD)}" value="${esc(t?.garantie)}"></div></div>
        <p class="help">Wird ein Teil in eine Rechnung übernommen, sinkt der Bestand automatisch. Auf dem Beleg steht darunter „inkl. Ersatzteil, Einbau &amp; Funktionstest · Garantie*“ – leer lassen = Standard-Garantie aus den Einstellungen, z. B. „lebenslange Garantie gegen Stickdrift“ für TMR-Sticks. „keine“ = ohne Garantie-Zeile. Diagnose, Reinigung und Glastausch bekommen automatisch den passenden Text.</p></div>
      ${t?`<button class="btn danger" id="delT">Ersatzteil löschen</button>`:""}`, () => {
        const bez=val("tBez"); if(!bez){ toast("Bitte eine Bezeichnung eintragen"); $("#tBez").focus(); return false; }
        save("teile",{...(t||{id:uid()}), bez, artnr:val("tArt"), preis:parseNum(val("tPreis")), ek:val("tEk")?parseNum(val("tEk")):"", bestand:parseNum(val("tBest")), lager:val("tLager"), kategorie:val("tKat")||"Artikel", einheit:val("tEinh")||"Stk.", garantie:val("tGar")}); toast("Produkt gespeichert"); });
    const d=$("#delT"); if(d) d.onclick=()=>{ remove("teile",t.id); closeSheet(); toast("Ersatzteil gelöscht"); };
  }

  /* ---------- Textbausteine ---------- */
  function openTexte(){
    const f=S.firma;
    const box=(id,label,help)=>`<div class="sec"><h4>${ico.text}<span class="sp">${label}</span><button type="button" class="linkbtn" data-suggest="${id}">Vorschlag einfügen</button></h4>
      <textarea id="x_${id}" class="input" rows="5" placeholder="${esc(TEXT_SUGGEST[id])}">${esc(f[id]||"")}</textarea><p class="help" style="margin:0">${help}</p></div>`;
    openSheet("Textbausteine", `
      <p class="help">Diese Texte werden automatisch in neue Belege übernommen. Im einzelnen Beleg können Sie sie jederzeit anpassen.</p>
      ${box("textRechnung","Hinweis auf Rechnungen","Steht unter dem Gesamtbetrag, z. B. Garantie-Bestimmungen.")}
      ${box("textAngebot","Hinweis auf Angeboten & KVA","Z. B. Reparaturdauer, Lieferzeit von Ersatzteilen.")}
      ${box("haftung","Haftungsausschluss","Erscheint klein unten auf jedem Beleg (Rechnung, Angebot, KVA).")}
      <p class="help">Die Vorschläge sind Formulierungshilfen und keine Rechtsberatung. Lassen Sie Garantie- und Haftungstexte im Zweifel kurz von einem Anwalt oder der Handwerkskammer prüfen.</p>`, () => {
        setFirma({textRechnung:$("#x_textRechnung").value.trim(), textAngebot:$("#x_textAngebot").value.trim(), haftung:$("#x_haftung").value.trim()}); toast("Textbausteine gespeichert"); });
    $$("[data-suggest]").forEach(b=>b.onclick=()=>{ const ta=$("#x_"+b.dataset.suggest); ta.value=TEXT_SUGGEST[b.dataset.suggest]; ta.focus(); });
  }

  /* ---------- Firma ---------- */
  function prepareLogo(dataUrl, done){
    // trims white/transparent margins and scales for crisp, compact storage
    const img=new Image();
    img.onload=()=>{
      const s0=Math.min(1,1400/img.width,1400/img.height); const w0=Math.max(1,Math.round(img.width*s0)), h0=Math.max(1,Math.round(img.height*s0));
      const c0=document.createElement("canvas"); c0.width=w0; c0.height=h0; const x0=c0.getContext("2d");
      x0.fillStyle="#fff"; x0.fillRect(0,0,w0,h0); x0.drawImage(img,0,0,w0,h0);
      let minX=w0,minY=h0,maxX=-1,maxY=-1;
      try{ const px=x0.getImageData(0,0,w0,h0).data;
        for(let y=0;y<h0;y++) for(let x=0;x<w0;x++){ const i=(y*w0+x)*4; if(Math.min(px[i],px[i+1],px[i+2])<235){ if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y; } } }catch(e){}
      if(maxX<0){ minX=0; minY=0; maxX=w0-1; maxY=h0-1; }
      const padPx=Math.round(Math.max(maxX-minX,maxY-minY)*.03);
      minX=Math.max(0,minX-padPx); minY=Math.max(0,minY-padPx); maxX=Math.min(w0-1,maxX+padPx); maxY=Math.min(h0-1,maxY+padPx);
      const cw=maxX-minX+1, ch=maxY-minY+1, s=Math.min(1,900/cw,300/ch);
      const c=document.createElement("canvas"); c.width=Math.round(cw*s); c.height=Math.round(ch*s); const x=c.getContext("2d");
      x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height); x.imageSmoothingQuality="high"; x.drawImage(c0,minX,minY,cw,ch,0,0,c.width,c.height);
      const out=c.toDataURL("image/jpeg",.9); canvasFrei(c0); canvasFrei(c);   // v76: Arbeits-Canvases sofort freigeben
      done(out);
    };
    img.onerror=()=>toast("Bild konnte nicht gelesen werden");
    img.src=dataUrl;
  }
  function openFirma(){
    const f=S.firma; let logo=f.logo||"";
    const fld=(i,l,v,ph="",cls="")=>`<div class="field"><label for="${i}">${l}</label><input id="${i}" class="${cls}" placeholder="${ph}" value="${esc(v)}"></div>`;
    openSheet("Firmendaten", `
      <p class="help">Diese Daten erscheinen auf Ihren Rechnungen, Angeboten und PDFs.</p>
      <div class="group"><span class="glabel">Firma</span><div class="box">${fld("cName","Firmenname",f.name,"RepairMobile")}${fld("cStr","Straße",f.strasse,"Musterstraße 1")}<div class="two">${fld("cPlz","PLZ",f.plz,"12345")}${fld("cOrt","Ort",f.ort,"Musterstadt")}</div>${fld("cTel","Telefon",f.tel,"+49 …")}${fld("cMail","E-Mail",f.mail,"info@…")}${fld("cAnsp","Ansprechpartner",f.ansprechpartner,"Vor- und Nachname")}</div></div>
      <div class="group"><span class="glabel">Logo</span><div class="box"><div class="logoprev" id="lPrev"><img src="${logo||""}" alt="Logo" ${logo?"":"hidden"}><span style="color:var(--muted);font-size:13px" id="lInfo">${logo?"Eigenes Logo":"Kein Logo – auf den Belegen steht dann Ihr Firmenname"}</span></div>
        <div class="field"><label for="cLogo">Neues Logo</label><input type="file" id="cLogo" accept="image/png,image/jpeg,image/svg+xml,image/webp" style="text-align:left"></div>
        ${logo?`<div class="field"><button type="button" class="btn ghost sm" id="cLogoDel">Logo entfernen</button></div>`:""}</div>
        <p class="help">PNG oder JPG. Weiße Ränder werden automatisch abgeschnitten, damit das Logo oben links auf dem Beleg so groß wie möglich und unverzerrt erscheint.</p></div>
      <div class="group"><span class="glabel">Bankverbindung</span><div class="box">${fld("cBank","Bank",f.bank,"z. B. Sparkasse")}${fld("cIban","IBAN",f.iban,"DE00 0000 0000 0000 0000 00","mono")}${fld("cBic","BIC",f.bic,"optional","mono")}${fld("cKInh","Kontoinhaber",f.kontoinhaber,"Name wie bei der Bank, z. B. Oleg Schäfer")}</div>
        <p class="help">Der Kontoinhaber steht im GiroCode (QR-Code zum Überweisen) auf der Rechnung. Er muss genau so lauten wie bei deiner Bank, sonst warnt die Banking-App des Kunden bei der Empfängerprüfung.</p></div>
      <div class="group"><span class="glabel">Steuer</span><div class="box">${fld("cStnr","Steuernummer",f.stnr,"123/456/78901","mono")}${fld("cUst","USt-IdNr.",f.ustid,"optional","mono")}
        <input type="checkbox" id="cKlein" hidden ${f.kleinunternehmer?"checked":""}><input type="checkbox" id="cNetto" hidden ${f.netto?"checked":""}></div>
        <span class="glabel tmhead">Steuer-Modus (Standard für neue Belege)</span>
        <div class="box">${taxModeHtml("cTax", firmaTaxMode(f), 19)}</div>
        <p class="help">Gilt für neue Rechnungen, Angebote und Kostenvoranschläge. In jedem einzelnen Beleg lässt sich der Modus bei Bedarf ändern. Bei A steht auf dem Beleg automatisch der Hinweis auf § 19 UStG.</p></div>
      <div class="group"><span class="glabel">Nummernkreise</span><div class="box">
        <div class="field"><label for="cPreJob">Aufträge</label><input id="cPreJob" class="mono" maxlength="12" autocapitalize="characters" placeholder="JOB-" value="${esc(f.preJob??"")}"></div>
        <div class="field"><label for="cPreRe">Rechnungen</label><input id="cPreRe" class="mono" maxlength="12" autocapitalize="characters" placeholder="RE-" value="${esc(f.preRe??"")}"></div>
        <div class="field"><label for="cPreAn">Angebote</label><input id="cPreAn" class="mono" maxlength="12" autocapitalize="characters" placeholder="AN-" value="${esc(f.preAn??"")}"></div>
        <div class="field"><label for="cPreKv">Kostenvoranschläge</label><input id="cPreKv" class="mono" maxlength="12" autocapitalize="characters" placeholder="KV-" value="${esc(f.preKv??"")}"></div>
        <div class="field"><label for="cNrJahr">Jahreszahl in Belegnummer</label><input type="checkbox" class="toggle" id="cNrJahr" ${f.nrJahr!==false?"checked":""}></div>
        <div class="field"><label for="cReStart">Rechnungen ${new Date().getFullYear()} starten bei</label><input id="cReStart" class="mono" inputmode="numeric" placeholder="1" value="${+f.reStartYear===new Date().getFullYear() && +f.reStart>1 ? esc(String(f.reStart)) : ""}"></div>
        <div class="kv" style="flex-direction:column;gap:6px"><span>Nächste Nummern</span><div id="nrPrev" class="mono"></div></div></div>
        <p class="help">Leer lassen = Standard. Bestehende Aufträge und Belege behalten ihre Nummer. Die laufende Nummer zählt einfach weiter, auch wenn Sie ein Kürzel ändern. Mit Jahreszahl beginnt jedes neue Jahr wieder bei 001. „Starten bei“ gilt nur, solange noch keine höhere Nummer vergeben ist – z. B. 30, wenn die letzte Rechnung aus einem anderen Programm die 29 war.</p></div>
      <div class="group" id="grpKi"><span class="glabel">KI-Belegerkennung</span><div class="box">
        <div class="field"><label for="cKiProv">Belegerkennungs-Anbieter</label><select id="cKiProv">${Object.entries(KI_PROV).map(([k,p])=>`<option value="${k}" ${kiProv()===k?"selected":""}>${esc(p.l)}${k==="gemini"?" – eigener API-Key":k==="docai"?" – inklusive":""}</option>`).join("")}</select></div>
        <div data-kp="gemini">
        <div class="field"><label for="cGemini">Gemini API-Key</label><input id="cGemini" type="password" class="mono" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="AIza…" value="${esc(f.geminiApiKey||"")}"><button type="button" class="eyebtn" id="cGemEye" aria-label="Key anzeigen">${ico.eye}</button></div>
        <div class="field"><label for="cGemModel">Modell</label><input id="cGemModel" class="mono" list="gemModels" autocapitalize="off" spellcheck="false" placeholder="automatisch" value="${esc(f.geminiModel||"")}"><datalist id="gemModels">${GEM_SUGGEST.map(m=>`<option value="${m}">`).join("")}</datalist></div>
        <div class="kpchips">${["gemini-2.5-flash","gemini-1.5-flash","gemini-flash-latest"].map(m=>`<button type="button" class="chip sm" data-gm="${m}">${m}</button>`).join("")}<button type="button" class="chip sm" data-gm="">automatisch</button></div>
        <p class="help kpnote" id="cGemNote"></p></div>
        ${kiCfgFields(f)}
        <div class="field gemtest"><button type="button" class="btn ghost sm" id="cGemTest">Verbindung testen</button><span id="cGemRes"></span></div>
        <div class="gemsteps" id="cGemSteps" hidden></div></div>
        <p class="help" id="cKiHelp"></p>
        <div class="kiquota" id="cKiQuota" hidden></div>
        <p class="help" data-kp="gemini">Mit Key liest die KI beim Erfassen einer Ausgabe Händler, Datum, Rechnungs-Nr., Betrag und MwSt. aus. Dazu wird das Foto bzw. die PDF an Google gesendet – im kostenlosen Tarif darf Google die Inhalte zur Verbesserung seiner Dienste verwenden. Ohne Key oder bei einem Fehler nutzt die App automatisch die lokale Texterkennung. Den Key erstellen Sie in Google AI Studio; er wird nicht ins Backup geschrieben. Modell leer lassen = automatisch: Die App fragt Google, welche Modelle Ihr Key nutzen darf, und weicht bei Überlastung, Limit oder Zeitüberschreitung selbst auf das nächste aus.</p></div>
      <div class="group"><span class="glabel">Standards</span><div class="box">
        <div class="field"><label for="cZiel">Zahlungsziel (Tage)</label><input id="cZiel" inputmode="numeric" value="${f.ziel??14}"></div>
        <div class="field"><label for="cPausch">Arbeitspauschale €</label><input id="cPausch" inputmode="decimal" value="${numIn(f.pauschale??39)}"></div>
        <div class="field"><label for="cGar">Garantie (Standard)</label><input id="cGar" placeholder="${esc(GARANTIE_STANDARD)}" value="${esc(f.garantie||"")}"></div></div>
        <p class="help">Steht bei Ersatzteil-Positionen in der zweiten Zeile. Bei einzelnen Produkten kann ein eigener Garantie-Text hinterlegt werden.</p></div>`, () => {
        saveFirma({...S.firma, name:val("cName"), strasse:val("cStr"), plz:val("cPlz"), ort:val("cOrt"), tel:val("cTel"), mail:val("cMail"), ansprechpartner:val("cAnsp"), bank:val("cBank"), iban:val("cIban").toUpperCase(), bic:val("cBic").toUpperCase(), kontoinhaber:val("cKInh"), stnr:val("cStnr"), ustid:val("cUst"), kleinunternehmer:$("#cKlein").checked, netto:$("#cNetto").checked, ziel:parseInt(val("cZiel"))||14, pauschale:parseNum(val("cPausch")), garantie:val("cGar"), logo, geminiApiKey:val("cGemini"), geminiModel:val("cGemModel"), kiAnbieter:val("cKiProv")||"gemini", kiCfg:readKiCfg(), ...readNrForm()});
        toast("Firmendaten gespeichert"); });
    bindTaxMode("cTax", m=>{ $("#cKlein").checked = m==="ku"; $("#cNetto").checked = m==="netto"; });
    const nrUpd=()=>{ const f2={...S.firma, ...readNrForm()};
      $("#nrPrev").innerHTML=[["Auftrag",nextJobNrFor(f2)],["Rechnung",nextNr("rechnung",f2)],["Angebot",nextNr("angebot",f2)],["KVA",nextNr("kva",f2)]].map(([a,b])=>`<i>${a}</i><b>${esc(b)}</b>`).join(""); };
    ["cPreJob","cPreRe","cPreAn","cPreKv","cReStart"].forEach(id=>$("#"+id).oninput=nrUpd); $("#cNrJahr").onchange=nrUpd; nrUpd();
    $("#cLogo").onchange=e=>{ const file=e.target.files[0]; if(!file) return; const rd=new FileReader(); rd.onerror=()=>toast("Bild konnte nicht gelesen werden"); rd.onload=()=>prepareLogo(rd.result, out=>{ logo=out; $("#lPrev img").hidden=false; $("#lPrev img").src=logo; $("#lInfo").textContent="Neues Logo – zum Übernehmen „Speichern“ tippen"; }); rd.readAsDataURL(file); };
    $("#cGemEye").onclick=()=>{ const i=$("#cGemini"); i.type = i.type==="password" ? "text" : "password"; };
    bindKiForm();
    $("#cGemTest").onclick=async()=>{ const out=$("#cGemRes"), box=$("#cGemSteps"), btn=$("#cGemTest"), key=val("cGemini");
      if(val("cKiProv") && val("cKiProv")!=="gemini") return kiTestForm();
      if(!key){ out.className="bad"; out.textContent="Bitte zuerst einen Key eintragen"; return; }
      btn.disabled=true; out.className=""; out.innerHTML=`<span class="ocrspin" style="display:inline-block;vertical-align:-4px;width:16px;height:16px"></span> Teste …`;
      const draw=steps=>{ if(!$("#cGemSteps")) return; box.hidden=false; box.innerHTML=steps.map(x=>`<div class="${x.ok?"ok":"bad"}"><i>${x.ok?"✓":"✕"}</i><span><b>${esc(x.t)}</b><small>${esc(x.d)}</small></span></div>`).join(""); };
      const t=await geminiDiagnose(key, val("cGemModel"), draw); if(!$("#cGemRes")) return; btn.disabled=false;
      out.className=t.ok?"good":"bad"; out.textContent = t.ok ? `✓ Funktioniert (${t.model})` : "✕ Fehlgeschlagen – Details unten";
      if(t.models?.length) $("#gemModels").innerHTML=t.models.map(m=>`<option value="${esc(m)}">`).join(""); };
    const ld=$("#cLogoDel"); if(ld) ld.onclick=()=>{ logo=""; const im=$("#lPrev img"); im.hidden=true; im.removeAttribute("src"); $("#lInfo").textContent="Logo wird entfernt – zum Übernehmen „Speichern“ tippen"; ld.remove(); };
  }

  /* ---------- Beispiel ---------- */
  function loadExamples(){
    const k={id:uid(), nr:nextKundenNr(), name:"Carlo Wagner (Beispiel)", tel:"0151 23456789", strasse:"Lindenweg 4", plz:"12345", ort:"Musterstadt", created:today()};
    save("kunden",k);
    const t={id:uid(), bez:"Display iPhone 13 Pro (OLED)", artnr:"DSP-13P", preis:189, bestand:3, lager:"Schublade 2"};
    save("teile",t);
    const a1={id:uid(), nr:nextJobNr(), created:today(), geraet:"iPhone 13 Pro – Display (Beispiel)", problem:"Display gesprungen, Touch reagiert unten nicht.", imei:"35 291611 482736 4", zubehoer:"Hülle", kundeId:k.id, termin:today()+"T08:00", erledigt:"", status:"reparatur",
      positionen:[{bez:"Display iPhone 13 Pro (OLED) (DSP-13P)",menge:1,einheit:"Stk.",preis:189,teilId:t.id},{bez:"Arbeitszeit / Reparatur",menge:1,einheit:"psch.",preis:39}]};
    save("auftraege",a1);
    const a2={id:uid(), nr:nextJobNr(), created:today(), geraet:"Galaxy S22 – Akkutausch (Beispiel)", problem:"Akku hält keinen halben Tag.", kundeId:k.id, termin:addDays(today(),2)+"T14:30", erledigt:"", status:"angenommen", positionen:[{bez:"Akku Galaxy S22",menge:1,einheit:"Stk.",preis:69},{bez:"Arbeitszeit / Reparatur",menge:1,einheit:"psch.",preis:39}]};
    save("auftraege",a2);
    toast("Beispiel angelegt – zum Löschen Auftrag öffnen → Bearbeiten");
  }

  /* ---------- Downloads ---------- */
  async function saveFile(filename, blob, okMsg){
    const dl = await getDownloader();
    if(!dl){ toast("Speichern ist in dieser Ansicht nicht möglich"); return false; }
    try{ await dl.save({ filename, data: blob }); toast(okMsg); return true; }
    catch(e){ if(e && !["cancelled","declined","aborted"].includes(e.code)) toast("Datei konnte nicht gespeichert werden"); return false; }
  }

  /* ---------- CSV für den Steuerberater ---------- */
  function csvRows(){
    const pre = UI.csvYear + (UI.csvMonth ? "-"+UI.csvMonth : "");
    return S.rechnungen.filter(r=>echteRe(r) && r.nr && dStatus(r)!=="entwurf" && (r.datum||"").startsWith(pre))
      .sort((a,b)=>(a.datum||"").localeCompare(b.datum||"") || (a.nr||"").localeCompare(b.nr||""));
  }
  function exportCsv(){
    const rows=csvRows(); if(!rows.length){ toast("Keine Rechnungen in diesem Zeitraum"); return; }
    exportDocsCsv(rows, UI.csvYear + (UI.csvMonth ? "-"+UI.csvMonth : ""));
  }

  /* ---------- Auswahl & Mehrfach-Löschen ---------- */
  const selWord = (kind,n) => kind==="kunden" ? (n===1?"Kontakt":"Kontakte") : kind==="teile" ? (n===1?"Produkt":"Produkte") : (n===1?"Beleg":"Belege");
  const isPicked = (kind,id) => UI.sel?.kind===kind && UI.sel.ids.has(id);
  const pickCircle = () => `<span class="pickc" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
  function pickWrap(kind, id, inner){
    if(UI.sel?.kind!==kind) return `<button class="lrow" data-${kind==="kunden"?"kunde":"teil"}="${id}">${inner}${CHEV}</button>`;
    return `<button class="lrow pickrow${isPicked(kind,id)?" picked":""}" data-pick="${id}" aria-pressed="${isPicked(kind,id)}">${pickCircle()}${inner}</button>`;
  }
  function selBar(kind){
    if(UI.sel?.kind!==kind) return "";
    const n=UI.sel.ids.size, vis=UI.selVis[kind].map(x=>x.id), all=vis.length && vis.every(id=>UI.sel.ids.has(id));
    const word = selWord(kind, n);
    if(UI.sel.confirm){
      let extra="";
      if(kind==="kunden"){ const jobs=S.auftraege.filter(a=>UI.sel.ids.has(a.kundeId)).length, docs=S.rechnungen.filter(r=>UI.sel.ids.has(r.kundeId)).length;
        if(jobs||docs) extra=` ${[jobs?`${jobs} Auftr${jobs===1?"ag":"äge"}`:"", docs?`${docs} Beleg${docs===1?"":"e"}`:""].filter(Boolean).join(" und ")} bleiben erhalten, aber ohne Kunde.`; }
      else if(kind==="teile") extra=" Bereits erstellte Rechnungen bleiben unverändert.";
      else { const fin=S.rechnungen.filter(r=>UI.sel.ids.has(r.id) && docLocked(r)).length;
        if(fin) extra=` Darunter ${fin} erstellte Rechnung${fin===1?"":"en"} – diese werden nicht gelöscht (Aufbewahrungspflicht 10 Jahre), sondern können nur storniert werden.`; }
      return `<div class="selbar warn" role="alertdialog"><span class="n">${n} ${word} endgültig löschen?<small>${extra.trim()}</small></span><div class="btnrow"><button class="btn ghost sm" data-act="selNo">Abbrechen</button>${kind==="rechnungen" && extra ? `<button class="btn sm" data-act="selStorno">Stornieren</button>` : ""}<button class="btn danger sm" data-act="selYes">Löschen</button></div></div>`;
    }
    return `<div class="selbar"><button class="btn ghost sm" data-act="selAll">${all?"Keine":"Alle"} auswählen</button><span class="n">${n} ausgewählt</span><button class="btn danger sm" data-act="selDel" ${n?"":"disabled style='opacity:.45'"}>Löschen</button></div>`;
  }
  async function removeMany(coll, ids){
    const set=new Set(ids); S[coll]=S[coll].filter(x=>!set.has(x.id)); lsSave(); render(); ids.forEach(id=>cloudQueue(coll, id, null, true));
    if(mode==="db"){ for(const id of ids){ try{ await dbRefs[coll].doc(id).delete(); }catch(e){ toast("Löschen teilweise fehlgeschlagen – bitte erneut versuchen"); break; } } }
  }

  /* ---------- Kalender: Long-Press-Aktionen ---------- */
  let LP=null;
  function dayText(day){
    const ev=eventsOn(day), f=S.firma;
    const line=e=>{ const k=kunde(e.a.kundeId); return `${e.t?e.t+" Uhr – ":"• "}${e.a.geraet||"Gerät"} (${k?.name||"ohne Kunde"}${k?.tel?", "+k.tel:""}) · ${STATUS[e.a.status].l}`; };
    const grp=(kind,title)=>{ const l=ev.filter(e=>e.k===kind); return l.length?`${title}:\n${l.map(line).join("\n")}`:""; };
    return [`${f.name||"RepairMobile"} – ${longDate(day)}`, grp("t","Termine"), grp("r","Repariert"), grp("a","Abgeholt")].filter(Boolean).join("\n\n");
  }
  function copyText(text, okMsg){
    const fallback=()=>{ openSheet("Text kopieren", `<p class="help">Text ist markiert – jetzt <b>Kopieren</b> wählen.</p><textarea id="cpText" class="mailtext" readonly style="min-height:220px">${esc(text)}</textarea>`, null, "", {cancelLabel:"Fertig"});
      setTimeout(()=>{ const t=$("#cpText"); if(t){ t.focus(); t.select(); } }, 300); };
    try{ navigator.clipboard.writeText(text).then(()=>toast(okMsg), fallback); }catch(e){ fallback(); }
  }
  function dayMenu(day){
    const n=eventsOn(day).length;
    UI.calDay=day; if(UI.calMonth!==day.slice(0,7)) UI.calMonth=day.slice(0,7);
    $$("#main .day").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.day===day)));
    openPicker(longDate(day), [
      {label:"+ Neuer Termin an diesem Tag", sub:"Auftrag mit diesem Datum anlegen", v:"new"},
      {label:"Tagesaufträge als Text kopieren", sub: n ? `${n} Eintrag${n===1?"":"e"} – für WhatsApp oder E-Mail` : "Keine Einträge an diesem Tag", v:"copy"}
    ], o => {
      if(o.v==="new") return openAuftrag(null, day);
      if(!n){ toast("An diesem Tag ist nichts eingetragen"); return; }
      copyText(dayText(day), "Tagesübersicht kopiert");
    });
    render();
  }

  /* ---------- WhatsApp / SMS an Kunden ---------- */
  function intlPhone(tel){
    let t=String(tel||"").replace(/[^\d+]/g,"");
    if(t.startsWith("+")) t=t.slice(1); else if(t.startsWith("00")) t=t.slice(2); else if(t.startsWith("0")) t="49"+t.slice(1);
    return t.length>=8 ? t : "";
  }
  function readyText(a,k){
    const inv=S.rechnungen.filter(r=>r.auftragId===a.id && echteRe(r) && r.nr && dStatus(r)!=="storniert").sort((x,y)=>(y.datum||"").localeCompare(x.datum||""))[0];
    const sum = inv ? calc(inv).brutto : sumPos(a.positionen);
    const dev = (a.geraet||"Gerät").split(/\s[–-]\s/)[0].trim();
    return `Hallo ${k?.name||""}, Ihr ${dev} ist fertig repariert und liegt zur Abholung bereit!${sum?` Betrag: ${eur(sum)}.`:""} Viele Grüße, ${S.firma.name||"RepairMobile"}`.replace("Hallo ,","Hallo,");
  }
  function msgButtons(a,k){
    const tel=intlPhone(k?.tel), txt=encodeURIComponent(readyText(a,k));
    const wa='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7s1.8 2.8 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.5-.3z"/></svg>';
    if(!tel) return `<div class="group"><span class="glabel">Kunde benachrichtigen</span><div class="btnrow"><span class="btn wa" aria-disabled="true">${wa} WhatsApp an Kunden</span></div><p class="help">Beim Kunden ist keine Handynummer hinterlegt.</p></div>`;
    return `<div class="group"><span class="glabel">Kunde benachrichtigen</span><div class="btnrow">
      <a class="btn wa" href="https://wa.me/${tel}?text=${txt}" target="_blank" rel="noopener">${wa} WhatsApp an Kunden</a>
      <a class="btn ghost" href="sms:+${tel}${/iPhone|iPad/.test(navigator.userAgent)?"&":"?"}body=${txt}">SMS</a></div>
      <p class="help">„Hallo ${esc(k.name)}, Ihr ${esc((a.geraet||"Gerät").split(/\s[–-]\s/)[0])} ist fertig repariert …“</p></div>`;
  }

  /* ---------- OCR-Engine: Tesseract.js (Fotos) + pdf.js (PDFs), läuft lokal im Browser ---------- */
  const OCR_CDN = {
    tess:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    worker:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    core:"https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
    pdf:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfWorker:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
  };
  const OCR_SRC = new WeakMap();   // Beleg → Originaldatei (volle Auflösung fürs Auslesen)
  const SCRIPTS = {};
  function loadScript(src){
    return SCRIPTS[src] ||= new Promise((res,rej)=>{ const s=document.createElement("script"); s.src=src; s.async=true;
      s.onload=()=>res(); s.onerror=()=>{ delete SCRIPTS[src]; s.remove(); rej(new Error("Skript nicht ladbar")); }; document.head.appendChild(s); });
  }
  const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_,rej)=>setTimeout(()=>rej(new Error(msg)), ms))]);
  let OCR_W=null, OCR_LOG=null;
  function ocrWorker(){
    if(!OCR_W) OCR_W = withTimeout((async()=>{
      await loadScript(OCR_CDN.tess);
      if(!window.Tesseract?.createWorker) throw new Error("Tesseract fehlt");
      return await window.Tesseract.createWorker("deu", 1, { workerPath:OCR_CDN.worker, corePath:OCR_CDN.core, logger:m=>OCR_LOG?.(m) });
    })(), 120000, "Texterkennung lädt zu lange").catch(e=>{ OCR_W=null; throw e; });
    return OCR_W;
  }
  // Foto für die Erkennung vorbereiten: groß genug, Graustufen, etwas mehr Kontrast
  async function ocrCanvasFromImage(src){
    const url = typeof src==="string" ? src : URL.createObjectURL(src);
    try{
      const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url; });
      const sc=Math.min(1, 2200/Math.max(img.naturalWidth,img.naturalHeight)), c=document.createElement("canvas");
      c.width=Math.round(img.naturalWidth*sc); c.height=Math.round(img.naturalHeight*sc);
      const g=c.getContext("2d"); g.filter="grayscale(1) contrast(1.35)"; g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
      return c;
    } finally { if(typeof src!=="string") URL.revokeObjectURL(url); }
  }
  function dataUrlBytes(d){ const b=atob(d.split(",")[1]); const u=new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u; }
  function pdfLines(items){
    const rows=[]; for(const it of items){ if(!it.str || !it.str.trim()) continue; const y=it.transform[5], x=it.transform[4];
      let r=rows.find(r=>Math.abs(r.y-y)<3); if(!r){ r={y, parts:[]}; rows.push(r); } r.parts.push({x, s:it.str}); }
    return rows.sort((a,b)=>b.y-a.y).map(r=>r.parts.sort((a,b)=>a.x-b.x).map(p=>p.s).join(" ").replace(/\s+/g," ").trim());
  }
  async function ocrPdf(dataUrl, prog){
    await withTimeout(loadScript(OCR_CDN.pdf), 30000, "PDF-Leser lädt nicht");
    const pdfjs=window.pdfjsLib; pdfjs.GlobalWorkerOptions.workerSrc=OCR_CDN.pdfWorker;
    const task=pdfjs.getDocument({data:dataUrlBytes(dataUrl)}); let c=null;
    try{
      const doc=await task.promise; let text="";
      for(let p=1;p<=Math.min(doc.numPages,3);p++){ const pg=await doc.getPage(p); text+=pdfLines((await pg.getTextContent()).items).join("\n")+"\n"; }
      if(text.replace(/\s/g,"").length>40){ prog?.(1, "PDF-Text gelesen"); return {text, quelle:"pdf"}; }
      // gescannte PDF ohne Textebene → Seite 1 als Bild auslesen
      const pg=await doc.getPage(1), vp=pg.getViewport({scale:2.2}); c=document.createElement("canvas");
      c.width=vp.width; c.height=vp.height; await pg.render({canvasContext:c.getContext("2d"), viewport:vp}).promise;
      return {text:await ocrRecognize(c, prog), quelle:"scan"};
    } finally { if(c) canvasFrei(c); task.destroy().catch(()=>{}); }   // v76: Worker + großes Canvas freigeben
  }
  async function ocrRecognize(canvas, prog){
    OCR_LOG = m => { if(!prog) return;
      if(m.status==="recognizing text") prog(.35+.65*(m.progress||0), "Text wird gelesen");
      else if(/load|initializ/i.test(m.status||"")) prog(.05+.3*(m.progress||0), /language|traineddata/i.test(m.status)?"Deutsch-Wörterbuch wird geladen":"Texterkennung wird geladen"); };
    const w=await ocrWorker();
    const r=await withTimeout(w.recognize(canvas), 120000, "Auslesen dauert zu lange");
    return r?.data?.text || "";
  }
  async function ocrBeleg(beleg, prog){
    if(beleg.typ==="application/pdf") return ocrPdf(beleg.data, prog);
    let c; try{ c=await ocrCanvasFromImage(OCR_SRC.get(beleg) || beleg.data); }catch(e){ c=await ocrCanvasFromImage(beleg.data); }
    try{ return {text:await ocrRecognize(c, prog), quelle:"foto"}; } finally { canvasFrei(c); }
  }

  /* ---------- Beleg-Texterkennung: Betrag, Datum, MwSt., Händler, Rechnungs-Nr. aus OCR-Text ---------- */
  const OCR_MON = {jan:1,januar:1,feb:2,februar:2,"mär":3,maer:3,mar:3,"märz":3,maerz:3,apr:4,april:4,mai:5,jun:6,juni:6,jul:7,juli:7,aug:8,august:8,sep:9,sept:9,september:9,okt:10,oktober:10,oct:10,nov:11,november:11,dez:12,dezember:12,dec:12};
  function ocrClean(t){ return String(t||"").replace(/\r/g,"").replace(/[‚„]/g,",").replace(/[€]/g," € ").replace(/[ \t]+/g," "); }
  // Geldbeträge in einer Zeile: 1.234,56 | 1234,56 | 12.50 | 12, 50 | -12,50
  function ocrMoney(line){
    const out=[]; const rx=/(^|[^\d,.])(-?\d{1,3}(?:[.\s']\d{3})+|-?\d+)\s?[,.]\s?(\d{2})(?![\d%])/g; let m;
    while((m=rx.exec(line))){ const whole=m[2].replace(/[.\s']/g,""); const v=parseFloat(whole+"."+m[3]); if(isFinite(v) && Math.abs(v)<1e6) out.push({v, i:m.index}); }
    return out;
  }
  const OCR_STRONG = /(gesamtbetrag|gesamt\s*betrag|gesamtsumme|zu\s*zahlen|zahlbetrag|endbetrag|endsumme|rechnungsbetrag|bruttobetrag|gesamt\s*brutto|brutto\s*gesamt|summe\s*brutto|total|gesamt|summe\s*eur|^\s*summe|betrag\s*eur)/i;
  const OCR_WEAK = /(summe|betrag|bar\b|ec[- ]?karte|kartenzahlung|girocard|visa|mastercard|maestro|paypal|bezahlt|zahlung)/i;
  const OCR_BAD = /(netto|mwst|ust\b|ust\.|umsatzsteuer|steuer|rückgeld|rueckgeld|zurück|wechselgeld|gegeben|rabatt|ersparnis|gespart|pfand|zwischensumme|subtotal|stk|x\s*\d|einzelpreis|ust-?id|tel\b|fax|iban|bic|plz)/i;
  const ocrKw = line => line.toLowerCase().replace(/rn/g,"m").replace(/nn/g,"mm").replace(/sunme|surnme/g,"summe").replace(/([a-zäöü])0|0([a-zäöü])/g,(m,a,b)=>a?a+"o":"o"+b).replace(/([a-zäöü])[1l|]([a-zäöü])/g,"$1l$2");
  function ocrAmount(text){
    const L=ocrClean(text).split("\n").map(s=>s.trim()).filter(Boolean);
    const cand=[];
    L.forEach((line,i)=>{
      const vals=ocrMoney(line).filter(x=>x.v>0);
      const kw=ocrKw(line); const strong=OCR_STRONG.test(kw), weak=OCR_WEAK.test(kw), bad=OCR_BAD.test(kw) && !/gesamt|zu\s*zahlen|endbetrag|rechnungsbetrag/i.test(kw);
      if(vals.length){ const v=vals[vals.length-1].v; let s=strong?10:weak?5:0; if(bad) s-=8; if(/€|eur/i.test(line)) s+=1; cand.push({v, s, i, line}); }
      else if(strong && !bad && L[i+1] && !OCR_BAD.test(ocrKw(L[i+1]))){ const nx=ocrMoney(L[i+1]).filter(x=>x.v>0); if(nx.length) cand.push({v:nx[nx.length-1].v, s:8, i, line:line+" "+L[i+1]}); }
    });
    if(!cand.length) return null;
    const good=cand.filter(c=>c.s>=8);
    if(good.length){
      // mehrere Summenzeilen: der höchste Betrag mit gutem Schlüsselwort (Gesamt > Zwischensumme), bei Gleichstand die späteste
      const best=good.reduce((a,b)=> b.v>a.v+0.001 ? b : (Math.abs(b.v-a.v)<0.001 && b.i>a.i ? b : a));
      return {v:r2(best.v), sicher:true, zeile:best.line};
    }
    const weak=cand.filter(c=>c.s>=5);
    if(weak.length){ const best=weak.reduce((a,b)=>b.v>=a.v?b:a); return {v:r2(best.v), sicher:false, zeile:best.line}; }
    const pool=cand.filter(c=>c.s>=0); if(!pool.length) return null;
    const best=pool.reduce((a,b)=>b.v>=a.v?b:a); return {v:r2(best.v), sicher:false, zeile:best.line};
  }
  function ocrDate(text, now=new Date()){
    const T=ocrClean(text); const L=T.split("\n");
    const maxD=new Date(now.getTime()+2*864e5), minY=now.getFullYear()-6;
    const mk=(d,m,y)=>{ y=+y; if(y<100) y+=2000; d=+d; m=+m; const dt=new Date(y,m-1,d,12); if(dt.getMonth()!==m-1 || dt.getDate()!==d || y<minY || dt>maxD) return null; return `${y}-${pad(m)}-${pad(d)}`; };
    const found=[];
    L.forEach((line,i)=>{
      const add=(iso)=>{ if(!iso) return; let s=0; if(/(rechnungs|beleg|kauf|liefer|leistungs)?datum|date|vom\b/i.test(line)) s+=5; if(/rechnungsdatum|belegdatum/i.test(line)) s+=3; if(/fällig|faellig|zahlbar|gültig|gueltig|mhd|bis\b|ablauf|geburts/i.test(line)) s-=8; if(/\d{1,2}:\d{2}/.test(line)) s+=2; found.push({iso,s,i}); };
      let m; const r1=/(?<!\d)(\d{1,2})\s?[.\/-]\s?(\d{1,2})\s?[.\/-]\s?(\d{4}|\d{2})(?!\d)/g;
      while((m=r1.exec(line))) add(mk(m[1],m[2],m[3]));
      const r2x=/(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g; while((m=r2x.exec(line))) add(mk(m[3],m[2],m[1]));
      const r3=/(?<!\d)(\d{1,2})\.?\s+([A-Za-zäÄ]{3,9})\.?\s+(\d{4})/g; while((m=r3.exec(line))){ const mo=OCR_MON[m[2].toLowerCase()]; if(mo) add(mk(m[1],mo,m[3])); }
    });
    if(!found.length) return null;
    const best=found.reduce((a,b)=>b.s>a.s?b:a);
    return {iso:best.iso, sicher: best.s>=5 || new Set(found.map(f=>f.iso)).size===1};
  }
  function ocrSatz(text){
    const T=ocrClean(text).toLowerCase();
    const has=p=>new RegExp(`(?<![\\d,])${p}(?:[,.]0{1,2})?\\s?%`).test(T);
    const s19=has(19), s7=has(7);
    if(s19) return 19; if(s7) return 7;
    if(/§\s*19\s*ustg|ohne\s+(mwst|umsatzsteuer)|kleinunternehmer/.test(T)) return 0;
    return null;
  }
  /* Händler: Verkäufer > Briefkopf > bekannter Shop > Plattform */
  const OCR_PLATFORMS = ["Amazon","eBay","Ebay Kleinanzeigen","Kleinanzeigen","AliExpress","Alibaba","PayPal","Etsy","Temu","Wish","Back Market","refurbed","Otto","Kaufland","Shopify","Klarna"];
  const OCR_KNOWN = ["Dr. SmartPHONE","Mobilesentrix","iFixit","Conrad","Reichelt","Mouser","Digi-Key","DigiKey","Farnell","RS Components","Pollin","Völkner","Voelkner","Alternate","Cyberport","Notebooksbilliger","Mindfactory","Hornbach","OBI","Bauhaus","Toom","Hagebau","MediaMarkt","Media Markt","Saturn","Würth","Lidl","Aldi","Rewe","Edeka","Netto","Penny","Rossmann","Aral","Shell","Esso","Telekom","Vodafone","Ikea","Staples","Apple","Samsung","Deutsche Post","DHL","Hermes","DPD","GLS","UPS"];
  const OCR_LEGAL = /\b(gmbh(?:\s*&\s*co\.?\s*kg)?|ag|ug(?:\s*\(haftungsbeschränkt\))?|e\.\s?k\.?|kg|ohg|gbr|ltd\.?|limited|inc\.?|llc|s\.?l\.?|b\.?v\.?|se|s\.?a\.?r\.?l\.?|co\.?,?\s*ltd\.?|corp\.?)(?![a-zäöü])/i;
  const ocrNorm = s => String(s||"").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").replace(/[^a-z0-9]/g,"");
  function ocrHasName(line, name){
    const n=ocrNorm(name); if(!n) return false;
    if(n.length<=4) return new RegExp(`(^|[^a-z0-9äöü])${name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}([^a-z0-9äöü]|$)`,"i").test(line);
    return ocrNorm(line).includes(n);
  }
  function ocrCleanName(s){
    s=String(s||"").replace(/^[\s:–\-•|*#]+/,"").split(/\s[|•·]\s|,\s(?!(?:ltd|inc|llc|kg|co)\b)|\s{2,}|\s[-–]\s(?=\D)|\(|\b(str\.|straße|strasse|weg|platz|allee)\b|\b\d{5}\b|tel\b|www\.|@/i)[0];
    return s.replace(/[\s.:;,–\-]+$/,"").trim().slice(0,48);
  }
  // Zeilen, die nie ein Händlername sind: Steuer-, Bank-, Register- und Kontaktangaben
  const OCR_META = /(ust\.?\s*[-‐]?\s*id|\bu?st\.?\s*[-‐]?\s*id\b|ust[-‐]?idnr|umsatzsteuer[-‐\s]*id|ust\.?\s*nr|steuer\s*[-‐]?\s*(nr|nummer|id)|steuernummer|vat\b|tax\s*id|iban|\bbic\b|swift|bankverbindung|\bbank\b|sparkasse|volksbank|handelsregister|\bhrb?\b|amtsgericht|registergericht|geschäftsführ|inhaber|tel\.?\b|telefon|fax|e-?mail|www\.|https?:|@|\bde\s?\d{9}\b|steuer|mwst|\bvat\b|privatverkauf|ohne\s+umsatz)/i;
  const OCR_DOCWORD = /(rechnung|invoice|quittung|kassenbon|beleg|lieferschein|gutschrift|angebot|bestell|auftrag|kunde|datum|date|seite|page|artikel|menge|summe|betrag|zahlart|zahlung|versand|liefer|anschrift|adresse|empfänger|absender|bon\b|kasse|filiale)/i;
  const OCR_ADDR = /(\b\d{5}\b|str\.|straße|strasse|(weg|platz|allee|gasse|ring|damm|ufer|markt|chaussee|steig|pfad)\s*\d|postfach|\bpostbox\b)/i;
  function ocrShop(text, known=[], own=[]){
    const L=ocrClean(text).split("\n").map(x=>x.trim()).filter(Boolean);
    const isOwn = line => own.some(o=>o && ocrNorm(o).length>2 && ocrNorm(line).includes(ocrNorm(o)));
    const isPlat = line => OCR_PLATFORMS.some(pl=>ocrHasName(line,pl));
    const isMeta = line => OCR_META.test(line);
    const letters = s => (String(s).match(/[a-zäöüß]/gi)||[]).length;
    const plausible = v => v && v.length>=3 && letters(v)>=3 && letters(v) >= String(v).replace(/\s/g,"").length*0.5 && !isMeta(v) && !isOwn(v);
    const known2=[...known.filter(Boolean), ...OCR_KNOWN];
    const knownIn = line => known2.filter(k=>ocrHasName(line,k)).sort((a,b)=>b.length-a.length)[0];
    // 1. „Verkauft von …“ / „Verkäufer: …“ / „Sold by …“ / „Store: …“ – nur echte Namen, nie Steuer-/Bankzeilen
    for(let i=0;i<L.length;i++){
      if(isMeta(L[i])) continue;
      const m=L[i].match(/(?:verkauft\s+(?:und\s+versandt\s+)?von|verk[äa]ufer(?:in)?\s*:|sold\s+by|seller\s*:|vendor\s*:|store\s*:|shop\s*:|h[äa]ndler\s*:)\s*(.*)$/i);
      if(!m) continue;
      let v=ocrCleanName(m[1]); if(!plausible(v) && L[i+1] && !isMeta(L[i+1])) v=ocrCleanName(L[i+1]);
      if(plausible(v) && !OCR_PLATFORMS.some(pl=>ocrNorm(pl)===ocrNorm(v))) return {name:knownIn(v)||v, quelle:"verkaeufer", sicher:true};
    }
    // 2. Briefkopf (oberste Zeilen, ohne eigene Adresse und Meta-Zeilen)
    const head=L.slice(0,6).filter(l=>!isOwn(l) && !isMeta(l)), top=L.slice(0,5).filter(l=>!isOwn(l) && !isMeta(l));
    for(const l of head){ const k=knownIn(l); if(k && !isPlat(k)) return {name:k, quelle:"kopf", sicher:true}; }
    // 2b. die erste markante Textzeile ganz oben = Firmenname
    for(const [idx,l] of top.entries()){
      if(isPlat(l) || OCR_DOCWORD.test(l) || OCR_ADDR.test(l) || l.includes(":")) continue;
      const v=ocrCleanName(l);
      if(!plausible(v) || v.length>42 || /^\W*$/.test(v)) continue;
      if(/^[A-ZÄÖÜ\s&.\-]+$/.test(v) && idx>0 && !OCR_LEGAL.test(v)) continue; // Slogan in Großbuchstaben unter dem Namen
      return {name:v, quelle:"kopf", sicher: idx===0 || OCR_LEGAL.test(v)};
    }
    // 3. bekannter Shop irgendwo (z. B. im Fuß oder als Web-Adresse)
    for(const l of L){ if(isOwn(l)) continue; const k=knownIn(l); if(k && !isPlat(k)) return {name:k, quelle:"bekannt", sicher:true}; }
    // 3b. Rechtsform-Zeile weiter unten (Fußzeile mit Firmenangaben)
    for(const l of L.slice(6)){ if(!isOwn(l) && !isMeta(l) && OCR_LEGAL.test(l) && !isPlat(l) && !/rechnung|invoice|kunde|sitz|registergericht/i.test(l)){ const v=ocrCleanName(l.replace(/^(firmensitz|firma|sitz)\s*:?\s*/i,"")); if(plausible(v)) return {name:v, quelle:"fuss", sicher:false}; } }
    // 4. nur die Plattform
    for(const l of L){ const pl=OCR_PLATFORMS.find(x=>ocrHasName(l,x)); if(pl) return {name:pl, quelle:"plattform", sicher:false}; }
    return null;
  }
  /* Rechnungsnummer */
  const OCR_NR_KW = [
    [/(?:rechnungs?|rg\.?)\s*[-‐]?\s*(?:nr|nummer|no|nº|n°)\b\.?/i, 10],
    [/rechnung\s*(?:nr|nummer|no|n°)?\.?\s*[:#]/i, 9],
    [/^\s*rechnung\s+(?=[A-Za-z]{0,4}[-‐]?\d)/i, 9],
    [/\binvoice\s*(?:no|nr|number|num|#|id)\b\.?|\binvoice\s*#/i, 10],
    [/\binv\.?\s*(?:no|nr|#)|\binv\s*#/i, 9],
    [/\bre\.?\s*[-‐]?\s*nr\b\.?/i, 9],
    [/\b(?:beleg|bon|quittungs?|kassenbon|transaktions)\s*[-‐]?\s*(?:nr|nummer|no)\b\.?/i, 5],
  ];
  const OCR_NR_BAD = /(bestell|auftrags|kunden|steuer|ust|artikel|liefer(?:schein)?|sendungs|tracking|telefon|tel\b|konto|referenz|vertrags|mandats|order)/i;
  function ocrNrToken(rest){
    const t=String(rest||"").replace(/^[\s:#.\-–=]+/,"").match(/^([A-Za-z0-9][A-Za-z0-9\-\/._]{2,30})/);
    if(!t) return null; let v=t[1].replace(/[._\-\/]+$/,"");
    if(!/\d/.test(v) || /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v) || v.length<3) return null;
    v=v.replace(/(?<=\d)[oO](?=\d)/g,"0").replace(/(?<=\d)[lI|](?=\d)/g,"1").replace(/(?<=\d)S(?=\d)/g,"5")
       .replace(/^(RE|RG|INV|AR|R)([SOIlB])(?=\d)/,(m,p,c)=>p+({S:"5",O:"0",I:"1",l:"1",B:"8"})[c]);
    return v;
  }
  function ocrInvoiceNr(text){
    const L=ocrClean(text).split("\n").map(x=>x.trim()).filter(Boolean); const cand=[];
    L.forEach((line,i)=>{
      for(const [rx,score] of OCR_NR_KW){
        const m=rx.exec(line); if(!m) continue;
        const before=line.slice(Math.max(0,m.index-14), m.index);
        if(OCR_NR_BAD.test(before+" "+m[0].replace(/rechnung|invoice/ig,""))) continue;
        let v=ocrNrToken(line.slice(m.index+m[0].length));
        if(!v && L[i+1]) v=ocrNrToken(L[i+1]);
        if(v){ cand.push({v, s:score, i}); break; }
      }
      // Muster ohne Schlüsselwort: RE-2026-0042, RE2026123, INV-12345
      const m2=line.match(/(?<![A-Za-z0-9])((?:RE|RG|INV|IN|R)[-‐ ]?\d{2,}(?:[-\/]\d+)*)(?![A-Za-z0-9])/);
      if(m2 && !OCR_NR_BAD.test(line)) cand.push({v:m2[1].replace(/\s/g,"-").replace("‐","-"), s:6, i});
    });
    if(!cand.length) return null;
    const best=cand.reduce((a,b)=>b.s>a.s||(b.s===a.s&&b.i<a.i)?b:a);
    return {nr:best.v, sicher:best.s>=9};
  }
  function ocrExtract(text, known=[], own=[]){ return { betrag:ocrAmount(text), datum:ocrDate(text), satz:ocrSatz(text), lieferant:ocrShop(text, known, own), nr:ocrInvoiceNr(text), teile:teileAusText(text) }; }

  /* ---------- v75: Ersatzteile & Gerätemodelle auf Händlerbelegen ---------- */
  // Gerätemodell in einer Zeile finden, z. B. „Samsung Galaxy A56 5G“, „iPhone 13 Pro Max“, „Xiaomi Redmi Note 12“
  const GER_ZUS = String.raw`(?:\s(?:Pro\s?Max|Pro|Plus|Max|Mini|mini|Ultra|Lite|FE|Edge|Neo|Note|5G|4G|\+|\(\d{4}\)|\d{1,3}[A-Za-z]{0,2}))`;
  const GER_RX = new RegExp(String.raw`(?:Apple\s)?iPhone\s?(?:\d{1,2}|XS|XR|X|SE)${GER_ZUS}{0,3}|(?:Apple\s)?iPad(?:\s(?:Pro|Air|Mini|mini))?${GER_ZUS}{0,3}|(?:Samsung\s)?Galaxy\s(?:[A-Z]\d{1,3}[a-z]?|Note\s?\d{1,2}|Z\s?(?:Flip|Fold)\s?\d)${GER_ZUS}{0,3}|(?:Google\s)?Pixel\s\d{1,2}[a-z]?${GER_ZUS}{0,3}|(?:Xiaomi|Redmi|POCO|Huawei|Honor|OnePlus|Oppo|OPPO|Realme|Motorola|Moto|Nokia|Sony\sXperia|Xperia|Nothing\sPhone|Fairphone)\s[A-Za-z]{0,6}\s?\d{1,3}[A-Za-z]{0,3}${GER_ZUS}{0,3}`, "i");
  const TEIL_RX = /(display|lcd|oled|screen|bildschirm|touch|digitizer|akku|batterie|battery|back\s?cover|backcover|rückseite|rückglas|back\s?glass|gehäuse|rahmen|housing|kamera|camera|linse|lens|ladebuchse|ladeport|charging\s?port|dock|flex|lautsprecher|speaker|hörmuschel|earpiece|mikrofon|taptic|vibration|face\s?id|home\s?button|sim[\s-]?(?:tray|halter)|antenne|platine|board|knopf|button)/i;
  function teilGeraet(bez){
    const t=String(bez||"").replace(/\s+/g," ").trim(); if(!t) return null;
    const m=t.match(GER_RX); const geraet=m?m[0].trim().replace(/\s*\+\s*$/,"+"):"";
    let teil=m ? (t.slice(0,m.index)+" "+t.slice(m.index+m[0].length)) : t;
    teil=teil.replace(/\b(für|for|passend\s+für|kompatibel\s+mit|compatible\s+with)\b\s*$/i,"").replace(/\(\s*\)/g,"").replace(/\s+/g," ").replace(/^[\s,;:\-–/|]+|[\s,;:\-–/|]+$/g,"").trim();
    teil=teil.replace(/\b(für|for)\s*$/i,"").trim();
    if(!teil && !geraet) return null;
    return { teil:(teil||"Ersatzteil").slice(0,70), geraet:geraet.slice(0,50) };
  }
  // Positionszeilen eines OCR-Texts: nur Zeilen mit Ersatzteil-Wort UND Gerätemodell
  function teileAusText(text){
    const out=[];
    for(let line of String(text||"").split("\n")){
      line=line.replace(/\s+/g," ").trim(); if(line.length<6 || !TEIL_RX.test(line) || !GER_RX.test(line)) continue;
      line=line.replace(/^\s*(?:\d{1,3}\s?(?:x|stk\.?|st\.?)?\s+)?(?:[A-Z0-9][A-Z0-9\-_.]{4,}\s+)?/i,"")            // Menge / Artikel-Nr. vorne
               .replace(/(?:\s+\d{1,3}(?:[.,]\d{1,2})?\s?(?:x|stk\.?)?)?(?:\s+-?\d{1,5}[.,]\d{2}\s?(?:€|eur)?){1,3}\s*(?:[A-C]|\d{1,2}\s?%)?\s*$/i,"");   // Preise hinten
      const tg=teilGeraet(line); if(tg && tg.geraet) out.push(tg);
    }
    return teileNorm(out);
  }
  function teileNorm(list){
    const seen=new Set(), out=[];
    for(const x of (Array.isArray(list)?list:[])){
      let teil=String(x?.teil??x?.bez??x?.bezeichnung??"").replace(/\s+/g," ").trim(), geraet=String(x?.geraet??x?.modell??x?.geraetemodell??"").replace(/\s+/g," ").trim();
      if(/^(null|unbekannt|unknown|none|n\/?a|-+)$/i.test(teil)) teil=""; if(/^(null|unbekannt|unknown|none|n\/?a|-+)$/i.test(geraet)) geraet="";
      if(teil && !geraet){ const tg=teilGeraet(teil); if(tg?.geraet){ teil=tg.teil; geraet=tg.geraet; } }
      else if(teil && geraet && teil.toLowerCase().includes(geraet.toLowerCase())) teil=teil.replace(new RegExp(geraet.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i"),"").replace(/\b(für|for)\s*$/i,"").replace(/\s+/g," ").replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g,"").trim()||"Ersatzteil";
      if(!teil && !geraet) continue;
      const k=(teil+"|"+geraet).toLowerCase(); if(seen.has(k)) continue; seen.add(k);
      out.push({ teil:teil.slice(0,70), geraet:geraet.slice(0,50) }); if(out.length>=8) break;
    }
    return out;
  }
  const teilTxt = t => [t.teil, t.geraet].filter(Boolean).join(" ");

  /* ---------- KI-Belegerkennung: Google Gemini (Vision) ---------- */
  // gemini-1.5-flash (abgeschaltet 29.09.2025) und gemini-2.0-flash (abgeschaltet 01.06.2026) gibt es nicht mehr.
  // Die App fragt Google, welche Modelle der Key nutzen darf, und probiert sie der Reihe nach (siehe geminiOrder).
  const geminiKey = () => String(S.firma.geminiApiKey||"").trim();
  // System-Prompt für die Belegerkennung (Regeln). Das Ausgabeformat (JSON) bleibt unverändert.
  function geminiSystem(){
    const own=[S.firma.name, S.firma.ansprechpartner, S.firma.strasse && `${S.firma.strasse}, ${[S.firma.plz,S.firma.ort].filter(Boolean).join(" ")}`].filter(Boolean).join(" · ");
    const known=[...new Set(S.ausgaben.map(a=>a.lieferant).filter(Boolean))].slice(0,40);
    const heute=deDate(today());
    return `Du bist ein präziser Buchhaltungs-Assistent für eine Handy-Reparaturwerkstatt in Deutschland. Du liest Eingangsrechnungen, Kassenbons und Quittungen aus – auch verknitterte, schief fotografierte oder schlecht belichtete.

  AUSGABE (STRIKT)
  - Antworte AUSSCHLIESSLICH mit dem puren JSON-Objekt – kein Markdown, keine Codeblöcke, kein Text davor oder danach.
  - Format: {"haendler": "…", "datum": "DD.MM.YYYY", "rechnungsnr": "…", "brutto": 0.00, "mwst_prozent": 19, "notiz": "…", "kategorie": "…", "teile": [{"teil": "…", "geraet": "…"}]}
  - Grundsatz: Lieber leer als geraten. Ist ein Textfeld nicht sicher erkennbar, gib "" zurück. Ist "brutto" nicht sicher bestimmbar, gib null zurück.

  1. BRUTTO = TATSÄCHLICH GEZAHLTER ENDBETRAG
  - Suche gezielt nach: "Gesamtbetrag", "Gesamtsumme", "Endsumme", "Endbetrag", "Rechnungsbetrag", "Zu zahlen", "Zahlbetrag", "Summe EUR", "Total", "Paid", "Bar", "EC/Girocard/Kartenzahlung".
  - Ignoriere: Zwischensummen, Netto-Beträge, MwSt.-Beträge, Einzelpreise, Rabattzeilen, Pfand, "Gegeben", "Rückgeld", "Wechselgeld", Trinkgeld-Vorschläge.
  - Versandkosten, Rabatte und Skonti sind im Endbetrag bereits verrechnet – nichts doppelt abziehen oder addieren. Nimm stets die unterste, finale Endsumme.
  - Bei Barzahlung ist "Bar 50,00 / Rückgeld 7,10" NICHT der Betrag – der Betrag ist die Summe davor.

  2. ZAHLENFORMAT & OCR-FEHLER
  - Deutsche Schreibweise beachten: "1.234,56" → 1234.56 ; "12,90" → 12.90. Im JSON immer Punkt als Dezimaltrenner, ohne Währungszeichen und ohne Tausenderpunkt.
  - Buchstaben in Beträgen sind Lesefehler: O/o → 0, l/I/| → 1, S → 5, B → 8, Z → 2. Ein Betrag besteht nur aus Ziffern.

  3. MATHEMATISCHE PLAUSIBILITÄT
  - Prüfe immer: Brutto = Netto + MwSt.-Betrag (Rundung ±0,02 €) und MwSt.-Betrag ≈ Netto × Satz (19 % oder 7 %).
  - Bei mehreren Steuersätzen: Brutto = Summe aller Netto-Beträge + Summe aller MwSt.-Beträge.
  - Wenn die Positionen addiert werden können, müssen sie (inkl. Versand, abzgl. Rabatt) den Endbetrag ergeben.
  - Ist eine Ziffer durch Knick, Schatten oder Unschärfe unleserlich, rekonstruiere sie mit diesen Formeln – aber NUR, wenn das Ergebnis eindeutig aufgeht. Geht die Rechnung nicht eindeutig auf, gib "brutto": null zurück.
  - Widersprechen sich Endbetrag und Netto+MwSt., vertraue der Rechnung, die mit den meisten Beträgen auf dem Beleg übereinstimmt.

  4. HÄNDLER = AUSSTELLER (NIE DER EMPFÄNGER)
  - Der Händler ist IMMER das ausstellende Unternehmen bzw. der Shop – meist groß im Kopf/Logo ganz oben, oft wiederholt in der Fußzeile oder Absenderzeile über der Anschrift.
  - Der Käufer/Empfänger ist NIEMALS der Händler. Der Empfänger ist diese Werkstatt bzw. ihr Inhaber: ${own||"(Firmendaten nicht hinterlegt)"}. Diese Namen und Adressen nie als Händler verwenden.
  - Niemals als Händler: Zeilen mit USt-IdNr., Steuernummer, IBAN, BIC, Bank, Handelsregister, Geschäftsführer, Telefon, E-Mail, Web-Adresse, Straße/PLZ, oder Slogans.
  - Bekannte Händler (MobileSentrix, Reichelt, Conrad, Mouser, DigiKey, Hornbach, Bauhaus, OBI, DHL, Deutsche Post, Hermes, DPD …): exakten Markennamen verwenden, ohne Rechtsform-Zusatz wenn der Markenname eindeutig ist.
  - Marktplätze (eBay, Amazon, AliExpress, Kaufland, Otto, Etsy): Ist ein konkreter Verkäufer genannt ("Verkauft von", "Verkäufer", "Sold by", "Store", eigener Briefkopf des Händlers), nimm DIESEN Verkäufer. Nur wenn keiner genannt ist, den Plattformnamen (z. B. "Amazon").${known.length?`
  - Bereits verwendete Händlernamen dieser Werkstatt (bei Übereinstimmung exakt diese Schreibweise nutzen): ${known.join(", ")}.`:""}

  5. RECHNUNGSNUMMER
  - Suche gezielt nach: "Rechnungsnummer", "Rechnungs-Nr.", "Rechnung Nr.", "RE-Nr.", "RE-…", "RG-…", "Beleg-Nr.", "Bon-Nr.", "Invoice No.", "Invoice #", "Inv #", "Receipt #".
  - NICHT verwenden: Kunden-, Bestell-, Auftrags-, Artikel-, Liefer-, Sendungs-, Transaktions- oder Steuernummern.
  - Gibt es keine Rechnungs- oder Belegnummer (z. B. einfacher Supermarkt- oder Tankbon ohne Nummer), gib "" zurück. Erfinde NIEMALS eine Nummer.

  6. DATUM
  - Wähle STRIKT das Rechnungs- bzw. Belegdatum ("Rechnungsdatum", "Belegdatum", "Datum" im Rechnungskopf, Datum auf dem Kassenbon).
  - Nicht verwenden: Bestelldatum, Liefer-/Versanddatum, voraussichtliches Lieferdatum, Fälligkeits-/Zahlungsziel, Leistungszeitraum-Ende, Geburtsdatum, Ablauf-/MHD-Datum, Ausstellungsdatum von Zertifikaten.
  - Gibt es nur ein Erstellungs- oder Druckdatum, nimm dieses.
  - Heute ist der ${heute}. Das Datum darf NIE in der Zukunft liegen. Zweistellige Jahre (z. B. 26) bedeuten 20xx.
  - Format DD.MM.YYYY. Unsicher → "".

  7. MWST, NOTIZ, KATEGORIE
  - mwst_prozent: 19, 7 oder 0 (0 bei Kleinunternehmer-Hinweis § 19 UStG, Privatverkauf, Porto/Briefmarken ohne MwSt.). Bei gemischten Sätzen den Satz mit dem größeren Anteil.
  - notiz: sehr kurze Zusammenfassung auf Deutsch, was gekauft wurde (max. 80 Zeichen, Stichworte mit Komma, Gerätemodelle kurz), z. B. "Display für S22, Lötflussmittel". Keine Preise. Unklar → "".
  - kategorie: genau einer dieser Werte: ${AKAT.map(k=>`"${k}"`).join(", ")}. Handy-/Tablet-Ersatzteile, Akkus, Displays, Gehäuse = "Ersatzteile"; Schraubendreher, Lötstation, Messgeräte = "Werkzeug"; Versand, Porto, Paket = "Porto/Versand"; Lötzinn, Flussmittel, Kleber, Reinigung, Schutzfolien = "Verbrauchsmaterial"; Papier, Drucker, Software, Abos = "Büro & Software".

  8. ERSATZTEILE & GERÄTEMODELLE ("teile")
  - Für jede gekaufte Ersatzteil-Position (Display, Akku, Backcover, Kamera, Ladebuchse, Flexkabel …) ein Objekt: "teil" = Art des Teils inkl. Qualitäts-/Varianten-Angabe wie auf dem Beleg, aber OHNE Gerätemodell, Artikelnummer, Menge und Preis (z. B. "Display (Original)", "Akku", "Backcover Schwarz"); "geraet" = vollständiges Gerätemodell mit Hersteller (z. B. "Samsung Galaxy A56 5G", "Apple iPhone 13 Pro").
  - Beispiel: "Display (Original) Samsung Galaxy A56 5G, 1 Stk, 89,90 €" → {"teil": "Display (Original)", "geraet": "Samsung Galaxy A56 5G"}.
  - Werkzeug, Verbrauchsmaterial, Versand und Rabattzeilen gehören NICHT in "teile". Keine Ersatzteile auf dem Beleg → [].
  - Höchstens 8 Einträge. Gerät nicht erkennbar → "geraet": "".

  Prüfe vor der Antwort still: Ist "brutto" wirklich der Endbetrag und mathematisch plausibel? Ist "haendler" der Aussteller und nicht der Empfänger? Ist "rechnungsnr" wirklich eine Rechnungs-/Belegnummer? Liegt "datum" nicht in der Zukunft?`;
  }
  function geminiPrompt(){
    return `Analysiere diesen Beleg/diese Rechnung nach den Regeln und antworte AUSSCHLIESSLICH mit dem gültigen JSON-Objekt ohne Markdown-Codeblocks: {"haendler": "Name des Verkäufers/Shops", "datum": "DD.MM.YYYY", "rechnungsnr": "Rechnungsnummer", "brutto": 0.00, "mwst_prozent": 19, "notiz": "Kurzbeschreibung der gekauften Artikel", "kategorie": "Ersatzteile", "teile": [{"teil": "Display (Original)", "geraet": "Samsung Galaxy A56 5G"}]}`;
  }

  async function geminiImageData(beleg){
    if(beleg.typ==="application/pdf") return { mime_type:"application/pdf", data:beleg.data.split(",")[1] };
    const src=OCR_SRC.get(beleg);
    if(src){ try{ const url=URL.createObjectURL(src); try{
        const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url; });
        const sc=Math.min(1, 2048/Math.max(img.naturalWidth,img.naturalHeight)), c=document.createElement("canvas");
        c.width=Math.round(img.naturalWidth*sc); c.height=Math.round(img.naturalHeight*sc);
        const g=c.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
        try{ return { mime_type:"image/jpeg", data:c.toDataURL("image/jpeg",.85).split(",")[1] }; } finally { canvasFrei(c); }
      } finally { URL.revokeObjectURL(url); } }catch(e){} }
    return { mime_type:"image/jpeg", data:beleg.data.split(",")[1] };
  }
  class GeminiError extends Error{ constructor(code, msg){ super(msg); this.code=code; } }
  const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
  const GEMINI_MSG = {
    offline:"Keine Internetverbindung – das Gerät ist offline",
    net:"Netzwerkfehler – Google ist nicht erreichbar (Verbindung, VPN, Werbeblocker oder iCloud Privat-Relay prüfen)",
    key:"Ungültiger API-Key – bitte in Google AI Studio prüfen und neu einfügen",
    disabled:"Die Gemini API ist für dieses Google-Projekt nicht aktiviert",
    region:"Gemini ist für dieses Konto bzw. diese Region nicht freigeschaltet",
    quota:"Kontingent erschöpft (kostenloses Limit pro Minute/Tag) – später nochmal versuchen",
    busy:"Google-Server gerade überlastet – bitte gleich nochmal versuchen",
    timeout:"Zeitüberschreitung – Google hat nicht rechtzeitig geantwortet",
    model:"Modell nicht verfügbar",
    big:"Datei zu groß für die KI",
    parse:"Antwort der KI nicht lesbar",
    nokey:"Kein API-Key hinterlegt",
    proxy:"Für diesen Anbieter wird der WerkDoc-Vermittler benötigt (Cloud-Anmeldung + Edge Function „beleg-ki“)",
    noproxy:"WerkDoc-Vermittler „beleg-ki“ ist in Supabase noch nicht eingerichtet",
    fail:"Unbekannter Fehler"
  };
  const gemMsg = e => e?.serverMsg || GEMINI_MSG[e?.code] || e?.message || GEMINI_MSG.fail;
  const GEM_GLOBAL = ["key","disabled","region","offline","big","nokey"];   // betrifft alle Modelle → nicht weiter probieren
  function gemErr(status, err){
    const msg=err?.error?.message||"", st=err?.error?.status||"", reason=JSON.stringify(err?.error?.details||"");
    const all=msg+" "+st+" "+reason;
    if(/API_KEY_INVALID|API key not valid|API key expired|API_KEY_/i.test(all)) return new GeminiError("key", msg);
    if(/SERVICE_DISABLED|has not been used in project|is disabled/i.test(all)) return new GeminiError("disabled", msg);
    if(/location is not supported|not available in your country|FAILED_PRECONDITION/i.test(all)) return new GeminiError("region", msg);
    if(status===401 || status===403 || st==="PERMISSION_DENIED" || st==="UNAUTHENTICATED") return new GeminiError("key", msg);
    if(status===429 || st==="RESOURCE_EXHAUSTED") return new GeminiError("quota", msg);
    if(status===404 || st==="NOT_FOUND" || /is not found|not supported for generateContent/i.test(msg)) return new GeminiError("model", msg);
    if(status===400 && /thinking/i.test(msg)) return new GeminiError("thinking", msg);
    if(status===413 || /too large|exceeds the maximum|payload size/i.test(msg)) return new GeminiError("big", msg);
    if(status>=500 || st==="UNAVAILABLE" || st==="INTERNAL" || st==="DEADLINE_EXCEEDED") return new GeminiError("busy", `HTTP ${status} ${msg}`.trim());
    return new GeminiError("fail", `HTTP ${status}${msg?": "+msg:""}`);
  }
  async function gemFetch(url, opts, ms){
    if(navigator.onLine===false) throw new GeminiError("offline","offline");
    const ctl=new AbortController(), t=setTimeout(()=>ctl.abort(), ms);
    try{ return await fetch(url, {...opts, signal:ctl.signal, cache:"no-store"}); }
    catch(e){ if(e.name==="AbortError") throw new GeminiError("timeout", `keine Antwort nach ${Math.round(ms/1000)} s`);
      throw new GeminiError(navigator.onLine===false?"offline":"net", e.message||"Load failed"); }
    finally{ clearTimeout(t); }
  }
  // Welche Modelle darf dieser Key nutzen? (einmal pro halbe Stunde abfragen)
  let GEM_LIST=null;
  async function geminiListModels(key, ms=12000){
    if(GEM_LIST && GEM_LIST.key===key && Date.now()-GEM_LIST.at<30*60e3) return GEM_LIST.models;
    const res=await gemFetch(`${GEMINI_BASE}/models?pageSize=1000&key=${encodeURIComponent(key)}`, {}, ms);
    if(!res.ok) throw gemErr(res.status, await res.json().catch(()=>({})));
    const data=await res.json().catch(()=>({}));
    const models=(data.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes("generateContent")).map(m=>String(m.name).replace(/^models\//,""));
    GEM_LIST={key, at:Date.now(), models}; return models;
  }
  const gemVer = n => { const m=String(n).match(/gemini-(\d+(?:\.\d+)?)/); return m?+m[1]:0; };
  const gemUsable = n => /flash/i.test(n) && !/(image|tts|audio|live|embedding|exp|thinking|computer|robotics|native|learnlm)/i.test(n);
  function gemGood(){ try{ return localStorage.getItem("rm-gem-good")||""; }catch(e){ return ""; } }
  function setGemGood(m){ try{ localStorage.setItem("rm-gem-good", m); }catch(e){} }
  // Reihenfolge: eigenes Modell → zuletzt erfolgreiches → „latest“-Alias → neueste stabile Flash-Modelle → Flash-Lite
  function geminiOrder(avail, wanted=String(S.firma.geminiModel||"").trim()){
    const has = n => !avail.length || avail.includes(n);
    const stable=avail.filter(n=>gemUsable(n) && !/preview|lite|-\d{3}$/i.test(n) && !/latest/.test(n)).sort((a,b)=>gemVer(b)-gemVer(a));
    const lite=avail.filter(n=>gemUsable(n) && /lite/i.test(n) && !/preview|-\d{3}$/i.test(n) && !/latest/.test(n)).sort((a,b)=>gemVer(b)-gemVer(a));
    const order=[wanted, gemGood(), "gemini-flash-latest", ...stable.slice(0,2), "gemini-2.5-flash", "gemini-flash-lite-latest", ...lite.slice(0,1)];
    const out=[]; for(const m of order) if(m && !out.includes(m) && (m===wanted || has(m))) out.push(m);
    return out.slice(0,5);
  }
  function gemBody(parts, json, model, thinking, system, sysField){
    const body={ contents:[{role:"user", parts: system && !sysField ? [{text:system}, ...parts] : parts}], generationConfig:{ temperature:0 } };
    if(system && sysField) body.systemInstruction={ parts:[{text:system}] };
    if(json) Object.assign(body.generationConfig, { responseMimeType:"application/json", responseSchema:{ type:"OBJECT", properties:{
      haendler:{type:"STRING", nullable:true}, datum:{type:"STRING", nullable:true}, rechnungsnr:{type:"STRING", nullable:true},
      brutto:{type:"NUMBER", nullable:true}, mwst_prozent:{type:"NUMBER", nullable:true},
      notiz:{type:"STRING", nullable:true}, kategorie:{type:"STRING", nullable:true, enum:AKAT},
      teile:{type:"ARRAY", nullable:true, items:{type:"OBJECT", properties:{ teil:{type:"STRING", nullable:true}, geraet:{type:"STRING", nullable:true} }}} } } });
    // Schneller antworten: Denkphase klein halten (wird bei Ablehnung automatisch weggelassen)
    // Belege: etwas Denkzeit für die Plausibilitäts-Rechnung; Verbindungstest: so schnell wie möglich
    if(thinking){ if(/2\.5-flash/.test(model)) body.generationConfig.thinkingConfig={thinkingBudget: system ? 1024 : 0};
      else if(/latest|gemini-[3-9]/.test(model)) body.generationConfig.thinkingConfig={thinkingLevel:"low"}; }
    return body;
  }
  async function geminiCall(parts, {json=true, timeout=45000, key=geminiKey(), models=null, total=100000, onModel=null, system=""}={}){
    if(!key) throw new GeminiError("nokey","Kein API-Key");
    if(!models){
      let avail=[];
      try{ avail=await geminiListModels(key); }
      catch(e){ if(GEM_GLOBAL.includes(e.code)) throw e; }   // Liste nicht abrufbar (z. B. kurz Netz weg) → mit Standardliste weiter
      models=geminiOrder(avail);
    }
    const tried=[], start=Date.now();
    for(const [n, model] of models.entries()){
      const left=total-(Date.now()-start); if(left<5000) break;
      const ms=Math.min(n===0?timeout:Math.min(timeout,30000), left);
      onModel?.(model, n);
      const t0=Date.now(), url=`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      try{
        let thinking=true, sysField=true, res;
        for(;;){
          res=await gemFetch(url, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(gemBody(parts, json, model, thinking, system, sysField)) }, ms);
          if(res.ok) break;
          const e=gemErr(res.status, await res.json().catch(()=>({})));
          if(system && sysField && res.status===400 && /system_?instruction|systemInstruction|developer instruction/i.test(e.message)){ sysField=false; continue; }
          if(e.code==="thinking" && thinking){ thinking=false; continue; }
          if(res.status===400 && thinking && /thinking|Unknown name|Invalid JSON payload/i.test(e.message)){ thinking=false; continue; }
          throw e;
        }
        const data=await res.json().catch(()=>null);
        const text=(data?.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join("").trim();
        if(!text) throw new GeminiError("parse", data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || "leere Antwort");
        setGemGood(model);
        return {text, model, ms:Date.now()-t0, tried};
      }catch(e){
        if(!(e instanceof GeminiError)) e=new GeminiError("fail", e.message);
        tried.push({model, code:e.code, msg:e.message, ms:Date.now()-t0});
        if(GEM_GLOBAL.includes(e.code)) { e.tried=tried; throw e; }
        if(gemGood()===model) setGemGood("");
      }
    }
    const last=tried[tried.length-1]||{code:"model", msg:"Kein Modell erreichbar"};
    // Wenn alle Modelle am selben Problem scheitern, genau das melden
    const codes=[...new Set(tried.map(t=>t.code))];
    const e=new GeminiError(codes.length===1?codes[0]:last.code, last.msg); e.tried=tried; throw e;
  }
  function geminiParse(text){
    let t=String(text||"").replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,"").trim();
    const a=t.indexOf("{"), b=t.lastIndexOf("}"); if(a<0||b<a) throw new GeminiError("parse","kein JSON");
    let o; try{ o=JSON.parse(t.slice(a,b+1)); }catch(e){ throw new GeminiError("parse", e.message); }
    const str=v=> (v==null || /^(null|unbekannt|unknown|keine?|none|n\/?a|n\.a\.|-+|–|\?+)$/i.test(String(v).trim())) ? "" : String(v).trim();
    // Datum: DD.MM.YYYY, D.M.YY oder YYYY-MM-DD
    let iso=null; const ds=str(o.datum); let m;
    if((m=ds.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{2,4})$/))){ let y=+m[3]; if(y<100) y+=2000; iso=`${y}-${pad(+m[2])}-${pad(+m[1])}`; }
    else if((m=ds.match(/^(\d{4})-(\d{2})-(\d{2})/))) iso=`${m[1]}-${m[2]}-${m[3]}`;
    if(iso){ const d=new Date(iso+"T12:00"); if(isNaN(d) || isoDay(d)!==iso || d>new Date(Date.now()+2*864e5)) iso=null; }
    let br = typeof o.brutto==="number" ? o.brutto : (str(o.brutto) ? parseNum(str(o.brutto).replace(/[^\d,.\-]/g,"")) : NaN);
    br = isFinite(br) && br>0 ? r2(br) : null;
    let p = o.mwst_prozent==null || o.mwst_prozent==="" ? null : parseFloat(String(o.mwst_prozent).replace(",","."));
    if(p!=null && isFinite(p)) p=[19,7,0].reduce((a,b)=>Math.abs(b-p)<Math.abs(a-p)?b:a); else p=null;
    let h=str(o.haendler); if(h && OCR_META.test(h)) h="";
    const nr=str(o.rechnungsnr).replace(/^(nr\.?|no\.?|#)\s*/i,"");
    let notiz=str(o.notiz).replace(/\s+/g," "); if(notiz.length>120) notiz=notiz.slice(0,117).replace(/[,\s]+\S*$/,"")+" …";
    const kat=geminiKat(str(o.kategorie));
    let teile=teileNorm(o.teile); if(!teile.length && notiz) teile=teileNorm(notiz.split(/\s*[,;]\s*/).map(z=>teilGeraet(z)).filter(z=>z?.geraet && TEIL_RX.test(z.teil)));
    return { betrag: br!=null?{v:br, sicher:true}:null, datum: iso?{iso, sicher:true}:null, lieferant: h?{name:h.slice(0,60), sicher:true, quelle:"ki"}:null,
             nr: nr?{nr:nr.slice(0,40), sicher:true}:null, satz:p, notiz: notiz||null, kategorie: kat, teile };
  }
  const KAT_SYN = {"versand":"Porto/Versand","versandkosten":"Porto/Versand","porto":"Porto/Versand","paket":"Porto/Versand","büromaterial":"Büro & Software","buero":"Büro & Software","büro":"Büro & Software","software":"Büro & Software","material":"Verbrauchsmaterial","verbrauch":"Verbrauchsmaterial","teile":"Ersatzteile","ersatzteil":"Ersatzteile","werkzeuge":"Werkzeug","miete":"Miete & Nebenkosten","auto":"Fahrzeug","kfz":"Fahrzeug","tanken":"Fahrzeug","marketing":"Werbung","werbung":"Werbung"};
  function geminiKat(v){ if(!v) return null; const l=v.toLowerCase().trim();
    const exact=AKAT.find(k=>k.toLowerCase()===l); if(exact) return exact;
    for(const [w,k] of Object.entries(KAT_SYN)) if(l.includes(w)) return k;
    return AKAT.find(k=>l.includes(k.toLowerCase().split(/[ /&]/)[0])) || null; }
  async function geminiBeleg(beleg, onModel){
    if(beleg.typ==="application/pdf" && beleg.data.length > 19*1024*1024) throw new GeminiError("big","PDF zu groß");
    const r=await geminiCall([{text:geminiPrompt()}, {inline_data:await geminiImageData(beleg)}], {onModel, system:geminiSystem()});
    return { ...geminiParse(r.text), model:r.model, ms:r.ms, tried:r.tried, raw:r.text };
  }
  // Verbindungstest Schritt für Schritt: Internet → Key & Modellliste → Antwort eines Modells
  async function geminiDiagnose(key, model, step){
    key=String(key||"").trim(); model=String(model||"").trim();
    const out={ok:false, steps:[]}; const add=(ok,t,d="")=>{ out.steps.push({ok,t,d}); step?.(out.steps); };
    if(!key){ add(false,"API-Key", GEMINI_MSG.nokey); return out; }
    if(navigator.onLine===false){ add(false,"Internet", GEMINI_MSG.offline); return out; }
    add(true,"Internet","verbunden");
    let avail=[]; const t0=Date.now();
    try{ GEM_LIST=null; avail=await geminiListModels(key, 15000); add(true,"Google & API-Key", `gültig · ${avail.filter(gemUsable).length} Flash-Modelle · ${((Date.now()-t0)/1000).toFixed(1).replace(".",",")} s`); }
    catch(e){ add(false,"Google & API-Key", gemMsg(e)+(e.message&&!GEMINI_MSG[e.message]?` (${e.message.slice(0,90)})`:"")); return out; }
    out.models=avail.filter(gemUsable);
    if(model && !avail.includes(model)) add(false,"Eingetragenes Modell", `„${model}“ gibt es für diesen Key nicht – wird übersprungen`);
    const order=geminiOrder(avail, model && avail.includes(model) ? model : "");
    try{ const r=await geminiCall([{text:"Antworte nur mit dem Wort OK."}], {json:false, timeout:25000, total:60000, key, models:order});
      for(const t of r.tried) add(false, t.model, gemMsg(t));
      add(true, r.model, `antwortet · ${(r.ms/1000).toFixed(1).replace(".",",")} s`); out.ok=true; out.model=r.model; }
    catch(e){ for(const t of (e.tried||[])) add(false, t.model, gemMsg(t)); if(!(e.tried||[]).length) add(false,"Modell", gemMsg(e)); }
    return out;
  }

  /* ---------- Ausgaben & Beleg-Scan (Eingangsrechnungen) ---------- */
  const AKAT = ["Ersatzteile","Werkzeug","Porto/Versand","Verbrauchsmaterial","Büro & Software","Miete & Nebenkosten","Fahrzeug","Werbung","Sonstiges"];
  const AKAT_C = {"Ersatzteile":"#29aae1","Werkzeug":"#e8912d","Porto/Versand":"#8b6fd6","Verbrauchsmaterial":"#2fa36b","Büro & Software":"#4a6fa5","Miete & Nebenkosten":"#c4507a","Fahrzeug":"#7a8a99","Werbung":"#d6b12f","Sonstiges":"#98a2ad"};
  const SAETZE = [19,7,0];
  const DB_IMG_MAX = 240000;   // Zeichen – passt sicher in ein Datenbank-Dokument
  const aCalc = x => { const b=r2(+x.brutto||0), p=+x.satz||0; const n=p?r2(b/(1+p/100)):b; return {brutto:b, netto:n, vst:r2(b-n), p}; };
  const ausIn = pre => S.ausgaben.filter(x=>(x.datum||"").startsWith(pre)).sort((a,b)=>(b.datum||"").localeCompare(a.datum||"") || (b.created||"").localeCompare(a.created||""));
  const monthLabel = ym => MONTHS[+ym.slice(5,7)-1]+" "+ym.slice(0,4);
  const kbTxt = n => n>1048576 ? (n/1048576).toFixed(1).replace(".",",")+" MB" : Math.max(1,Math.round(n/1024))+" KB";

  /* Bildspeicher: IndexedDB auf dem Gerät + (wenn angemeldet) Kopie im Konto */
  const BILD = {
    _p:null,
    open(){ if(this._p) return this._p; this._p=new Promise(res=>{ try{ const r=indexedDB.open("rm-belege",1); r.onupgradeneeded=()=>r.result.createObjectStore("b"); r.onsuccess=()=>res(r.result); r.onerror=()=>res(null); }catch(e){ res(null); } }); return this._p; },
    async tx(mode, fn){ const db=await this.open(); if(!db) return null; return new Promise(res=>{ try{ const t=db.transaction("b",mode); const rq=fn(t.objectStore("b")); t.oncomplete=()=>res(rq?.result ?? null); t.onerror=t.onabort=()=>{ speicherVoll(t.error); res(null); }; }catch(e){ speicherVoll(e); res(null); } }); },
    cache:new Map(),
    async put(id, rec){ this.cache.set(id,rec); await this.tx("readwrite", s=>s.put(rec,id)); cloudQueue("beleg", id, {typ:rec.typ, data:rec.data, name:rec.name, size:rec.size});
      if(mode==="db" && dbRefs?.bilder && rec.data.length<=DB_IMG_MAX){ try{ await dbRefs.bilder.doc(id).set(rec); return true; }catch(e){ return false; } } return mode!=="db"; },
    async get(id){ if(this.cache.has(id)) return this.cache.get(id);
      let rec=await this.tx("readonly", s=>s.get(id));
      if(!rec && mode==="db" && dbRefs?.bilder){ try{ const s=await dbRefs.bilder.doc(id).get(); if(s.exists){ rec=s.data(); this.tx("readwrite", st=>st.put(rec,id)); } }catch(e){} }
      if(!rec && cloudOn()){ rec=await cloudBeleg(id); if(rec) this.tx("readwrite", st=>st.put(rec,id)); }
      if(rec) this.cache.set(id,rec); return rec||null; },
    async del(id){ this.cache.delete(id); await this.tx("readwrite", s=>s.delete(id)); cloudQueue("beleg", id, null, true); if(mode==="db" && dbRefs?.bilder){ try{ await dbRefs.bilder.doc(id).delete(); }catch(e){} } }
  };

  async function compressImage(file){
    const url=URL.createObjectURL(file);
    try{
      const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url; });
      const c=document.createElement("canvas"), g=c.getContext("2d"); let max=1600, q=.82, out="";
      for(let k=0;k<8;k++){
        const sc=Math.min(1, max/Math.max(img.naturalWidth,img.naturalHeight));
        c.width=Math.round(img.naturalWidth*sc); c.height=Math.round(img.naturalHeight*sc);
        g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
        out=c.toDataURL("image/jpeg",q); if(out.length<=DB_IMG_MAX-2000) break;
        if(q>.56) q-=.1; else max=Math.round(max*.8);
      }
      canvasFrei(c);   // v76: Bitmap sofort freigeben (Mehrfach-Import: sonst stapeln sich große Canvases)
      return out;
    } finally { URL.revokeObjectURL(url); }
  }
  const readDataUrl = file => new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file); });
  async function fileToBeleg(file){
    if(!file) return null;
    const isPdf = file.type==="application/pdf" || /\.pdf$/i.test(file.name||"");
    if(isPdf){ if(file.size>15*1048576){ toast("PDF ist zu groß (max. 15 MB)"); return null; } return { typ:"application/pdf", data:await readDataUrl(file), name:file.name||"Beleg.pdf", size:file.size }; }
    if(!/^image\//.test(file.type||"") && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name||"")){ toast("Bitte ein Foto oder eine PDF wählen"); return null; }
    try{ const data=await compressImage(file); const b={ typ:"image/jpeg", data, name:(file.name||"Beleg").replace(/\.\w+$/,"")+".jpg", size:Math.round(data.length*.75) }; OCR_SRC.set(b, file); return b; }
    catch(e){ toast("Dieses Bildformat kann nicht gelesen werden"); return null; }
  }

  let belegCb=null;
  function belegInputs(){
    if($("#belegCam")) return;
    document.body.insertAdjacentHTML("beforeend", `<input type="file" id="belegCam" accept="image/*" capture="environment" hidden><input type="file" id="belegFile" accept="image/*,application/pdf,.pdf" hidden>`);
    for(const id of ["belegCam","belegFile"]) $("#"+id).onchange = async e => { const f=e.target.files?.[0]; e.target.value=""; if(!f || !belegCb) return; const cb=belegCb; belegCb=null;
      const b=await fileToBeleg(f); if(b) cb(b); };
  }
  function pickBeleg(cb, withoutOpt){
    belegInputs();
    const opts=[{label:"Foto aufnehmen", sub:"Kamera öffnen und Beleg abfotografieren", k:"cam"},{label:"Foto oder PDF auswählen", sub:"Aus Fotos, Dateien oder iCloud Drive", k:"file"}];
    if(withoutOpt) opts.push({label:"Mehrere Belege auf einmal", sub:"Fotos oder PDFs auswählen – werden nacheinander ausgelesen", k:"multi"},{label:"Ohne Beleg erfassen", sub:"Nur Betrag und Lieferant eintragen", k:"none"});
    openPicker("Beleg erfassen", opts, o => { if(o.k==="none") return cb(null); if(o.k==="multi") return pickMulti(); belegCb=cb; $(o.k==="cam"?"#belegCam":"#belegFile").click(); });
  }
  const newAusgabe = (auftragId="") => pickBeleg(b => openAusgabe(null, {beleg:b, auftragId}), true);

  function belegPreviewHtml(b){
    if(!b) return `<button type="button" class="bslot" id="aAdd">${ico.cam}<b>Beleg fotografieren oder hochladen</b><small>Foto oder PDF – optional</small></button>`;
    const pdf=b.typ==="application/pdf";
    return `<div class="bprev${pdf?" pdf":""}">${pdf?`<div class="bpdf">${ico.doc}<b>${esc(b.name||"Beleg.pdf")}</b><small>PDF · ${kbTxt(b.size||b.data.length*.75)}</small></div>`:`<img src="${b.data}" alt="Beleg-Foto" id="aImg">`}
      <div class="bact"><button type="button" class="btn ghost sm" id="aOpen">${ico.preview} Ansehen</button><button type="button" class="btn ghost sm" id="aRep">${ico.cam} Ersetzen</button><button type="button" class="btn ghost sm" id="aDelB">Entfernen</button></div></div>`;
  }
  /* Beleg im Vollbild: Fotos mit Zoom, PDFs als echte Seiten (pdf.js) – optional mit Eingabefeldern unten */
  async function pdfDoc(dataUrl){
    await withTimeout(loadScript(OCR_CDN.pdf), 30000, "PDF-Anzeige lädt nicht");
    const pdfjs=window.pdfjsLib; pdfjs.GlobalWorkerOptions.workerSrc=OCR_CDN.pdfWorker;
    return pdfjs.getDocument({data:dataUrlBytes(dataUrl)}).promise;
  }
  async function pdfThumb(dataUrl, w=120){
    const doc=await pdfDoc(dataUrl); let c=null;
    try{
      const pg=await doc.getPage(1), v1=pg.getViewport({scale:1}), vp=pg.getViewport({scale:w*2/v1.width});
      c=document.createElement("canvas"); c.width=vp.width; c.height=vp.height; const g=c.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height);
      await pg.render({canvasContext:g, viewport:vp}).promise; return c.toDataURL("image/jpeg",.8);
    } finally { if(c) canvasFrei(c); doc.destroy().catch(()=>{}); }   // v76: pdf.js-Worker beenden
  }
  function showBeleg(b, opts={}){
    if(!b) return;
    const pdf=b.typ==="application/pdf", ov=document.createElement("div"); ov.className="bfull"; let zoom=1, u=null;
    if(pdf) u=URL.createObjectURL(dataUrlBlob(b.data));
    const f=opts.fields;
    ov.innerHTML=`<div class="bfbar"><b>${esc(opts.title||b.name||"Beleg")}</b>
        <button class="bfz" data-z="-1" aria-label="Verkleinern">−</button><button class="bfz" data-z="1" aria-label="Vergrößern">+</button>
        ${pdf?`<a class="bfz txt" href="${u}" target="_blank" rel="noopener" download="${esc(b.name||"Beleg.pdf")}" aria-label="In anderer App öffnen">${ico.dl}</a>`:""}
        <button class="btn ghost sm" data-x>Fertig</button></div>
      <div class="bfimg" id="bfBody"><div class="bfpages" id="bfPages">${pdf?`<div class="bfload"><span class="ocrspin"></span> PDF wird geladen …</div>`:`<img src="${b.data}" alt="Beleg">`}</div></div>
      ${f?`<div class="bfedit"><label><span>Brutto €</span><input data-q="brutto" inputmode="decimal" placeholder="0,00" value="${f.brutto>0?f.brutto.toFixed(2).replace(".",","):""}"></label>
        <label><span>Datum</span><input data-q="datum" type="date" value="${esc(f.datum||"")}"></label>
        <label class="wide"><span>Händler</span><input data-q="lieferant" placeholder="Händler / Lieferant" value="${esc(f.lieferant||"")}"></label>
        <label class="wide"><span>Notiz</span><input data-q="notiz" placeholder="z. B. Display S22" value="${esc(f.notiz||"")}"></label></div>`:""}`;
    const pages=$("#bfPages", ov);
    const setZoom=z=>{ zoom=Math.max(1, Math.min(4, z)); pages.style.width=(zoom*100)+"%"; ov.classList.toggle("zoomed", zoom>1); };
    const close=()=>{ if(u) setTimeout(()=>URL.revokeObjectURL(u),1000); $$("canvas", ov).forEach(canvasFrei); ov.remove(); document.removeEventListener("keydown", esc_); opts.onClose?.(); };
    const esc_=e=>{ if(e.key==="Escape") close(); };
    ov.onclick=e=>{ if(e.target.closest("[data-x]")) return close(); const z=e.target.closest("[data-z]"); if(z) setZoom(zoom*(+z.dataset.z>0?1.5:1/1.5)); };
    $$("img", pages).forEach(im=>im.ondblclick=()=>setZoom(zoom>1?1:2));
    if(f) ov.addEventListener("input", e=>{ const q=e.target.dataset.q; if(!q) return; opts.onEdit?.(q, q==="brutto" ? r2(parseNum(e.target.value)||0) : e.target.value.trim()); });
    document.addEventListener("keydown", esc_);
    document.body.appendChild(ov);
    if(f && opts.focus) setTimeout(()=>{ const el=$(`[data-q="${opts.focus}"]`, ov); if(el && !el.value) el.focus({preventScroll:true}); }, 350);
    if(pdf){
      (async()=>{
        let doc=null;
        try{ doc=await pdfDoc(b.data); if(!ov.isConnected) return; pages.innerHTML="";
          const n=Math.min(doc.numPages, 12), w=Math.min(1600, (ov.clientWidth||400)*(window.devicePixelRatio||2)*1.5);
          for(let p=1;p<=n;p++){ const pg=await doc.getPage(p), v1=pg.getViewport({scale:1}), vp=pg.getViewport({scale:w/v1.width});
            const c=document.createElement("canvas"); c.width=vp.width; c.height=vp.height; c.className="bfpage";
            const g=c.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height); pages.appendChild(c);
            await pg.render({canvasContext:g, viewport:vp}).promise; if(!ov.isConnected) return; }
          if(doc.numPages>n) pages.insertAdjacentHTML("beforeend", `<div class="bfload">… ${doc.numPages-n} weitere Seiten – über ${ico.dl} öffnen</div>`);
        }catch(e){ if(ov.isConnected) pages.innerHTML=`<iframe src="${u}" title="Beleg"></iframe>`; }
        finally{ doc?.destroy().catch(()=>{}); }   // v76: pdf.js-Dokument + Worker freigeben (Seiten sind schon gezeichnet)
      })();
    }
  }

  function dataUrlBlob(d){ const [h,b64]=d.split(","); const typ=(h.match(/data:([^;]+)/)||[])[1]||"application/octet-stream"; const bin=atob(b64); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); return new Blob([u],{type:typ}); }

  function openAusgabe(id, opt={}){
    const x = id ? S.ausgaben.find(a=>a.id===id) : null;
    const lastKat = S.ausgaben.slice().sort((a,b)=>(b.created||"").localeCompare(a.created||""))[0]?.kategorie;
    const d = x ? {...x} : { id:uid(), datum:today(), lieferant:"", belegNr:"", brutto:"", satz:19, kategorie:lastKat||"Ersatzteile", auftragId:opt.auftragId||"", notiz:"", created:nowStamp() };
    let beleg = opt.beleg!==undefined ? opt.beleg : null, belegChanged = opt.beleg!==undefined;
    const lief=[...new Set(S.ausgaben.map(a=>a.lieferant).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"de"));
    const jobs=[...S.auftraege].sort((a,b)=>(b.created||"").localeCompare(a.created||""));
    const jOpts=jobs.map(a=>`<option value="${a.id}" ${d.auftragId===a.id?"selected":""}>#${esc(a.nr)} · ${esc(a.geraet||"Gerät")}${a.kundeId?" · "+esc(kName(a.kundeId)):""}</option>`).join("");
    openSheet(x?"Ausgabe":"Neue Ausgabe", `
      <div id="aPrev">${belegPreviewHtml(beleg)}</div>
      <div class="ocrbar" id="aOcr" hidden aria-live="polite"></div>
      <div class="dupwarn" id="aDup" hidden role="alert"></div>
      <div class="group"><span class="glabel">Beleg</span><div class="box">
        <div class="field"><label for="aLief">Lieferant / Händler</label><input id="aLief" list="aLiefList" placeholder="z. B. Mobilesentrix" value="${esc(d.lieferant)}" autocomplete="off"></div>
        <datalist id="aLiefList">${lief.map(l=>`<option value="${esc(l)}">`).join("")}</datalist>
        <div class="field"><label for="aDatum">Datum</label><input id="aDatum" type="date" value="${d.datum}"></div>
        <div class="field"><label for="aNr">Rechnungs-Nr.</label><input id="aNr" class="mono" placeholder="optional" value="${esc(d.belegNr)}"></div>
        <div class="field"><label for="aBrutto">Bruttobetrag €</label><input id="aBrutto" class="num" inputmode="decimal" placeholder="0,00" value="${d.brutto!==""?numIn(d.brutto):""}"></div>
      </div></div>
      <div class="group"><span class="glabel">MwSt.-Satz auf dem Beleg</span>
        <div class="seg" id="aSatz">${SAETZE.map(p=>`<button type="button" data-satz="${p}" aria-pressed="${+d.satz===p}">${p} %</button>`).join("")}</div>
        <div class="asplit" id="aSplit"></div></div>
      <div class="group"><span class="glabel">Zuordnung</span><div class="box">
        <div class="field"><label for="aKat">Kategorie</label><select id="aKat">${AKAT.map(k=>`<option ${d.kategorie===k?"selected":""}>${k}</option>`).join("")}</select></div>
        <div class="field"><label for="aJob">Auftrag</label><select id="aJob"><option value="">Kein Auftrag</option>${jOpts}</select></div>
        <div class="field stack"><label for="aNotiz">Notiz</label><input id="aNotiz" placeholder="optional, z. B. Display für Kundengerät" value="${esc(d.notiz)}"></div>
      </div>
      <p class="help">Mit einem Auftrag verknüpft, erscheinen die Kosten im Auftrag unter „Material &amp; Einkäufe“.</p></div>
      <div class="group"><span class="glabel">Ersatzteile &amp; Geräte auf dem Beleg</span><div class="box" id="aTeile"></div>
        <button type="button" class="btn ghost sm" id="aTeilAdd" style="align-self:flex-start;margin-top:8px">${ico.plus} Ersatzteil</button>
        <button type="button" class="btn accent wide" id="aToRe" style="margin-top:10px">→ Kundenrechnung</button>
        <p class="help" id="aToReHelp">Legt einen Rechnungs-Entwurf <b>ohne Nummer</b> mit Ersatzteil und Gerät an. Du trägst nur noch Kunde und Verkaufspreis ein – die Rechnungsnummer kommt erst beim „Erstellen“.</p></div>
      ${x?`<button class="btn danger" id="aDel">Ausgabe löschen</button><div id="delConfirm"></div>`:""}`,
      () => doSave()!==false, x?"Sichern":"Speichern");
    function doSave(){
        const brutto=parseNum(val("aBrutto")), lieferant=val("aLief");
        dupCheck(); if(dupHit && !dupOk){ const b=$("#aDup"); b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake"); b.scrollIntoView({block:"center", behavior:"smooth"});
          toast("Möglicherweise doppelt – bitte bestätigen oder abbrechen"); return false; }
        if(!lieferant){ toast("Bitte Lieferant / Händler eintragen"); $("#aLief").focus(); return false; }
        if(!(brutto>0)){ toast("Bitte den Bruttobetrag eintragen"); $("#aBrutto").focus(); return false; }
        const o={...d, lieferant, belegNr:val("aNr"), datum:val("aDatum")||today(), brutto:r2(brutto), satz:+d.satz, kategorie:val("aKat"), auftragId:val("aJob"), notiz:val("aNotiz"), teile:readTeile()};
        if(!o.teile.length) delete o.teile;
        const cur=S.ausgaben.find(a=>a.id===o.id); if(cur?.rechnungId) o.rechnungId=cur.rechnungId;
        if(beleg && ocrText) o.ocrText=ocrText; else if(!beleg) delete o.ocrText;
        if(belegChanged){
          if(beleg){ o.bild=true; o.bildTyp=beleg.typ; o.bildName=beleg.name; o.bildLokal = mode==="db" && beleg.data.length>DB_IMG_MAX; }
          else { o.bild=false; delete o.bildTyp; delete o.bildName; delete o.bildLokal; }
        }
        save("ausgaben", o);
        if(belegChanged){ if(beleg) BILD.put(o.id, beleg).then(ok=>{ if(!ok && mode==="db") toast("Beleg nur auf diesem Gerät gespeichert"); }); else if(x?.bild) BILD.del(o.id); }
        UI.ausMonth=o.datum.slice(0,7);
        toast(x?"Ausgabe gespeichert":`Ausgabe erfasst: ${eur(o.brutto)}`);
        return o;
    }
    // Ersatzteile & Geräte (aus KI/OCR oder von Hand)
    let teile=(d.teile||[]).map(t=>({...t}));
    const teilRow=(t,i)=>`<div class="field stack" data-ti="${i}" style="gap:6px"><label style="display:flex;justify-content:space-between;align-items:center">Ersatzteil ${i+1}<button type="button" class="linkbtn" data-tx aria-label="Ersatzteil ${i+1} entfernen">Entfernen</button></label><input data-tf="teil" placeholder="Teil, z. B. Display (Original)" value="${esc(t.teil||"")}" style="text-align:left" aria-label="Ersatzteil"><input data-tf="geraet" placeholder="Gerät, z. B. Samsung Galaxy A56 5G" value="${esc(t.geraet||"")}" style="text-align:left" aria-label="Gerätemodell"></div>`;
    const drawTeile=()=>{ const box=$("#aTeile"); if(!box) return; box.innerHTML = teile.length ? teile.map(teilRow).join("") : `<div class="field"><small style="color:var(--muted)">Keine erkannt – beim Auslesen werden Ersatzteil und Gerätemodell automatisch übernommen.</small></div>`; };
    function readTeile(){ return teileNorm(teile); }
    drawTeile();
    $("#aTeile").addEventListener("input", e=>{ const f=e.target.dataset.tf, row=e.target.closest("[data-ti]"); if(!f||!row) return; teile[+row.dataset.ti][f]=e.target.value.trim(); touched.add("aTeile"); });
    $("#aTeile").addEventListener("click", e=>{ const b=e.target.closest("[data-tx]"); if(!b) return; teile.splice(+b.closest("[data-ti]").dataset.ti,1); touched.add("aTeile"); drawTeile(); });
    $("#aTeilAdd").onclick=()=>{ teile.push({teil:"", geraet:""}); touched.add("aTeile"); drawTeile(); $("#aTeile [data-ti]:last-child input")?.focus(); };
    const reBtn=()=>{ const b=$("#aToRe"); if(!b) return; const re=ausRechnung(S.ausgaben.find(a=>a.id===d.id)); b.textContent = re ? `→ Kundenrechnung ${re.nr||"(Entwurf)"}` : "→ Kundenrechnung"; };
    reBtn();
    $("#aToRe").onclick=()=>{ const o=doSave(); if(!o) return; ausgabeZuRechnung(o); };
    const split=()=>{ const c=aCalc({brutto:parseNum(val("aBrutto")), satz:d.satz});
      $("#aSplit").innerHTML = c.p ? `<span>Netto <b class="num">${eur(c.netto)}</b></span><span>${S.firma.kleinunternehmer?"darin MwSt.":"Vorsteuer"} <b class="num">${eur(c.vst)}</b></span>` : `<span>Ohne MwSt. – z. B. Porto, Privatverkauf, Kleinunternehmer</span>`; };
    split(); $("#aBrutto").oninput=split;
    const touched=new Set(); let ocrTok=0, ocrText=x?.ocrText||"";
    let dupHit=null, dupOk=false; const saveLbl = x?"Sichern":"Speichern";
    const dupCheck=()=>{ const box=$("#aDup"); if(!box) return;
      const f=findDupAusgabe({lieferant:val("aLief"), datum:val("aDatum"), nr:val("aNr"), brutto:parseNum(val("aBrutto"))}, d.id);   // d.id: nach „→ Kundenrechnung“ ist die neue Ausgabe schon gespeichert
      if(!f){ dupHit=null; dupOk=false; box.hidden=true; box.innerHTML=""; }
      else { if(dupHit?.id!==f.hit.id) dupOk=false; dupHit=f.hit; const h=f.hit;
        box.hidden=false;
        box.innerHTML=`<div class="dw-h">⚠︎ Schon erfasst?</div>
          <div class="dw-b"><b>${esc(h.lieferant||"Ohne Händler")}</b><span>${deDate(h.datum)} · <b class="num">${eur(h.brutto)}</b></span></div>
          <small>${f.why}${h.belegNr?` · Nr. <span class="mono">${esc(h.belegNr)}</span>`:""}${h.kategorie?` · ${esc(h.kategorie)}`:""}${h.created?` · erfasst am ${deDate(h.created)}`:""}</small>
          <label class="dw-c"><input type="checkbox" id="aDupOk" ${dupOk?"checked":""}><span>Trotzdem als <b>neue</b> Ausgabe speichern</span></label>`;
        $("#aDupOk").onchange=e=>{ dupOk=e.target.checked; updSave(); }; }
      updSave(); };
    const updSave=()=>{ const sb=$("#sSave"); if(!sb || !$("#aDup")) return; const warn=!!dupHit && !dupOk; sb.classList.toggle("dup", warn); sb.textContent = warn ? "Doppelt?" : saveLbl; };
    const setSatz=p=>{ d.satz=p; $$("#aSatz [data-satz]").forEach(z=>z.setAttribute("aria-pressed", +z.dataset.satz===p)); split(); };
    $$("#aSatz [data-satz]").forEach(b=>b.onclick=()=>{ touched.add("aSatz"); $("#aSatz").classList.remove("ocrok","ocrcheck"); setSatz(+b.dataset.satz); });
    const mark=(id,cls)=>{ const f=id==="aSatz"?$("#aSatz"):$("#"+id)?.closest(".field"); if(!f) return; f.classList.remove("ocrok","ocrcheck"); if(cls) f.classList.add(cls); };
    ["aLief","aDatum","aBrutto","aNr"].forEach(id=>{ $("#"+id).addEventListener("input", ()=>dupCheck()); $("#"+id).addEventListener("change", ()=>dupCheck()); });
    ["aLief","aDatum","aBrutto","aNr","aKat","aNotiz"].forEach(id=>{ const el=$("#"+id); const h=()=>{ touched.add(id); mark(id,null); }; el.addEventListener("input",h); el.addEventListener("change",h); });
    const ocrBar=html=>{ const b=$("#aOcr"); if(!b) return; b.hidden=!html; b.innerHTML=html||""; };
    const txtBtn=(ki)=>ocrText?`<button type="button" class="linkbtn" id="aOcrShow" data-l="${ki?"KI-Antwort zeigen":"Erkannten Text zeigen"}">${ki?"KI-Antwort zeigen":"Erkannten Text zeigen"}</button>`:"";
    const bindBar=b=>{ const sh=$("#aOcrShow"); if(sh) sh.onclick=()=>{ const pre=$("#aOcrTxt"); if(pre){ pre.remove(); sh.textContent=sh.dataset.l; } else { sh.insertAdjacentHTML("afterend", `<pre class="ocrtxt" id="aOcrTxt">${esc(ocrText)}</pre>`); sh.textContent="Text ausblenden"; } };
      const re=$("#aOcrGo"); if(re) re.onclick=()=>{ touched.clear(); runOcr(b); }; };
    const ocrIdle=b=>{ if(!b){ ocrBar(""); return; } ocrBar(`<div class="ocrrow idle">${ico.scan}<span><b>Beleg automatisch auslesen${kiReady()?' <i class="kibadge">KI</i>':""}</b><small>Betrag, Datum, Händler und Rechnungs-Nr. vom Beleg übernehmen</small></span><button type="button" class="btn ghost sm" id="aOcrGo">Auslesen</button></div>${txtBtn()}`); bindBar(b); };
    const runOcr=async (b, opts={})=>{
      if(!b){ ocrTok++; ocrBar(""); return; }
      const tok=++ocrTok, live=()=>tok===ocrTok && !!$("#aOcr");
      let r=null, quelle="lokal", kiHinweis="", kiInfo="";
      if(kiReady() && !opts.lokal){
        ocrBar(`<div class="ocrrow run ki"><span class="ocrspin" aria-hidden="true"></span><span><b>KI liest den Beleg … <i class="kibadge">KI</i></b><small>${esc(KI_PROV[kiProv()].l)} sucht Händler, Datum, Rechnungs-Nr., Betrag und MwSt.</small></span></div><div class="ocrprog indet"><i></i></div><small class="ocrnote" id="aKiModel">Verbindung zu ${esc(KI_PROV[kiProv()].kurz)} …</small>`);
        const onModel=(m,n)=>{ const el=$("#aKiModel"); if(el && live()) el.textContent = n ? `Ausweichmodell ${m} wird versucht …` : `Modell ${m} · Sie können währenddessen schon tippen.`; };
        try{ const g=await kiBeleg(b, onModel); if(!live()) return;
          if(g.betrag||g.datum||g.lieferant||g.nr){ r=g; quelle="ki"; ocrText=g.raw; kiInfo=`${g.model} · ${(g.ms/1000).toFixed(1).replace(".",",")} s${g.tried?.length?` (nach ${g.tried.map(t=>t.model+": "+(GEMINI_MSG[t.code]?.split(" – ")[0]||t.code)).join(", ")})`:""}`; }
          else kiHinweis="Die KI hat auf dem Beleg nichts Eindeutiges gefunden"; }
        catch(e){ if(!live()) return; if(e.code!=="nokey") kiHinweis="KI nicht verfügbar: "+gemMsg(e)+((e.tried||[]).length>1?` (versucht: ${e.tried.map(t=>t.model).join(", ")})`:""); }
      }
      const kiNote = kiHinweis ? `<small class="ocrnote kiwarn">${esc(kiHinweis)} – lokale Texterkennung verwendet.</small>` : "";
      if(!r){
        ocrBar(`<div class="ocrrow run"><span class="ocrspin" aria-hidden="true"></span><span><b>Beleg wird ausgelesen …</b><small id="aOcrMsg">${b.typ==="application/pdf"?"PDF wird geöffnet":"Texterkennung wird gestartet"}</small></span><span class="ocrpct num" id="aOcrPct">0 %</span></div><div class="ocrprog"><i id="aOcrProg"></i></div>${kiNote||`<small class="ocrnote">Läuft auf Ihrem Gerät – Sie können währenddessen schon tippen.</small>`}`);
        const prog=(p,msg)=>{ if(!live()) return; const pc=Math.max(0,Math.min(100,Math.round(p*100))); const a=$("#aOcrPct"), g=$("#aOcrProg"), m=$("#aOcrMsg"); if(a) a.textContent=pc+" %"; if(g) g.style.width=pc+"%"; if(msg&&m) m.textContent=msg; };
        let res;
        try{ res=await ocrBeleg(b, prog); }
        catch(e){ if(!live()) return; ocrBar(`<div class="ocrrow err">${ico.scan}<span><b>Automatisches Auslesen nicht möglich</b><small>${navigator.onLine===false?"Keine Internetverbindung – die Texterkennung wird beim ersten Mal geladen.":"Die Texterkennung konnte nicht gestartet werden."} Bitte Betrag und Datum von Hand eintragen.</small></span><button type="button" class="btn ghost sm" id="aOcrGo">Nochmal</button></div>${kiNote}`); bindBar(b); return; }
        if(!live()) return;
        ocrText=(res.text||"").trim().slice(0,4000);
        r=ocrExtract(res.text, lief, [S.firma.name, S.firma.ansprechpartner, "RepairMobile"]);
      }
      const got=[]; let check=false;
      if(r.betrag && !touched.has("aBrutto")){ $("#aBrutto").value=r.betrag.v.toFixed(2).replace(".",","); mark("aBrutto", r.betrag.sicher?"ocrok":"ocrcheck"); check ||= !r.betrag.sicher; got.push(`<b class="num">${eur(r.betrag.v)}</b>`); }
      if(r.datum && !touched.has("aDatum")){ $("#aDatum").value=r.datum.iso; mark("aDatum", r.datum.sicher?"ocrok":"ocrcheck"); check ||= !r.datum.sicher; got.push(deDate(r.datum.iso)); }
      if(r.lieferant && !touched.has("aLief") && !val("aLief")){ $("#aLief").value=r.lieferant.name; mark("aLief", r.lieferant.sicher?"ocrok":"ocrcheck"); check ||= !r.lieferant.sicher; got.push(esc(r.lieferant.name)+(r.lieferant.quelle==="verkaeufer"?" <small>(Verkäufer)</small>":"")); }
      if(r.nr && !touched.has("aNr") && !val("aNr")){ $("#aNr").value=r.nr.nr; mark("aNr", r.nr.sicher?"ocrok":"ocrcheck"); check ||= !r.nr.sicher; got.push(`Nr. <span class="mono">${esc(r.nr.nr)}</span>`); }
      if(r.satz!=null && !touched.has("aSatz")){ setSatz(r.satz); mark("aSatz","ocrok"); got.push(`${r.satz} % MwSt.`); }
      if(r.kategorie && !touched.has("aKat")){ $("#aKat").value=r.kategorie; mark("aKat","ocrok"); got.push(esc(r.kategorie)); }
      if(r.notiz && !touched.has("aNotiz") && !val("aNotiz")){ $("#aNotiz").value=r.notiz; mark("aNotiz","ocrok"); got.push(`„${esc(r.notiz)}“`); }
      if(r.teile?.length && !touched.has("aTeile") && !teile.some(t=>t.teil||t.geraet)){ teile=r.teile.map(t=>({...t})); drawTeile(); got.push(`🔧 ${r.teile.map(t=>esc(teilTxt(t))).join(", ")}`); }
      split(); dupCheck();
      const fehlt=[!r.betrag&&"Betrag", !r.datum&&"Datum"].filter(Boolean);
      const ok=got.length>0, ki=quelle==="ki";
      const title = ok ? (ki?`Von der KI erkannt <i class="kibadge">KI</i>`:"Automatisch erkannt") : "Nichts Eindeutiges erkannt";
      ocrBar(`<div class="ocrrow ${ok?(check||fehlt.length?"warn":"ok"):"err"}${ki?" ki":""}">${ok?ico.check:ico.scan}<span><b>${title}</b><small>${ok?got.join(" · "):"Der Text war zu undeutlich."}${fehlt.length&&ok?` – ${fehlt.join(" und ")} bitte selbst eintragen`:""}${check?" – <u>gelb markierte</u> Werte bitte prüfen":""}${!ok?" Bitte von Hand eintragen.":""}</small></span><button type="button" class="btn ghost sm" id="aOcrGo">Neu lesen</button></div>${kiNote}${ki?`<small class="ocrnote">${esc(kiInfo)} · Bitte kurz gegenprüfen – auch KI kann sich verlesen.</small>`:""}${txtBtn(ki)}`);
      bindBar(b);
    };
    const bindPrev=()=>{
      $("#aPrev").innerHTML=belegPreviewHtml(beleg);
      const set=b=>{ beleg=b; belegChanged=true; ocrText=""; bindPrev(); runOcr(b); };
      const add=$("#aAdd"); if(add) add.onclick=()=>pickBeleg(set);
      const rep=$("#aRep"); if(rep) rep.onclick=()=>pickBeleg(set);
      const op=$("#aOpen"); if(op) op.onclick=()=>showBeleg(beleg);
      const im=$("#aImg"); if(im) im.onclick=()=>showBeleg(beleg);
      const db=$("#aDelB"); if(db) db.onclick=()=>{ beleg=null; belegChanged=true; ocrText=""; bindPrev(); runOcr(null); };
    };
    bindPrev();
    if(belegChanged && beleg) runOcr(beleg);
    if(x?.bild && !belegChanged){ $("#aPrev").innerHTML=`<div class="bslot loading">${ico.doc}<small>Beleg wird geladen …</small></div>`;
      BILD.get(x.id).then(b=>{ if(!$("#aPrev") || belegChanged) return; beleg=b; if(!b) $("#aPrev").innerHTML=`<div class="bslot">${ico.doc}<b>Beleg nicht auf diesem Gerät</b><small>${x.bildLokal?"Er wurde auf einem anderen Gerät erfasst (zu groß für die Synchronisierung).":"Er konnte nicht geladen werden."}</small></div>`; else { bindPrev(); ocrIdle(b); } }); }
    const del=$("#aDel"); if(del) del.onclick=()=>confirmBox(`Ausgabe von ${esc(x.lieferant)} über ${eur(x.brutto)} löschen?`, ()=>{ remove("ausgaben",x.id); if(x.bild) BILD.del(x.id); closeSheet(); toast("Ausgabe gelöscht"); });
  }

  /* ---------- v75: 1-Tipp-Brücke Ausgabe → Kundenrechnung-Entwurf ----------
     Legt nur einen ENTWURF ohne Nummer an. Die Rechnungsnummer vergibt wie immer erst „Erstellen“ im Editor (finish → reserveNr → wb_naechste_nr). */
  const ausRechnung = x => x?.rechnungId ? S.rechnungen.find(r=>r.id===x.rechnungId) || null : null;
  const ekRefOf = x => ({ lieferant:x.lieferant||"", belegNr:x.belegNr||"", datum:x.datum||"", brutto:r2(+x.brutto||0) });
  const ekRefTxt = e => [e.lieferant, e.belegNr?`Nr. ${e.belegNr}`:"", e.datum?deDate(e.datum):"", `EK ${eur(e.brutto)} brutto`].filter(Boolean).join(" · ");
  function ausgabeZuRechnung(x){
    if(!x) return;
    const re=ausRechnung(x);
    const neu=()=>{ const t=(x.teile||[]).filter(z=>z.teil||z.geraet);
      if(t.length>1) return openPicker("Welches Ersatzteil?", [...t.map((z,i)=>({label:z.teil||"Ersatzteil", sub:z.geraet||"Gerät nicht erkannt", i})), {label:"Alle Ersatzteile", sub:`${t.length} Positionen in einer Rechnung`, i:-1}],
        o=>rechnungsEntwurfAus(x, o.i<0 ? t : [t[o.i]]));
      rechnungsEntwurfAus(x, t); };
    if(!re) return neu();
    openPicker("Kundenrechnung", [
      {label:`${re.nr?`Rechnung ${re.nr}`:"Entwurf"} öffnen`, sub:"Schon mit diesem Händlerbeleg verknüpft", k:"open"},
      {label:"Weitere Kundenrechnung anlegen", sub:"Neuer Entwurf ohne Nummer", k:"neu"}],
      o=>{ if(o.k==="neu") return neu(); if(dStatus(re)==="entwurf") openDocEditor({id:re.id}); else openDoc(re.id); });
  }
  function rechnungsEntwurfAus(x, teile){
    const d=newDocFrom({typ:"rechnung"});
    const job=x.auftragId ? S.auftraege.find(a=>a.id===x.auftragId) : null;
    if(job) Object.assign(d, {auftragId:job.id, kundeId:job.kundeId||"", imei:job.imei||"", leistung:job.erledigt||d.leistung});
    const gar=String(S.firma.garantie||"").trim() || "12 Monate Garantie auf das Ersatzteil";
    const list=teile.length ? teile : [{teil:"", geraet:""}];
    d.geraet = list.find(t=>t.geraet)?.geraet || job?.geraet || "";
    d.positionen = list.map(t=>({ bez:`${[t.teil||"Ersatzteil", t.geraet].filter(Boolean).join(" ")} (Festpreis)`,
      text:`inkl. Ersatzteil, Einbau & Funktionstest. ${gar.replace(/\*+$/,"")}*`, menge:1, einheit:"Stk.", preis:0 }));
    // interne Verknüpfung zum Händlerbeleg (EK-Referenz) – steht NICHT auf dem Blatt
    d.ausgabeId=x.id; d.ekRef=ekRefOf(x);
    d.verlauf=[{t:nowStamp(), e:`Entwurf aus Händlerbeleg angelegt (${ekRefTxt(d.ekRef)})`}];
    save("rechnungen", d);
    save("ausgaben", {...x, rechnungId:d.id});
    UI.view="rechnungen"; UI.docSeg="rechnungen"; UI.docFilter="alle";
    toast("Entwurf angelegt – Kunde und Verkaufspreis eintragen");
    renderEditor(JSON.parse(JSON.stringify(d)), true);
  }

  function ausCard(x){
    const c=aCalc(x), job=x.auftragId?S.auftraege.find(a=>a.id===x.auftragId):null;
    return `<button class="card acard" data-aus="${x.id}">
      <span class="athumb${x.bild?"":" none"}" ${x.bild?`data-thumb="${x.id}"`:""} style="--kc:${AKAT_C[x.kategorie]||"#98a2ad"}">${x.bild?(x.bildTyp==="application/pdf"?"PDF":""):ico.doc}</span>
      <span class="abody"><span class="row"><h3>${esc(x.lieferant||"Ohne Lieferant")}</h3><strong class="num">${eur(c.brutto)}</strong></span>
      <span class="meta"><span class="kdot" style="--kc:${AKAT_C[x.kategorie]||"#98a2ad"}">${esc(x.kategorie||"Sonstiges")}</span>${job?`<span class="mono jobnr">#${esc(job.nr)}</span>`:""}<span>${c.p} % MwSt.</span>${x.belegNr?`<span class="mono">${esc(x.belegNr)}</span>`:""}</span></span></button>`;
  }
  function vAusgaben(seg){
    if(!UI.ausMonth) UI.ausMonth=today().slice(0,7);
    const ym=UI.ausMonth, list=ausIn(ym);
    const [y,m]=ym.split("-").map(Number); const pv=new Date(y,m-2,1), prev=`${pv.getFullYear()}-${pad(pv.getMonth()+1)}`;
    const tot=list.reduce((s,x)=>{ const c=aCalc(x); s.b+=c.brutto; s.n+=c.netto; s.v+=c.vst; return s; },{b:0,n:0,v:0});
    const prevSum=ausIn(prev).reduce((s,x)=>s+aCalc(x).brutto,0);
    const diff = prevSum ? Math.round((tot.b-prevSum)/prevSum*100) : null;
    const byKat=AKAT.map(k=>[k, list.filter(x=>(x.kategorie||"Sonstiges")===k).reduce((s,x)=>s+aCalc(x).brutto,0)]).filter(z=>z[1]>0).sort((a,b)=>b[1]-a[1]);
    const jobSum=list.filter(x=>x.auftragId).reduce((s,x)=>s+aCalc(x).brutto,0);
    const head=`<div class="calhead"><h2>${monthLabel(ym)}</h2><button class="navbtn" data-am="-1" aria-label="Voriger Monat">${ico.left}</button><button class="btn ghost sm" data-am="0">Heute</button><button class="navbtn" data-am="1" aria-label="Nächster Monat">${ico.right}</button></div>`;
    const summary=`<div class="card asum">
        <div class="row"><span class="lbl">Ausgaben ${MONTHS[m-1]}</span>${diff!=null?`<span class="adiff ${diff>0?"up":"down"}">${diff>0?"+":""}${diff} % zum Vormonat</span>`:""}</div>
        <div class="abig num">${eur(tot.b)}</div>
        <div class="asub"><span>Netto <b class="num">${eur(tot.n)}</b></span><span>${S.firma.kleinunternehmer?"darin MwSt.":"Vorsteuer"} <b class="num">${eur(tot.v)}</b></span><span>${list.length} Beleg${list.length===1?"":"e"}</span></div>
        ${byKat.length?`<div class="kbar" role="img" aria-label="Ausgaben nach Kategorie">${byKat.map(([k,v])=>`<i style="flex:${v};background:${AKAT_C[k]}" title="${esc(k)}"></i>`).join("")}</div>
        <div class="klist">${byKat.map(([k,v])=>`<div><span class="kdot" style="--kc:${AKAT_C[k]}">${esc(k)}</span><span class="num">${eur(v)}</span><small>${Math.round(v/tot.b*100)} %</small></div>`).join("")}</div>`:""}
        ${jobSum?`<div class="meta" style="margin-top:2px">${ico.phone} ${eur(jobSum)} davon Aufträgen zugeordnet</div>`:""}
      </div>`;
    const actions=`<div class="btnrow"><button class="btn accent" data-act="newAus">${ico.cam} Beleg erfassen / scannen</button><button class="btn ghost" data-act="multiAus">${ico.plus} Mehrere Belege</button>${S.ausgaben.length?`<button class="btn ghost" data-act="ausExport">${ico.dl} Export ▾</button>`:""}</div>`;
    if(!S.ausgaben.length) return `${seg}${hintHtml("ausgaben","<b>Ausgaben &amp; Einkäufe.</b> Fotografieren Sie Eingangsrechnungen und Quittungen direkt mit dem iPhone. Betrag, MwSt. und Kategorie tragen Sie kurz ein – fertig für den Steuerberater.")}
      <div class="empty">${emptyIcon("doc")}<h2>Noch keine Ausgaben</h2><p>Tippen Sie auf „Beleg erfassen“, fotografieren Sie die Quittung oder wählen Sie eine PDF-Rechnung Ihres Lieferanten.</p>
      <div class="btnrow" style="justify-content:center"><button class="btn accent" data-act="newAus">${ico.cam} Beleg erfassen / scannen</button><button class="btn ghost" data-act="multiAus">${ico.plus} Mehrere Belege erfassen</button></div></div>`;
    let html=`${seg}${head}${summary}${actions}`, last=null;
    if(!list.length) return html+`<div class="empty" style="padding:24px 16px">${emptyIcon("doc",1)}<p>Keine Ausgaben im ${MONTHS[m-1]}.</p></div>`;
    for(const x of list){ if(x.datum!==last){ html+=`<div class="daylabel">${longDate(x.datum)}</div>`; last=x.datum; } html+=ausCard(x); }
    return html;
  }
  function fillThumbs(root=document){
    $$("[data-thumb]", root).forEach(async el=>{ if(el.dataset.done) return; el.dataset.done="1"; const id=el.dataset.thumb;
      const r=S.ausgaben.find(a=>a.id===id); if(r?.bildTyp==="application/pdf") return;
      const b=await BILD.get(id); if(b && b.typ!=="application/pdf"){ el.style.backgroundImage=`url("${b.data}")`; el.classList.add("img"); } else if(!b){ el.classList.add("none"); el.innerHTML=ico.doc; } });
  }

  /* Ausgaben im Auftrag */
  function jobAusHtml(a){
    const list=S.ausgaben.filter(x=>x.auftragId===a.id); const sum=list.reduce((s,x)=>s+aCalc(x).brutto,0), erl=sumPos(a.positionen);
    return `<div class="group"><span class="glabel">Material &amp; Einkäufe</span>
      ${list.map(ausCard).join("")}
      ${list.length?`<div class="box"><div class="kv"><span>Einkauf gesamt</span><span class="num">${eur(sum)}</span></div>${erl?`<div class="kv"><span>Rohertrag (Positionen − Einkauf)</span><span class="num ${erl-sum<0?"c-red":"c-green"}">${eur(erl-sum)}</span></div>`:""}</div>`:""}
      <button class="btn ghost" id="jobAus">${ico.cam} Einkauf / Beleg zuordnen</button></div>`;
  }

  /* Export */
  function ausCsvText(rows){
    const cell=v=>{ const s=String(v??""); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; };
    const head=["Datum","Lieferant","Rechnungs-Nr.","Kategorie","Netto (EUR)","MwSt-Satz (%)","Vorsteuer (EUR)","Brutto (EUR)","Auftrag","Notiz","Beleg-Datei"];
    const lines=[head, ...rows.map(x=>{ const c=aCalc(x), j=x.auftragId?S.auftraege.find(a=>a.id===x.auftragId):null;
      return [deDate(x.datum), x.lieferant, x.belegNr||"", x.kategorie||"", num2(c.netto), num2(c.p), num2(c.vst), num2(c.brutto), j?j.nr:"", x.notiz||"", x.bild?belegFileName(x):""]; })];
    const t=rows.reduce((s,x)=>{ const c=aCalc(x); s.n+=c.netto; s.v+=c.vst; s.b+=c.brutto; return s; },{n:0,v:0,b:0});
    lines.push(["Summe","","","",num2(t.n),"",num2(t.v),num2(t.b),"","",""]);
    return "﻿"+lines.map(l=>l.map(cell).join(";")).join("\r\n")+"\r\n";
  }
  function belegFileName(x){ const ext=x.bildTyp==="application/pdf"?"pdf":"jpg"; return `${x.datum}_${safeName(x.lieferant).slice(0,40)}_${num2(x.brutto)}_${x.id.slice(-4)}.${ext}`; }
  const ausRowsFor = pre => S.ausgaben.filter(x=>(x.datum||"").startsWith(pre)).sort((a,b)=>(a.datum||"").localeCompare(b.datum||""));
  function exportAusCsv(pre){
    const rows=ausRowsFor(pre); if(!rows.length){ toast("Keine Ausgaben in diesem Zeitraum"); return; }
    saveFile(`repairmobile-ausgaben-${pre}.csv`, new Blob([ausCsvText(rows)],{type:"text/csv;charset=utf-8"}), `CSV mit ${rows.length} Ausgabe${rows.length===1?"":"n"} bereit`);
  }
  async function exportPaket(pre, withInvoices){
    if(!window.JSZip){ toast("ZIP-Erstellung nicht verfügbar"); return; }
    const rows=ausRowsFor(pre); const inv=withInvoices ? S.rechnungen.filter(r=>echteRe(r) && r.nr && dStatus(r)!=="entwurf" && (r.datum||"").startsWith(pre)).sort((a,b)=>(a.datum||"").localeCompare(b.datum||"")) : [];
    if(!rows.length && !inv.length){ toast("Nichts in diesem Zeitraum"); return; }
    toast("Paket wird erstellt …");
    const zip=new window.JSZip(); let fehlt=0;
    if(rows.length) zip.file(`Ausgaben-${pre}.csv`, ausCsvText(rows));
    if(inv.length) zip.file(`Rechnungen-${pre}.csv`, docsCsvText(inv));
    for(const x of rows){ if(!x.bild) continue; const b=await BILD.get(x.id); if(!b){ fehlt++; continue; } zip.file("Belege/"+belegFileName(x), b.data.split(",")[1], {base64:true}); }
    const blob=await zip.generateAsync({type:"blob", compression:"DEFLATE"});
    const ok=await saveFile(`repairmobile-${withInvoices?"buchhaltung":"ausgaben"}-${pre}.zip`, blob, `ZIP bereit: ${rows.length} Ausgaben${inv.length?`, ${inv.length} Rechnungen`:""}`);
    if(ok && fehlt) setTimeout(()=>toast(`${fehlt} Beleg${fehlt===1?"":"e"} nicht auf diesem Gerät – nur in der CSV`),2600);
  }
  function ausExportMenu(){
    const ym=UI.ausMonth, y=ym.slice(0,4), n=ausIn(ym).length, ny=ausIn(y).length;
    openPicker("Ausgaben exportieren", [
      {label:`CSV – ${monthLabel(ym)}`, sub:`${n} Ausgabe${n===1?"":"n"} · Tabelle für Excel / Steuerberater`, k:"csvM"},
      {label:`ZIP mit Belegen – ${monthLabel(ym)}`, sub:"CSV plus alle Belegfotos und PDFs", k:"zipM"},
      {label:`CSV – ganzes Jahr ${y}`, sub:`${ny} Ausgabe${ny===1?"":"n"}`, k:"csvY"},
      {label:`ZIP mit Belegen – Jahr ${y}`, sub:"CSV plus alle Belegfotos und PDFs", k:"zipY"}],
      o => { const pre=o.k.endsWith("M")?ym:y; o.k.startsWith("csv") ? exportAusCsv(pre) : exportPaket(pre,false); });
  }

  /* ---------- Mehrere Belege auf einmal (Stapelerfassung) ---------- */
  const BATCH_MAX = 30;
  let BT = null;   // { rows:[], tok, running, noKi, kiNote }
  function pickMulti(){
    let inp=$("#belegMulti");
    if(!inp){ document.body.insertAdjacentHTML("beforeend", `<input type="file" id="belegMulti" accept="image/*,application/pdf,.pdf" multiple hidden>`); inp=$("#belegMulti");
      inp.onchange = e => { const files=[...(e.target.files||[])]; e.target.value=""; if(files.length) openBatch(files); }; }
    inp.click();
  }
  const btStatus = { wait:["Wartet",""], read:["Wird gelesen …","run"], ki:["KI","ki"], lokal:["Lokal gelesen","lok"], err:["Nicht gelesen","err"] };
  /* Duplikat-Prüfung (Einzelscan + Stapel): gleiche Rechnungs-Nr. ODER Händler + Datum + Betrag identisch */
  const nrKey = v => String(v||"").replace(/[\s\-_/.:#]/g,"").toLowerCase();
  function findDupAusgabe(d, exclude){
    const nr=nrKey(d.nr), lf=ocrNorm(d.lieferant), br=+d.brutto||0;
    for(const x of S.ausgaben){
      if(x.id===exclude) continue;
      const xl=ocrNorm(x.lieferant);
      // gleiche Rechnungs-Nr. – bei kurzen Nummern (z. B. Bon „4711“) nur, wenn der Händler nicht eindeutig ein anderer ist
      if(nr.length>=3 && nrKey(x.belegNr)===nr && (nr.length>=8 || !lf || !xl || lf===xl || lf.includes(xl) || xl.includes(lf))) return {hit:x, why:"Gleiche Rechnungs-Nr."};
      if(br>0 && lf && Math.abs((+x.brutto||0)-br)<0.005 && x.datum===d.datum && xl===lf) return {hit:x, why:"Gleicher Händler, Datum und Betrag"};
    }
    return null;
  }
  function btDup(r){
    const d=r.d;
    const f=findDupAusgabe(d); const hit=f?.hit;
    if(hit) return `Schon erfasst? ${esc(hit.lieferant)} · ${deDate(hit.datum)} · ${eur(hit.brutto)}`;
    if(!(d.brutto>0)) return null;
    const twin=BT.rows.find(o=>o!==r && o.on && o.d.brutto===d.brutto && o.d.datum===d.datum && ocrNorm(o.d.lieferant)===ocrNorm(d.lieferant) && d.lieferant);
    return twin && BT.rows.indexOf(twin)<BT.rows.indexOf(r) ? "Doppelt in dieser Auswahl" : null;
  }
  function btRowHtml(r, i){
    const [stL, stC]=btStatus[r.st]; const d=r.d, ready=!["wait","read"].includes(r.st);
    const chk=f=>r.check.has(f)?" bchk":"";
    const dup=ready ? btDup(r) : null;
    const miss=ready && r.on && (!d.lieferant || !(d.brutto>0));
    const tsrc = r.beleg ? (r.beleg.typ==="application/pdf" ? r.thumb : r.beleg.data) : null;
    const thumb = !r.beleg ? `<span class="bthumb none">${ico.doc}</span>` : tsrc ? `<span class="bthumb" style="background-image:url('${tsrc}')">${r.beleg.typ==="application/pdf"?"<i>PDF</i>":""}</span>` : `<span class="bthumb pdf">PDF</span>`;
    return `<div class="brow${r.on?"":" off"}${miss?" miss":""}" data-bi="${i}">
      <div class="bhead"><button type="button" class="bview" data-bview ${r.beleg?"":"disabled"} aria-label="Beleg ansehen">${thumb}<span class="bname"><b>${esc(d.lieferant||r.name)}</b><small>${r.beleg?`${ico.preview} Ansehen · `:""}${esc(r.name)}</small></span></button>
        <span class="bst ${stC}">${r.st==="read"?`<span class="ocrspin" aria-hidden="true"></span>`:""}${stL}</span>
        ${ready?`<label class="bon" title="Übernehmen"><input type="checkbox" data-bf="on" ${r.on?"checked":""}><span>Übernehmen</span></label>`:""}</div>
      ${ready?`<div class="bgrid">
        <label class="wide${chk("lieferant")}"><span>Händler</span><input data-bf="lieferant" value="${esc(d.lieferant)}" placeholder="Pflichtfeld"></label>
        <label class="${chk("datum")}"><span>Datum</span><input type="date" data-bf="datum" value="${d.datum}"></label>
        <label class="${chk("brutto")}"><span>Brutto €</span><input data-bf="brutto" class="num" inputmode="decimal" value="${d.brutto>0?d.brutto.toFixed(2).replace(".",","):""}" placeholder="0,00"></label>
        <label class="${chk("nr")}"><span>Rechnungs-Nr.</span><input data-bf="nr" class="mono" value="${esc(d.nr)}" placeholder="–"></label>
        <label><span>MwSt.</span><select data-bf="satz">${SAETZE.map(p=>`<option value="${p}" ${+d.satz===p?"selected":""}>${p} %</option>`).join("")}</select></label>
        <label class="wide"><span>Kategorie</span><select data-bf="kategorie">${AKAT.map(k=>`<option ${d.kategorie===k?"selected":""}>${k}</option>`).join("")}</select></label>
        <label class="wide"><span>Notiz</span><input data-bf="notiz" value="${esc(d.notiz)}" placeholder="optional"></label>
        ${d.teile?.length?`<small class="wide" style="grid-column:1/-1;color:var(--muted)">🔧 ${d.teile.map(t=>esc(teilTxt(t))).join(" · ")}</small>`:""}
      </div>${dup?`<div class="bwarn">⚠︎ ${dup}</div>`:""}${r.msg?`<div class="bmsg">${esc(r.msg)}</div>`:""}`:""}
    </div>`;
  }
  function btRender(i){
    if(!BT || !$("#btList")) return;
    if(i==null) $("#btList").innerHTML=BT.rows.map(btRowHtml).join("");
    else { const el=$(`#btList [data-bi="${i}"]`); if(el) el.outerHTML=btRowHtml(BT.rows[i], i); }
    const done=BT.rows.filter(r=>!["wait","read"].includes(r.st)).length, n=BT.rows.length;
    const cur=BT.rows.findIndex(r=>r.st==="read");
    $("#btProgTxt").textContent = BT.running ? `Verarbeite Beleg ${Math.min(done+1,n)} von ${n} …` : `${n} Beleg${n===1?"":"e"} ausgelesen`;
    $("#btProg i").style.width = Math.round((done+(cur>=0?.35:0))/n*100)+"%";
    $("#btProg").classList.toggle("done", !BT.running);
    const sel=BT.rows.filter(r=>r.on && !["wait","read"].includes(r.st));
    const sum=sel.reduce((s,r)=>s+(r.d.brutto||0),0);
    const go=$("#btSave"); if(go){ go.disabled = BT.running || !sel.length; go.innerHTML = BT.running ? `<span class="ocrspin" aria-hidden="true"></span> Belege werden gelesen …` : `${ico.checkc} Alle ${sel.length} Ausgabe${sel.length===1?"":"n"} speichern · ${eur(sum)}`; }
    const note=$("#btNote"); if(note){ note.hidden=!BT.kiNote; note.textContent=BT.kiNote||""; }
  }
  function btFrom(res, check){
    const d={ lieferant:res.lieferant?.name||"", datum:res.datum?.iso||today(), nr:res.nr?.nr||"", brutto:res.betrag?.v||0, satz:res.satz??19, kategorie:res.kategorie||"", notiz:res.notiz||"", teile:teileNorm(res.teile) };
    if(!res.betrag || !res.betrag.sicher) check.add("brutto"); if(!res.datum || !res.datum.sicher) check.add("datum");
    if(!res.lieferant || !res.lieferant.sicher) check.add("lieferant"); if(res.nr && !res.nr.sicher) check.add("nr");
    return d;
  }
  async function btProcess(tok){
    const lastKat = S.ausgaben.slice().sort((a,b)=>(b.created||"").localeCompare(a.created||""))[0]?.kategorie || "Ersatzteile";
    const known=[...new Set(S.ausgaben.map(a=>a.lieferant).filter(Boolean))], own=[S.firma.name, S.firma.ansprechpartner, "RepairMobile"];
    for(let i=0;i<BT.rows.length;i++){
      if(!BT || BT.tok!==tok) return;
      const r=BT.rows[i]; r.st="read"; btRender(i);
      try{
        r.beleg = await fileToBeleg(r.file);
        if(!r.beleg) throw new Error("Datei nicht lesbar (Foto oder PDF wählen)");
        if(r.beleg.typ==="application/pdf") pdfThumb(r.beleg.data).then(t=>{ r.thumb=t; const el=$(`#btList [data-bi="${i}"] .bthumb`); if(el){ el.classList.remove("pdf"); el.style.backgroundImage=`url('${t}')`; el.innerHTML="<i>PDF</i>"; } }).catch(()=>{});
        let res=null;
        if(kiReady() && !BT.noKi){
          try{ res=await kiBeleg(r.beleg); r.src="ki"; r.ocrText=res.raw; }
          catch(e){ if(["quota","key","disabled","region","offline","nokey","net"].includes(e.code)){ BT.noKi=true; BT.kiNote=`KI nicht verfügbar (${gemMsg(e).split(" – ")[0]}) – die übrigen Belege werden lokal gelesen.`; }
            r.msg="KI: "+gemMsg(e).split(" – ")[0]+" – lokal gelesen"; }
        }
        if(!res){ const o=await ocrBeleg(r.beleg); res=ocrExtract(o.text, known, own); r.src="lokal"; r.ocrText=(o.text||"").slice(0,4000); }
        if(!BT || BT.tok!==tok) return;
        r.d=btFrom(res, r.check); if(!r.d.kategorie) r.d.kategorie=lastKat;
        if(!res.lieferant && !res.betrag && !res.datum) r.msg=(r.msg?r.msg+" · ":"")+"Nichts erkannt – bitte von Hand ausfüllen";
        r.st=r.src;
        if(btDup(r)){ r.on=false; r.msg=(r.msg?r.msg+" · ":"")+"Automatisch abgewählt – zum Übernehmen Häkchen setzen"; }
      }catch(e){ if(!BT || BT.tok!==tok) return; r.st="err"; r.msg=e.message||"Fehler"; r.d={lieferant:"", datum:today(), nr:"", brutto:0, satz:19, kategorie:lastKat, notiz:""}; ["brutto","lieferant"].forEach(f=>r.check.add(f)); }
      btRender(i);
    }
    if(!BT || BT.tok!==tok) return;
    BT.running=false; btRender();
    const n=BT.rows.filter(r=>r.st==="err").length, p=BT.rows.filter(r=>r.on && (!r.d.lieferant || !(r.d.brutto>0))).length;
    toast(n ? `${n} Beleg${n===1?"":"e"} nicht lesbar – bitte prüfen` : p ? `${p} Beleg${p===1?"":"e"} unvollständig – rot markiert` : "Alle Belege ausgelesen – bitte kurz prüfen");
  }
  function openBatch(files){
    if(files.length>BATCH_MAX){ toast(`Höchstens ${BATCH_MAX} Belege auf einmal – die ersten ${BATCH_MAX} werden gelesen`); files=files.slice(0,BATCH_MAX); }
    BT={ rows:files.map(f=>({file:f, name:f.name||"Beleg", st:"wait", on:true, check:new Set(), d:{}, msg:""})), tok:Date.now(), running:true, noKi:false, kiNote:"" };
    openSheet(`Mehrere Belege <small>${files.length}</small>`, `
      <div class="btprog"><div class="btprogrow"><b id="btProgTxt">Verarbeite Beleg 1 von ${files.length} …</b><span class="kibadge" ${kiReady()?"":"hidden"}>KI</span></div>
        <div class="ocrprog" id="btProg"><i></i></div>
        <small class="ocrnote">${kiReady()?`${esc(KI_PROV[kiProv()].l)} liest die Belege nacheinander aus.`:"Die Belege werden auf dem Gerät ausgelesen (für KI-Erkennung unter Firmendaten einen Anbieter einrichten)."} Werte lassen sich gleich hier anpassen.</small>
        <small class="ocrnote kiwarn" id="btNote" hidden></small></div>
      <div id="btList" class="btlist"></div>
      <p class="help">Gelb = bitte prüfen · Rot = Händler oder Betrag fehlt. Häkchen „Übernehmen“ entfernen, um einen Beleg auszulassen.</p>`,
      null, "", { foot:`<button class="btn accent wide" id="btSave" disabled>Belege werden gelesen …</button>`, cancelLabel:"Abbrechen" });
    btRender();
    const list=$("#btList");
    const upd=e=>{ const el=e.target.closest("[data-bf]"), row=e.target.closest("[data-bi]"); if(!el||!row||!BT) return;
      const r=BT.rows[+row.dataset.bi], f=el.dataset.bf;
      if(f==="on"){ r.on=el.checked; btRender(+row.dataset.bi); return; }
      r.d[f] = f==="brutto" ? r2(parseNum(el.value)||0) : f==="satz" ? +el.value : el.value.trim();
      r.check.delete(f); el.closest("label")?.classList.remove("bchk");
      if(f==="lieferant"){ const b=row.querySelector(".bname b"); if(b) b.textContent=r.d.lieferant||r.name; }
      row.classList.toggle("miss", r.on && (!r.d.lieferant || !(r.d.brutto>0)));
      if(e.type==="change") { const w=row.querySelector(".bwarn"), dup=btDup(r); if(w&&!dup) w.remove(); }
      const sel=BT.rows.filter(x=>x.on && !["wait","read"].includes(x.st)), go=$("#btSave");
      if(go && !BT.running) go.innerHTML=`${ico.checkc} Alle ${sel.length} Ausgabe${sel.length===1?"":"n"} speichern · ${eur(sel.reduce((s,x)=>s+(x.d.brutto||0),0))}`; };
    list.addEventListener("input", upd); list.addEventListener("change", upd);
    list.addEventListener("click", e=>{ const v=e.target.closest("[data-bview]"); if(!v || !BT) return; const i=+v.closest("[data-bi]").dataset.bi, r=BT.rows[i]; if(!r?.beleg) return;
      const ready=!["wait","read"].includes(r.st);
      showBeleg(r.beleg, { title:r.d.lieferant||r.name, fields: ready ? r.d : null, focus: ready && !(r.d.brutto>0) ? "brutto" : null,
        onEdit:(q,v)=>{ r.d[q]=v; r.check.delete(q); },
        onClose:()=>{ if(!BT) return; btRender(i); } }); });
    $("#btSave").onclick=btSave;
    const tok=BT.tok; btProcess(tok);
    // Sheet geschlossen → Verarbeitung stoppen
    const stop=()=>{ if(BT && BT.tok===tok && $("#sheet").hidden){ BT=null; } else if(BT && BT.tok===tok) setTimeout(stop, 800); }; setTimeout(stop, 800);
  }
  async function btSave(){
    if(!BT || BT.running) return;
    const sel=BT.rows.filter(r=>r.on && !["wait","read"].includes(r.st));
    const bad=sel.filter(r=>!r.d.lieferant || !(r.d.brutto>0));
    if(bad.length){ toast(`${bad.length} Beleg${bad.length===1?"":"e"}: Händler oder Betrag fehlt`); const i=BT.rows.indexOf(bad[0]); $(`#btList [data-bi="${i}"]`)?.scrollIntoView({block:"center", behavior:"smooth"}); btRender(); return; }
    const go=$("#btSave"); go.disabled=true; go.innerHTML=`<span class="ocrspin" aria-hidden="true"></span> Speichere …`;
    const now=nowStamp(), out=[];
    sel.forEach((r,k)=>{ const id=uid()+k; const d=r.d;
      const o={ id, datum:d.datum||today(), lieferant:d.lieferant, belegNr:d.nr||"", brutto:r2(d.brutto), satz:+d.satz, kategorie:d.kategorie||"Sonstiges", auftragId:"", notiz:d.notiz||"", created:now };
      if(d.teile?.length) o.teile=d.teile;
      if(r.beleg){ o.bild=true; o.bildTyp=r.beleg.typ; o.bildName=r.beleg.name; o.bildLokal = mode==="db" && r.beleg.data.length>DB_IMG_MAX; if(r.ocrText) o.ocrText=r.ocrText; }
      out.push([o, r.beleg]); upsertLocal("ausgaben", o); });
    lsSave(); UI.ausMonth=(out[out.length-1]?.[0].datum||today()).slice(0,7); render();
    let fail=0;
    for(const [o,b] of out){
      if(mode==="db"){ const {id,...body}=o; try{ await dbRefs.ausgaben.doc(id).set(body); }catch(e){ fail++; } }
      if(b) await BILD.put(o.id, b);
    }
    const sum=out.reduce((s,[o])=>s+o.brutto,0);
    BT=null; closeSheet();
    toast(fail ? `${out.length-fail} von ${out.length} gespeichert – ${fail} fehlgeschlagen` : `${out.length} Ausgabe${out.length===1?"":"n"} gespeichert · ${eur(sum)}`);
    // v75: Händlerbelege mit Ersatzteilen direkt in eine Kundenrechnung überführen
    const mitTeil=out.map(([o])=>o).filter(o=>o.teile?.length);
    if(mitTeil.length) setTimeout(()=>{ if(!$("#sheet").hidden) return;
      openPicker("→ Kundenrechnung?", [...mitTeil.map(o=>({label:o.teile.map(teilTxt).join(", ").slice(0,70), sub:`${o.lieferant} · ${deDate(o.datum)} · EK ${eur(o.brutto)}`, id:o.id})), {label:"Später", sub:"Geht jederzeit über die Ausgabe", id:""}],
        p=>{ if(p.id) ausgabeZuRechnung(S.ausgaben.find(a=>a.id===p.id)); }); }, 500);
  }

  /* ---------- Ladebildschirm (Splash) ---------- */
  let splashGone=false, splashReq=false;
  const SPLASH_MIN=4000;                                          // so lange läuft die Intro-Animation (Karte → Icon → Schriftzug → Lichtreflex)
  function splashOut(){
    if(splashGone) return; splashGone=true;
    const sp=document.getElementById("splash"); if(!sp) return;
    sp.classList.add("out"); setTimeout(()=>sp.remove(), 700);
  }
  function hideSplash(){
    if(splashReq) return; splashReq=true;
    const fast=matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(splashOut, Math.max(0, (fast?900:SPLASH_MIN)-performance.now()));
  }
  document.getElementById("splash")?.addEventListener("click", ()=>{ if(splashReq) splashOut(); });   // Tippen überspringt, sobald die App bereit ist
  setTimeout(hideSplash, 7000);                                  // Sicherheitsnetz, falls die Prüfung hängt
  /* ---------- WerkDoc Cloud: Supabase-Anmeldung & Synchronisierung ---------- */
  // Offline-first: Alles wird sofort lokal gespeichert. Änderungen landen in einer Warteschlange („Outbox“)
  // und werden hochgeladen, sobald eine Verbindung besteht. Andere Geräte holen sich die Änderungen ab.
  const SB_URL = "https://zalniuqiberpnzgbbufk.supabase.co";
  const SB_KEY = "sb_publishable_9BQH108_KtPssfLocODpUQ_Cy3r2lko";   // öffentlicher Schlüssel – Schutz über Row Level Security
  const SB_CDN = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.50.0/dist/umd/supabase.js",
                  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"];
  const SB_TABLE = "wb_records";
  const SB_STORE = "sb-zalniuqiberpnzgbbufk-auth-token";
  const IS_PREVIEW = !!(window.claude && window.claude.use);       // Claude-Vorschau (hat eigenen Speicher)
  const BELEG_CLOUD_MAX = 4*1024*1024;                               // größere PDFs bleiben nur auf dem Gerät
  let sb=null, sbLoading=null, sbChan=null, pullTimer=null, pushT=null;
  const CLOUD = { user:null, status:"aus", msg:"", last:"", pushing:false, pulling:false, off:false, skip:false, ready:false };

  async function sbClient(){
    if(GUEST) throw new Error("gast");
    if(sb) return sb;
    if(!sbLoading) sbLoading=(async()=>{
      if(!window.supabase?.createClient) for(const u of SB_CDN){ try{ await withTimeout(loadScript(u), 15000, "Supabase lädt nicht"); }catch(e){} if(window.supabase?.createClient) break; }
      if(!window.supabase?.createClient) throw new Error("sdk");
      sb=window.supabase.createClient(SB_URL, SB_KEY, { auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:true, storageKey:SB_STORE } });
      return sb;
    })().catch(e=>{ sbLoading=null; throw e; });
    return sbLoading;
  }
  function storedUser(){ try{ const j=JSON.parse(localStorage.getItem(SB_STORE)||"null"); return j?.user || j?.currentSession?.user || null; }catch(e){ return null; } }
  const lsGet=(k,d)=>{ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } };
  const lsSet=(k,v)=>{ try{ v==null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ speicherVoll(e); return false; } };
  const obKey = () => "wb-outbox-"+(CLOUD.user?.id||"x");
  const obLoad = () => lsGet(obKey(), {});
  const obSave = o => lsSet(obKey(), o);
  const obCount = () => Object.keys(obLoad()).length;
  const cloudOn = () => !!CLOUD.user && !CLOUD.off;

  function sbErrMsg(e){
    const m=String(e?.message||e?.error_description||e||"");
    if(/Invalid login credentials/i.test(m)) return "E-Mail oder Passwort ist falsch.";
    if(/Email not confirmed/i.test(m)) return "Bitte bestätige zuerst deine E-Mail – den Link findest du in deinem Postfach.";
    if(/already registered|already been registered|User already exists/i.test(m)) return "Für diese E-Mail gibt es schon einen Zugang. Bitte anmelden.";
    if(/Password should be at least|weak password|password.*(short|length)/i.test(m)) return "Das Passwort ist zu kurz oder zu einfach (mindestens 8 Zeichen).";
    if(/rate limit|For security purposes|too many/i.test(m)) return "Zu viele Versuche – bitte kurz warten und erneut versuchen.";
    if(/invalid.*email|Unable to validate email/i.test(m)) return "Bitte eine gültige E-Mail-Adresse eingeben.";
    if(/relation .*wb_records.* does not exist|Could not find the table|PGRST205|42P01/i.test(m)) return "Die Cloud-Tabelle fehlt noch – bitte das Setup-SQL in Supabase ausführen.";
    if(/row-level security|permission denied|42501/i.test(m)) return "Zugriff verweigert – bitte die Sicherheitsregeln (RLS) aus dem Setup-SQL prüfen.";
    if(/Failed to fetch|NetworkError|Load failed|network/i.test(m) || navigator.onLine===false) return "Keine Verbindung zum Server.";
    if(m==="sdk") return "Die Anmeldung konnte nicht geladen werden (keine Verbindung?).";
    return m || "Unbekannter Fehler";
  }
  function setCloud(status, msg=""){
    CLOUD.status=status; CLOUD.msg=msg; if(status==="ok") CLOUD.last=nowStamp();
    const el=$("#cloudState"); if(el){ el.className="cstate "+status; el.innerHTML=cloudStateHtml(); }
  }
  function cloudStateHtml(){
    const n=obCount();
    if(CLOUD.off) return `<i></i>Diese Vorschau speichert im Claude-Konto – die Cloud-Synchronisierung läuft in der installierten App.`;
    if(navigator.onLine===false) return `<i></i>Offline – ${n?`${n} Änderung${n===1?" wird":"en werden"} später hochgeladen`:"alles lokal gespeichert"}`;
    return ({ sync:`<i></i>Synchronisiere …`, err:`<i></i>${esc(CLOUD.msg||"Fehler")}${n?` · ${n} ausstehend`:""}`,
      ok:`<i></i>Synchronisiert${CLOUD.last?` · ${deStamp(CLOUD.last)}`:""}${n?` · ${n} ausstehend`:""}` })[CLOUD.status] || `<i></i>${n?`${n} Änderung${n===1?"":"en"} ausstehend`:"Bereit"}`;
  }

  /* --- Änderungen vormerken & hochladen --- */
  function cloudQueue(coll, id, data, deleted=false){
    if(!cloudOn() || !id) return;
    if(coll==="firma" && !CLOUD.ready) return;            // Schutz: vor dem ersten Laden nichts über die Cloud-Firmendaten schreiben
    const o=obLoad(), upd=Date.now();
    let d = deleted ? null : (data ? JSON.parse(JSON.stringify(data)) : null);
    if(d && coll==="beleg" && (d.data||"").length>BELEG_CLOUD_MAX) return;   // zu groß → nur lokal
    o[coll+"/"+id]={coll, id, data:d, deleted, upd}; obSave(o);
    schedulePush();
  }
  function schedulePush(ms=1500){ clearTimeout(pushT); pushT=setTimeout(cloudPush, ms); }
  // v76: Push/Pull/Sync laufen nie doppelt. Wer während eines Laufs anfragt (online-Event, Sichtbarkeit, Intervall,
  // Knopf), bekommt dasselbe Promise; beim Pull wird danach genau einmal nachgeholt.
  let PUSH_P=null, PULL_P=null, PULL_AGAIN=0, SYNC_P=null, SYNC_AGAIN=false;
  function cloudPush(){
    if(PUSH_P) return PUSH_P;
    PUSH_P=cloudPushOnce().finally(()=>{ PUSH_P=null; });
    return PUSH_P;
  }
  async function cloudPushOnce(){
    if(!cloudOn() || CLOUD.pushing) return;
    if(navigator.onLine===false){ setCloud("offline"); return; }
    const items=Object.values(obLoad()); if(!items.length){ setCloud("ok"); return; }
    CLOUD.pushing=true; setCloud("sync");
    try{
      const c=await sbClient(); const uid=CLOUD.user.id;
      const small=items.filter(x=>x.coll!=="beleg"), big=items.filter(x=>x.coll==="beleg");
      const groups=[]; for(let i=0;i<small.length;i+=200) groups.push(small.slice(i,i+200)); big.forEach(x=>groups.push([x]));
      for(const g of groups){
        const { error }=await c.from(SB_TABLE).upsert(g.map(x=>({ user_id:uid, coll:x.coll, id:x.id, data:x.data, deleted:x.deleted, upd:x.upd })), { onConflict:"user_id,coll,id" });
        if(error) throw error;
        const cur=obLoad(); for(const x of g){ const k=x.coll+"/"+x.id; if(cur[k] && cur[k].upd===x.upd) delete cur[k]; } obSave(cur);
      }
      setCloud("ok");
    }catch(e){ setCloud("err", sbErrMsg(e)); setTimeout(()=>schedulePush(0), 30000); }
    finally{ CLOUD.pushing=false; }
    if(obCount() && CLOUD.status==="ok") schedulePush(300);
  }

  /* --- Änderungen anderer Geräte holen --- */
  function applyRemote(r){
    const pend=obLoad()[r.coll+"/"+r.id]; if(pend && pend.upd>=r.upd) return false;   // eigene neuere Änderung wartet noch
    if(r.coll==="firma"){
      if(r.deleted || !r.data || (S.firma._upd||0)>r.upd) return false;
      S.firma={...r.data, _upd:r.upd}; return true;
    }
    if(r.coll==="beleg"){ if(r.deleted){ BILD.cache.delete(r.id); BILD.tx("readwrite", s=>s.delete(r.id)); } return false; }
    if(!COLLS.includes(r.coll)) return false;
    const arr=S[r.coll], i=arr.findIndex(x=>x.id===r.id), loc=i>=0?arr[i]:null;
    if(loc && (loc._upd||0)>r.upd) return false;
    if(r.deleted){ if(i>=0){ arr.splice(i,1); return true; } return false; }
    const obj={...r.data, id:r.id, _upd:r.upd};
    if(i>=0) arr[i]=obj; else arr.push(obj); return true;
  }
  function cloudPull(full=false){
    if(PULL_P){ PULL_AGAIN=Math.max(PULL_AGAIN, full?2:1); return PULL_P; }   // läuft schon → danach einmal nachholen (2 = komplett)
    PULL_P=(async()=>{ let changed=0, f=full;
      try{ for(;;){ changed+=(await cloudPullOnce(f))||0; if(!PULL_AGAIN || !cloudOn()) break; f=PULL_AGAIN===2; PULL_AGAIN=0; } }
      finally{ PULL_P=null; PULL_AGAIN=0; }
      return changed; })();
    return PULL_P;
  }
  async function cloudPullOnce(full=false){
    if(!cloudOn() || CLOUD.pulling || navigator.onLine===false) return 0;
    CLOUD.pulling=true;
    const lk="wb-lastpull-"+CLOUD.user.id; let since = full ? null : lsGet(lk, null), changed=0;
    try{
      const c=await sbClient();
      for(let page=0; page<50; page++){
        let q=c.from(SB_TABLE).select("coll,id,data,deleted,upd,updated_at").neq("coll","beleg").order("updated_at",{ascending:true}).limit(500);
        if(since) q=q.gt("updated_at", since);
        const { data, error }=await q; if(error) throw error;
        for(const r of data) if(applyRemote(r)) changed++;
        if(data.length) since=data[data.length-1].updated_at;
        if(data.length<500) break;
      }
      if(since) lsSet(lk, since);
      if(changed){ lsSave(); render(); }
      if(CLOUD.status!=="err") setCloud(obCount()?"sync":"ok");
    }catch(e){ setCloud("err", sbErrMsg(e)); }
    finally{ CLOUD.pulling=false; }
    return changed;
  }
  async function cloudBeleg(id){
    if(!cloudOn() || navigator.onLine===false) return null;
    try{ const c=await sbClient(); const { data }=await c.from(SB_TABLE).select("data,deleted").eq("coll","beleg").eq("id",id).maybeSingle();
      return data && !data.deleted ? data.data : null; }catch(e){ return null; }
  }
  function cloudSyncNow(){
    if(SYNC_P){ SYNC_AGAIN=true; return SYNC_P; }
    SYNC_P=(async()=>{
      try{ do{ SYNC_AGAIN=false; await cloudPush(); await cloudPull(); }while(SYNC_AGAIN && cloudOn());
        if(!obCount() && CLOUD.status!=="err") setCloud("ok"); }
      finally{ SYNC_P=null; SYNC_AGAIN=false; }
    })();
    return SYNC_P;
  }
  // v76: Viele Live-Änderungen auf einmal (z. B. Import auf einem anderen Gerät) → einmal speichern + zeichnen statt pro Datensatz
  let RT_T=0;
  function remoteFlush(){ if(RT_T) return; RT_T=setTimeout(()=>{ RT_T=0; lsSave(); render(); }, 150); }
  function cloudStop(){
    clearInterval(pullTimer); pullTimer=null; clearTimeout(RT_T); RT_T=0;
    try{ if(sbChan) sb.removeChannel(sbChan); }catch(e){} sbChan=null;
  }
  function cloudRealtime(){
    try{ if(sbChan) sb.removeChannel(sbChan);
      sbChan=sb.channel("wb-"+CLOUD.user.id).on("postgres_changes", { event:"*", schema:"public", table:SB_TABLE, filter:`user_id=eq.${CLOUD.user.id}` },
        p=>{ const r=p.new && p.new.coll ? p.new : null; if(r && r.coll!=="beleg" && applyRemote(r)) remoteFlush(); }).subscribe();
    }catch(e){}
  }
  // Live-Abgleich + 2-Minuten-Abgleich starten (idempotent: läuft er schon, passiert nichts)
  function cloudLive(){
    if(!cloudOn() || !sb || !CLOUD.user) return;
    if(!sbChan) cloudRealtime();
    if(!pullTimer) pullTimer=setInterval(()=>{ if(document.visibilityState==="visible") cloudSyncNow(); }, 120000);
  }

  /* --- Gemini-Key: Kopie je Konto auf dem Gerät, falls die Cloud-Firmendaten ihn (noch) nicht haben --- */
  function gemKeyRemember(){ if(CLOUD.user && S.firma.geminiApiKey) lsSet("wb-gemkey-"+CLOUD.user.id, S.firma.geminiApiKey); }
  function gemKeyRestore(uid){
    const k=lsGet("wb-gemkey-"+uid, ""); if(S.firma.geminiApiKey){ lsSet("wb-gemkey-"+uid, S.firma.geminiApiKey); return; }
    if(k){ S.firma.geminiApiKey=k; setTimeout(()=>{ if(CLOUD.ready && S.firma.geminiApiKey===k) saveFirma({...S.firma}); }, 0); }
  }
  /* --- Gerät einem Konto zuordnen (verhindert, dass Daten verschiedener Konten vermischt werden) --- */
  function localHasData(){ return COLLS.some(c=>S[c].length) || Object.keys(S.firma||{}).some(k=>!["created","_upd"].includes(k)); }
  async function wipeLocal(){
    for(const c of COLLS) S[c]=[]; S.firma={};
    try{ localStorage.removeItem(LS_KEY); localStorage.removeItem("rm-recent"); }catch(e){}
    BILD.cache.clear(); await BILD.tx("readwrite", s=>s.clear());
    render();
  }
  function cloudQueueAll(){
    const o=obLoad(), upd=Date.now();
    for(const c of COLLS) for(const x of S[c]) o[c+"/"+x.id]={coll:c, id:x.id, data:JSON.parse(JSON.stringify(x)), deleted:false, upd:x._upd||upd};
    if(Object.keys(S.firma||{}).length) o["firma/main"]={coll:"firma", id:"main", data:JSON.parse(JSON.stringify(S.firma)), deleted:false, upd:S.firma._upd||upd};
    obSave(o);
    // Belegbilder nachreichen
    (async()=>{ for(const x of S.ausgaben) if(x.bild){ const b=await BILD.get(x.id); if(b) cloudQueue("beleg", x.id, {typ:b.typ, data:b.data, name:b.name, size:b.size}); } })();
  }
  async function onAuthed(user, {offline=false}={}){
    const fresh = CLOUD.user?.id!==user.id;
    CLOUD.user=user; CLOUD.off = IS_PREVIEW && mode==="db";
    hideAuth(); hideSplash();
    if(!fresh){ if(!offline){ cloudSyncNow(); if(CLOUD.ready) sbClient().then(cloudLive, ()=>{}); } return; }   // v76: nach Offline-Start Live-Abgleich nachholen
    CLOUD.ready=false;
    const owner=lsGet("wb-owner", null);
    if(owner && owner!==user.id){ await wipeLocal(); lsSet("wb-lastpull-"+user.id, null); }
    const adopt = !owner && localHasData();             // vorhandene Daten auf diesem Gerät dem Konto übergeben
    lsSet("wb-owner", user.id);
    const fillGaps=()=>{                                  // nur leere Felder aus dem Registrierungsprofil ergänzen (lokal, ohne Upload)
      const md=user.user_metadata||{};
      if(!S.firma.name && md.firma) S.firma.name=md.firma;
      if(!S.firma.ansprechpartner && md.name) S.firma.ansprechpartner=md.name;
      if(!S.firma.mail && user.email) S.firma.mail=user.email;
      gemKeyRestore(user.id);
      CLOUD.ready=true; lsSave(); render();
    };
    if(CLOUD.off){ fillGaps(); setCloud("aus"); return; }
    if(adopt) cloudQueueAll();
    if(offline){ fillGaps(); setCloud("offline"); return; }
    try{ await sbClient(); }catch(e){ fillGaps(); setCloud("err", sbErrMsg(e)); return; }
    await cloudPull(!!adopt || !lsGet("wb-lastpull-"+user.id, null));
    fillGaps();
    await cloudPush();
    if(adopt) toast("Deine Daten werden jetzt in die Cloud übertragen");
    cloudStop(); cloudLive();
  }
  document.addEventListener("visibilitychange", ()=>{ if(document.visibilityState==="visible" && cloudOn()) cloudSyncNow(); });
  window.addEventListener("online", ()=>{ if(cloudOn()){ cloudSyncNow(); if(CLOUD.ready) sbClient().then(cloudLive, ()=>{}); } else setCloud(CLOUD.status); });
  window.addEventListener("offline", ()=>setCloud("offline"));

  /* --- Anmeldebildschirm --- */
  let AUTH_VIEW="login", LOGGING_OUT=false;
  function showAuth(view="login", opt={}){
    AUTH_VIEW=view; hideSplash(); let el=$("#auth");
    if(!el){ document.body.insertAdjacentHTML("beforeend", `<div id="auth" class="auth" role="dialog" aria-modal="true" aria-labelledby="authTitle"></div>`); el=$("#auth"); }
    el.hidden=false; document.documentElement.classList.add("auth-open");
    const logo="";
    const brand=`<div class="au-brand"><h1><b class="au-w">Werk<i>Doc</i></b><span>by RM</span></h1><p>Einfach. Smart. Digital.</p></div>`;
    const pw=(id,ph,lbl="Passwort",auto="current-password")=>`<div class="au-f"><div class="au-l"><label for="${id}">${lbl}</label><button type="button" class="au-show" data-pw="${id}">Anzeigen</button></div><input id="${id}" type="password" autocomplete="${auto}" placeholder="${ph}"></div>`;
    const fld=(id,lbl,type="text",ph="",auto="")=>`<div class="au-f"><label for="${id}">${lbl}</label><input id="${id}" type="${type}" placeholder="${ph}" ${auto?`autocomplete="${auto}"`:""} ${type==="email"?'inputmode="email" autocapitalize="off" spellcheck="false"':""}></div>`;
    const V={
      login:`${logo}<form class="au-card" id="auForm" novalidate><h2 id="authTitle">Willkommen zurück</h2><p class="au-sub">Melde dich mit deinem WerkDoc-Zugang an.</p>
        ${fld("auMail","E-Mail","email","name@firma.de","username")}${pw("auPw","Passwort")}
        <div class="au-msg" id="auMsg" hidden></div>
        <button class="au-btn" type="submit" id="auGo">Sicher anmelden</button>
        <button class="au-btn2" type="button" data-av="register">Neue Firma registrieren</button>
        <button class="au-link" type="button" data-av="reset">Passwort vergessen?</button>
        <p class="au-foot">Deine Daten liegen geschützt in deinem Konto und bleiben auch offline auf diesem Gerät nutzbar.</p>
        <div class="au-or"><span>oder</span></div>
        <button class="au-btn2 au-guest" type="button" id="auGuest">${LU.sparkle}<span>Als Gast ausprobieren</span></button>
        <p class="au-foot au-gnote">Mit Beispieldaten und ohne Konto. Alles bleibt nur auf diesem Gerät.</p>
        ${IS_PREVIEW?`<button class="au-link muted" type="button" id="auSkip">Ohne Anmeldung testen (nur diese Vorschau)</button>`:""}</form>`,
      register:`${logo}<form class="au-card" id="auForm" novalidate><h2 id="authTitle">Neue Firma registrieren</h2><p class="au-sub">Lege deinen WerkDoc-Zugang an. Danach bekommst du eine E-Mail zur Bestätigung.</p>
        ${fld("auFirma","Firmenname","text","z. B. RepairMobile","organization")}${fld("auName","Vor- und Nachname","text","","name")}${fld("auMail","E-Mail","email","name@firma.de","email")}${pw("auPw","mindestens 8 Zeichen","Passwort","new-password")}
        <div class="au-msg" id="auMsg" hidden></div>
        <button class="au-btn" type="submit" id="auGo">Registrierung absenden</button>
        <button class="au-link" type="button" data-av="login">Ich habe schon einen Zugang – anmelden</button></form>`,
      reset:`${logo}<form class="au-card" id="auForm" novalidate><h2 id="authTitle">Passwort zurücksetzen</h2><p class="au-sub">Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.</p>
        ${fld("auMail","E-Mail","email","name@firma.de","username")}<div class="au-msg" id="auMsg" hidden></div>
        <button class="au-btn" type="submit" id="auGo">Link senden</button><button class="au-link" type="button" data-av="login">Zurück zur Anmeldung</button></form>`,
      newpw:`${logo}<form class="au-card" id="auForm" novalidate><h2 id="authTitle">Neues Passwort</h2><p class="au-sub">Lege jetzt dein neues Passwort fest.</p>
        ${pw("auPw","mindestens 8 Zeichen","Neues Passwort","new-password")}<div class="au-msg" id="auMsg" hidden></div>
        <button class="au-btn" type="submit" id="auGo">Passwort speichern</button></form>`,
      mail:`${logo}<div class="au-card"><div class="au-ok">✉︎</div><h2 id="authTitle">Fast geschafft!</h2><p class="au-sub">${opt.text||""}</p>
        <button class="au-btn" type="button" data-av="login">Zur Anmeldung</button></div>`
    };
    const slot=$("#auSlot", el), soft=!!slot && !reducedMotion() && !!slot.animate;
    const fill=()=>{
      if(!$("#auSlot", el)) el.innerHTML=`<div class="au-wrap">${brand}<div class="au-slot" id="auSlot"></div></div>`;
      $("#auSlot", el).innerHTML=V[view];
      if(opt.msg) authMsg(opt.msg, opt.kind||"err");
      if(opt.mail && $("#auMail")) $("#auMail").value=opt.mail;
      const f=$("#auForm"); if(f) f.onsubmit=e=>{ e.preventDefault(); authSubmit(); };
    };
    // Sanftes Überblenden (wie „Bewegung reduzieren“ auf dem iPhone): alte Karte blendet aus, neue ein – ohne Wegschieben
    if(soft){
      const card=slot.firstElementChild, h0=slot.offsetHeight;
      const out=card ? card.animate([{opacity:1},{opacity:0}], {duration:150, easing:"ease-out", fill:"forwards"}) : null;
      const swap=()=>{ fill(); const nc=$("#auSlot", el).firstElementChild, h1=$("#auSlot", el).offsetHeight;
        if(el.scrollTop>0) el.scrollTo({top:0, behavior:"smooth"});
        $("#auSlot", el).animate([{height:h0+"px"},{height:h1+"px"}], {duration:280, easing:"cubic-bezier(.25,.8,.25,1)"});
        nc?.animate([{opacity:0},{opacity:1}], {duration:260, delay:40, easing:"ease-out", fill:"backwards"}); };
      if(out) out.onfinish=swap; else swap();
    } else fill();
    el.onclick=e=>{ const v=e.target.closest("[data-av]"); if(v){ const m=$("#auMail")?.value; showAuth(v.dataset.av, {mail:m}); return; }
      const s=e.target.closest("[data-pw]"); if(s){ const i=$("#"+s.dataset.pw); i.type=i.type==="password"?"text":"password"; s.textContent=i.type==="password"?"Anzeigen":"Verbergen"; }
      if(e.target.closest("#auGuest")){ enterGuest(); return; }
      if(e.target.id==="auSkip"){ CLOUD.skip=true; hideAuth(); toast("Vorschau ohne Anmeldung"); } };
    setTimeout(()=>{ const first=$("#auForm input"); if(first && !first.value && matchMedia("(pointer:fine)").matches) first.focus(); }, 200);
  }
  function hideAuth(){ const el=$("#auth"); if(el){ el.hidden=true; el.innerHTML=""; } document.documentElement.classList.remove("auth-open"); }
  function authMsg(t, kind="err"){ const m=$("#auMsg"); if(!m) return; m.hidden=!t; m.className="au-msg "+kind; m.textContent=t||""; }
  async function authSubmit(){
    const go=$("#auGo"), label=go.textContent; const busy=b=>{ go.disabled=b; go.innerHTML=b?`<span class="ocrspin"></span>`:label; };
    const mail=val("auMail").toLowerCase(), pw=$("#auPw")?.value||"";
    authMsg("");
    if(AUTH_VIEW!=="newpw" && !/^\S+@\S+\.\S+$/.test(mail)) return authMsg("Bitte eine gültige E-Mail-Adresse eingeben.");
    if(AUTH_VIEW!=="reset" && !pw) return authMsg("Bitte das Passwort eingeben.");
    if((AUTH_VIEW==="register"||AUTH_VIEW==="newpw") && pw.length<8) return authMsg("Das Passwort braucht mindestens 8 Zeichen.");
    if(AUTH_VIEW==="register" && !val("auFirma")) return authMsg("Bitte den Firmennamen eintragen.");
    busy(true);
    try{
      const c=await sbClient(); const redirect=location.origin+location.pathname;
      if(AUTH_VIEW==="login"){
        const { data, error }=await c.auth.signInWithPassword({ email:mail, password:pw }); if(error) throw error;
        await onAuthed(data.user); toast("Angemeldet");
      } else if(AUTH_VIEW==="register"){
        const { data, error }=await c.auth.signUp({ email:mail, password:pw, options:{ emailRedirectTo:redirect, data:{ firma:val("auFirma"), name:val("auName") } } });
        if(error) throw error;
        if(data.user && Array.isArray(data.user.identities) && !data.user.identities.length) throw new Error("User already registered");
        if(data.session){ await onAuthed(data.user); toast("Willkommen bei WerkDoc!"); }
        else showAuth("mail", { text:`Wir haben dir eine E-Mail an <b>${esc(mail)}</b> geschickt. Tippe auf den Link darin, um deinen Zugang zu bestätigen – danach kannst du dich hier anmelden.` });
      } else if(AUTH_VIEW==="reset"){
        const { error }=await c.auth.resetPasswordForEmail(mail, { redirectTo:redirect }); if(error) throw error;
        showAuth("mail", { text:`Falls es zu <b>${esc(mail)}</b> einen Zugang gibt, ist ein Link zum Zurücksetzen unterwegs.` });
      } else if(AUTH_VIEW==="newpw"){
        const { data, error }=await c.auth.updateUser({ password:pw }); if(error) throw error;
        await onAuthed(data.user); toast("Neues Passwort gespeichert");
      }
    }catch(e){ authMsg(sbErrMsg(e)); }
    finally{ if($("#auGo")) busy(false); }
  }
  async function authBoot(){
    const su=storedUser();
    let after="login"; try{ after=sessionStorage.getItem("wb-after-guest")||"login"; sessionStorage.removeItem("wb-after-guest"); }catch(e){}
    if(!["login","register"].includes(after)) after="login";
    // Offline mit gespeicherter Sitzung: sofort weiterarbeiten
    if(su && navigator.onLine===false){ onAuthed(su, {offline:true}); }
    try{
      const c=await sbClient();
      c.auth.onAuthStateChange((ev, session)=>{
        if(ev==="PASSWORD_RECOVERY"){ showAuth("newpw"); return; }
        if(ev==="SIGNED_OUT"){ if(!LOGGING_OUT && !CLOUD.skip){ CLOUD.user=null; showAuth("login"); } return; }
        if(session?.user && ev==="SIGNED_IN" && AUTH_VIEW!=="newpw") setTimeout(()=>onAuthed(session.user), 0);
      });
      const { data }=await c.auth.getSession();
      if(/[#&](access_token|type=)/.test(location.hash)) history.replaceState(null, "", location.pathname+location.search);
      if(data.session?.user){ if(AUTH_VIEW!=="newpw") onAuthed(data.session.user); }
      else if(!CLOUD.user || !su) showAuth(after);
    }catch(e){
      if(su) onAuthed(su, {offline:true});
      else showAuth(after, { msg:sbErrMsg(e) });
    }
  }
  let LOGOUT_ASK=null;
  async function logoutNow(){
      LOGOUT_ASK=null; LOGGING_OUT=true; closeSheet();
      cloudStop();
      try{ const c=await sbClient(); await c.auth.signOut({ scope:"local" }); }catch(e){}
      try{ localStorage.removeItem(SB_STORE); }catch(e){}
      lsSet(obKey(), null); lsSet("wb-owner", null); if(CLOUD.user) lsSet("wb-lastpull-"+CLOUD.user.id, null);
      CLOUD.user=null; CLOUD.ready=false; await wipeLocal(); LOGGING_OUT=false; UI.view="home";
      showAuth("login", { msg:"Du wurdest abgemeldet.", kind:"ok" });
  }
  async function logout(){
    if(obCount()) await cloudPush();
    const n=obCount();
    LOGOUT_ASK = n ? `${n} Änderung${n===1?" ist":"en sind"} noch nicht in der Cloud (keine Verbindung?). Beim Abmelden gehen sie verloren. Trotzdem abmelden?`
                   : "Abmelden? Deine Daten bleiben sicher in der Cloud und werden beim nächsten Anmelden wieder geladen.";
    render(); requestAnimationFrame(()=>$("#grpKonto")?.scrollIntoView({block:"center", behavior:"smooth"}));
  }
  function accountGroup(){
    if(GUEST) return `<div class="group" id="grpKonto"><span class="glabel">Gastmodus</span><div class="card guestcard">
      <div class="row"><span class="acav guest">${LU.sparkle}</span><span class="acwho"><b>Du bist als Gast unterwegs</b><small>Testdaten nur auf diesem Gerät</small></span></div>
      <p class="hint" style="margin:0">Im Gastmodus probierst du WerkDoc mit Beispieldaten aus. Nichts davon geht in die Cloud. Mit einem kostenlosen Konto liegen deine Daten sicher in der Cloud und du kannst mehrere Geräte nutzen.</p>
      <button class="btn wide" data-act="guestReg">Kostenloses Konto erstellen</button>
      <div class="btnrow"><button class="btn grey" data-act="guestReset">${ico.sync} Testdaten zurücksetzen</button><button class="btn danger" data-act="guestExit">Gastmodus beenden</button></div>
    </div></div>`;
    if(!CLOUD.user) return `<div class="group" id="grpKonto"><span class="glabel">${CLOUD.skip?"Konto &amp; Cloud":"Daten"}</span><div class="card">${CLOUD.skip?`<span style="color:var(--muted)">Vorschau ohne Anmeldung.</span><div class="btnrow"><button class="btn" data-act="login">Anmelden</button></div>`:`<span style="color:var(--muted)">Alle Daten dieser App auf einen Schlag entfernen.</span>`}
      <button type="button" class="delacct" data-act="delAcct">${ICO_TRASH}<span>Alle Daten löschen</span></button></div></div>`;
    const u=CLOUD.user;
    return `<div class="group" id="grpKonto"><div class="card acct profile">
      <div class="row"><span class="acav">${esc((u.user_metadata?.name||u.email||"?").trim()[0]||"?").toUpperCase()}</span><span class="acwho"><b>${esc(u.user_metadata?.name||S.firma.ansprechpartner||"Angemeldet")}</b><small>${esc(u.email||"")}</small></span></div>
      <div class="cstate ${CLOUD.status}" id="cloudState">${cloudStateHtml()}</div>
      ${LOGOUT_ASK?`<div class="confirm"><span>${LOGOUT_ASK}</span><div class="btnrow"><button class="btn danger" data-act="logoutYes">Ja, abmelden</button><button class="btn ghost" data-act="logoutNo">Abbrechen</button></div></div>`
        :`<div class="btnrow">${CLOUD.off?"":`<button class="btn grey" data-act="syncNow">${ico.sync} Jetzt synchronisieren</button>`}<button class="btn danger" data-act="logout">Abmelden</button></div>`}
      <button type="button" class="delacct" data-act="delAcct">${ICO_TRASH}<span>Konto löschen</span></button>
    </div></div>`;
  }

  /* ---------- Kontakte & Produkte: Import / Export ---------- */
  const LANDS={de:"Deutschland",at:"Österreich",ch:"Schweiz",pt:"Portugal",it:"Italien",fr:"Frankreich",nl:"Niederlande",pl:"Polen",es:"Spanien",tr:"Türkei"};
  function landCode(l){ const v=String(l||"").trim(); if(/^[a-z]{2}$/i.test(v)) return v.toUpperCase(); const hit=Object.entries(LANDS).find(([c,n])=>n.toLowerCase()===v.toLowerCase()); return hit?hit[0].toUpperCase():v; }
  function ioBar(kind, n, one, many){
    const K = kind==="kunden" ? "Kunden" : "Teile";
    return `<div class="iobar"><span class="cnt">${n} ${n===1?one:many}</span>
      <button class="btn ghost sm" data-act="import${K}">${ico.upl} Import</button>
      <button class="btn ghost sm" data-act="export${K}" ${n?"":"disabled style='opacity:.5'"}>${ico.dl} Export</button>
      ${n ? (UI.sel?.kind===kind ? `<button class="btn sm" data-act="selDone">Fertig</button>` : `<button class="btn ghost sm" data-act="selStart" data-kind="${kind}">${ico.checkc} Auswählen</button>`) : ""}</div>`;
  }
  function exportMenu(kind){
    const label = kind==="kunden" ? "Kontakte" : "Produkte";
    openPicker(`${label} exportieren`, [
      {label:"PDF-Liste", sub:"Übersicht zum Ausdrucken oder Weiterleiten", v:"pdf"},
      {label:"CSV (Excel)", sub:"Tabelle für Excel, Numbers oder zum Import in andere Programme", v:"csv"}
    ], o => o.v==="pdf" ? exportListPdf(kind) : exportListCsv(kind));
  }

  /* --- CSV lesen --- */
  async function readTextFile(file){
    const buf = await file.arrayBuffer();
    try{ return new TextDecoder("utf-8",{fatal:true}).decode(buf); }catch(e){ return new TextDecoder("windows-1252").decode(buf); }
  }
  function parseCSV(text){
    text = text.replace(/^﻿/, "");
    const first = (text.split(/\r?\n/).find(l=>l.trim())||"");
    let d=";", best=-1; for(const c of [";",",","\t"]){ const n=first.split(c).length; if(n>best){ best=n; d=c; } }
    const rows=[]; let row=[], cell="", q=false;
    for(let i=0;i<text.length;i++){ const ch=text[i];
      if(q){ if(ch==='"'){ if(text[i+1]==='"'){ cell+='"'; i++; } else q=false; } else cell+=ch; }
      else if(ch==='"' && cell==="") q=true;
      else if(ch===d){ row.push(cell); cell=""; }
      else if(ch==="\n"||ch==="\r"){ if(ch==="\r"&&text[i+1]==="\n") i++; row.push(cell); rows.push(row); row=[]; cell=""; }
      else cell+=ch; }
    if(cell!=="" || row.length){ row.push(cell); rows.push(row); }
    return rows.map(r=>r.map(c=>c.trim())).filter(r=>r.some(Boolean));
  }
  const normH = s => String(s||"").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").replace(/[^a-z0-9]/g,"");
  const IMPORT_FIELDS = {
    kunden: [
      ["nr","Kunden-Nr.",["kundennr","kundennummer","kndnr","kdnr","knr","kontaktnr","kontaktnummer","debitorennr","customernumber","nr","nummer"]],
      ["vorname","Vorname",["vorname","firstname","givenname"]],
      ["nachname","Nachname",["nachname","familienname","surname","lastname","familyname"]],
      ["firma","Firma",["firma","organisation","organization","unternehmen","company","firmenname","organisationsname"]],
      ["name","Name",["name","kunde","kontakt","anzeigename","vollername","kundenname","kontaktname","bezeichnung"]],
      ["strasse","Straße",["strasse","strassehausnummer","strassenr","strasseundhausnummer","adresse","anschrift","street","adresszeile1","rechnungsadressestrasse"]],
      ["plz","PLZ",["plz","postleitzahl","zip","zipcode","postalcode","rechnungsadresseplz"]],
      ["ort","Ort",["ort","stadt","city","wohnort","rechnungsadresseort"]],
      ["land","Land",["land","country","staat","rechnungsadresseland"]],
      ["tel","Telefon",["telefon","tel","telefonnummer","mobil","handy","mobilnummer","phone","telefonprivat","telefongeschaeftlich","mobiltelefon"]],
      ["mail","E-Mail",["email","mail","emailadresse","emailprivat","emailgeschaeftlich"]]
    ],
    teile: [
      ["artnr","Artikelnr.",["artikelnummer","artikelnr","artnr","produktnummer","produktnr","sku","partnumber","nr","nummer"]],
      ["bez","Bezeichnung",["name","bezeichnung","produkt","produktname","artikel","artikelname","titel","artikelbezeichnung","beschreibung"]],
      ["kategorie","Kategorie",["kategorie","typ","art","category","produktart"]],
      ["einheit","Einheit",["einheit","unit","mengeneinheit"]],
      ["preis","Verkaufspreis",["verkaufspreis","preis","vkpreis","vk","einzelpreis","preisbrutto","bruttopreis","preisnetto","nettopreis","verkaufspreisbrutto","verkaufspreisnetto","price"]],
      ["ek","Einkaufspreis",["einkaufspreis","ekpreis","ek","einkauf","einkaufspreisnetto"]],
      ["bestand","Bestand",["bestand","lagerbestand","menge","anzahl","stock"]],
      ["lager","Lagerort",["lagerort","lager","lagerplatz"]]
    ]
  };
  function mapHeader(kind, header){
    const H=header.map(normH), used=new Set(), map={};
    for(const [key,,syn] of IMPORT_FIELDS[kind]){ const i=H.findIndex((h,ix)=>!used.has(ix) && syn.includes(h)); if(i>=0){ map[key]=i; used.add(i); } }
    for(const [key,,syn] of IMPORT_FIELDS[kind]){ if(map[key]!=null) continue; const i=H.findIndex((h,ix)=>!used.has(ix) && syn.some(s=>s.length>=5 && h.includes(s))); if(i>=0){ map[key]=i; used.add(i); } }
    return map;
  }
  const UNIT_SYN = {stk:"Stk.",stueck:"Stk.",st:"Stk.",std:"Std.",stunde:"Std.",stunden:"Std.",h:"Std.",min:"Min.",minute:"Min.",minuten:"Min.",psch:"psch.",pauschal:"psch.",pauschale:"psch.",tag:"Tag",tage:"Tag",km:"km",m:"m",meter:"m"};
  function toRecords(kind, rows, map){
    const get=(r,k)=> map[k]!=null ? (r[map[k]]||"").trim() : "";
    return rows.map(r=>{
      if(kind==="kunden"){
        let name=get(r,"name"), vor=get(r,"vorname"), nach=get(r,"nachname"), firma=get(r,"firma");
        const person=[vor,nach].filter(Boolean).join(" ");
        if(!name) name = person || firma; else if(person && !name.includes(nach||vor)) name = person;
        let plz=get(r,"plz"), ort=get(r,"ort"), land=get(r,"land");
        const m1=ort.match(/^([A-Z]{2})-(\d{4,5})\s+(.+)$/), m2=ort.match(/^(\d{4,5})\s+(.+)$/);
        if(m1 && !plz){ land=land||LANDS[m1[1].toLowerCase()]||m1[1]; plz=m1[2]; ort=m1[3]; }
        else if(m2 && !plz){ plz=m2[1]; ort=m2[2]; }
        if(/^[A-Z]{2}$/.test(land) && LANDS[land.toLowerCase()]) land=LANDS[land.toLowerCase()];
        return { nr:get(r,"nr"), name, firma: firma && firma!==name ? firma : "", strasse:get(r,"strasse"), plz, ort, land, tel:get(r,"tel"), mail:get(r,"mail") };
      }
      const unitRaw=get(r,"einheit"), unit=UNIT_SYN[normH(unitRaw)] || unitRaw || "Stk.";
      const kat=/dienst|leistung|service/i.test(get(r,"kategorie")) ? "Dienstleistung" : "Artikel";
      const price=v=>parseNum(String(v).replace(/[^\d,.\-]/g,""));
      return { artnr:get(r,"artnr"), bez:get(r,"bez"), kategorie:kat, einheit:unit, preis:price(get(r,"preis")), ek:get(r,"ek")?price(get(r,"ek")):"", bestand:get(r,"bestand")?parseNum(get(r,"bestand")):"", lager:get(r,"lager") };
    }).filter(x=> kind==="kunden" ? x.name : x.bez);
  }
  function findExisting(kind, rec){
    if(kind==="kunden"){
      if(rec.nr){ const hit=S.kunden.find(k=>String(kundenNr(k))===String(rec.nr)); if(hit) return hit; }
      return S.kunden.find(k=>normH(k.name)===normH(rec.name) && (!rec.plz || !k.plz || k.plz===rec.plz));
    }
    if(rec.artnr){ const hit=S.teile.find(t=>t.artnr && normH(t.artnr)===normH(rec.artnr)); if(hit) return hit; }
    return S.teile.find(t=>normH(t.bez)===normH(rec.bez));
  }

  let csvInput=null;
  function pickCsv(kind){
    if(!csvInput){ csvInput=document.createElement("input"); csvInput.type="file"; csvInput.accept=".csv,.txt,text/csv,text/plain"; csvInput.hidden=true; document.body.appendChild(csvInput); }
    csvInput.value=""; csvInput.onchange=async()=>{ const f=csvInput.files&&csvInput.files[0]; if(!f) return;
      if(/\.xlsx?$/i.test(f.name)){ toast("Bitte als CSV speichern (in Excel: Datei › Speichern unter › CSV)"); return; }
      try{ const rows=parseCSV(await readTextFile(f)); kind==="rechnungen" ? previewDocImport(f.name, rows) : previewImport(kind, f.name, rows); }catch(e){ toast("Datei konnte nicht gelesen werden"); } };
    csvInput.click();
  }
  function previewImport(kind, fname, rows){
    const label = kind==="kunden" ? ["Kontakt","Kontakte"] : ["Produkt","Produkte"];
    if(rows.length<2){ toast("Die Datei enthält keine Datenzeilen"); return; }
    let hi=0, map={}; for(let i=0;i<Math.min(5,rows.length-1);i++){ const m=mapHeader(kind, rows[i]); if(Object.keys(m).length>Object.keys(map).length){ map=m; hi=i; } }
    const need = kind==="kunden" ? (map.name!=null||map.firma!=null||map.nachname!=null) : (map.bez!=null);
    if(!need){ toast(kind==="kunden"?"Keine Namens-Spalte gefunden (z. B. „Name“)":"Keine Spalte „Name“ oder „Bezeichnung“ gefunden"); return; }
    const recs=toRecords(kind, rows.slice(hi+1), map);
    const skipped=rows.length-hi-1-recs.length;
    let update=true;
    const counts=()=>{ let neu=0, upd=0; recs.forEach(r=> findExisting(kind,r) ? upd++ : neu++); return {neu, upd}; };
    const chips=IMPORT_FIELDS[kind].filter(([k])=>!(kind==="kunden"&&((["vorname","nachname"].includes(k)&&map[k]==null)||(k==="name"&&map.name==null&&(map.vorname!=null||map.nachname!=null||map.firma!=null))))).map(([k,l])=> map[k]!=null
      ? `<span class="mapchip"><b>${esc(l)}</b><span>← ${esc(rows[hi][map[k]])}</span></span>` : `<span class="mapchip miss"><b>${esc(l)}</b><span>nicht gefunden</span></span>`).join("");
    const prev=recs.slice(0,8).map(r=> kind==="kunden"
      ? `<div class="ir"><span class="mono jobnr">${esc(r.nr||"neu")}</span><b>${esc(r.name)}</b><span class="pill ${findExisting(kind,r)?"s-versendet":"s-bezahlt"}">${findExisting(kind,r)?"vorhanden":"neu"}</span><small>${esc([r.firma, r.strasse, [r.plz,r.ort].filter(Boolean).join(" "), r.tel, r.mail].filter(Boolean).join(" · ")||"–")}</small></div>`
      : `<div class="ir"><span class="mono jobnr">${esc(r.artnr||"–")}</span><b>${esc(r.bez)}</b><span class="num">${eur(r.preis)}</span><small>${esc([r.kategorie, r.einheit, r.bestand!==""?`Bestand ${numIn(r.bestand)}`:""].filter(Boolean).join(" · "))}</small></div>`).join("");
    const c=counts();
    openSheet(`${label[1]} importieren`, `
      <div class="card"><h4>${ico.table}${esc(fname)}</h4><span style="color:var(--muted)">${recs.length} ${recs.length===1?label[0]:label[1]} erkannt${skipped>0?`, ${skipped} leere Zeile${skipped===1?"":"n"} übersprungen`:""}.</span></div>
      <div class="group"><span class="glabel">Erkannte Spalten</span><div class="mapgrid">${chips}</div></div>
      <div class="group"><span class="glabel">Vorschau${recs.length>8?` (erste 8 von ${recs.length})`:""}</span><div class="box imprev">${prev}</div></div>
      ${c.upd?`<div class="card"><div class="lineform"><span><b style="font-weight:600">Vorhandene aktualisieren</b><br><small style="color:var(--muted)">${c.upd} ${c.upd===1?label[0]:label[1]} gibt es schon (gleiche Nummer oder gleicher Name). An: leere Felder werden ergänzt und geänderte Angaben übernommen. Aus: diese werden übersprungen.</small></span><input type="checkbox" class="toggle" id="imUpd" checked></div></div>`:""}
    `, null, "", { foot:`<button class="btn accent wide" id="imGo">${ico.upl} ${recs.length} ${recs.length===1?label[0]:label[1]} importieren</button>` });
    const u=$("#imUpd"); if(u) u.onchange=()=>{ update=u.checked; $("#imGo").innerHTML=`${ico.upl} ${update?recs.length:c.neu} ${label[1]} importieren`; };
    $("#imGo").onclick=()=>{ const res=applyImport(kind, recs, update); closeSheet();
      toast(`${res.neu} neu${res.upd?`, ${res.upd} aktualisiert`:""}${res.skip?`, ${res.skip} übersprungen`:""}`); };
  }
  function applyImport(kind, recs, update){
    let neu=0, upd=0, skip=0; const changed=[];
    for(const r of recs){
      const ex=findExisting(kind, r);
      const clean=Object.fromEntries(Object.entries(r).filter(([,v])=>v!=="" && v!=null));
      let obj;
      if(ex){ if(!update){ skip++; continue; } obj={...ex, ...clean}; upd++; }
      else if(kind==="kunden"){ obj={id:uid(), created:today(), ...clean}; if(!obj.nr) obj.nr=nextKundenNr(); neu++; }
      else { obj={id:uid(), kategorie:"Artikel", einheit:"Stk.", bestand:0, ...clean}; neu++; }
      upsertLocal(kind, obj); changed.push(obj);
    }
    lsSave(); render();
    if(mode==="db") (async()=>{ for(const o of changed){ const {id,...body}=o; try{ await dbRefs[kind].doc(id).set(body); }catch(e){ toast("Import teilweise nicht gespeichert – bitte erneut importieren"); break; } } })();
    return {neu, upd, skip};
  }

  /* --- Export --- */
  function listDef(kind){
    if(kind==="kunden"){
      const rows=[...S.kunden].sort((a,b)=>(parseInt(kundenNr(a))||0)-(parseInt(kundenNr(b))||0));
      return { title:"Kontaktliste", file:"kontakte", rows,
        csvHead:["Kunden-Nr.","Name","Firma","Straße","PLZ","Ort","Land","Telefon","E-Mail","Aufträge","Umsatz brutto (EUR)"],
        csvRow:k=>{ const inv=S.rechnungen.filter(r=>r.kundeId===k.id&&echteRe(r)&&r.nr&&!["entwurf","storniert"].includes(dStatus(r)));
          return [kundenNr(k),k.name,k.firma,k.strasse,k.plz,k.ort,k.land,k.tel,k.mail,S.auftraege.filter(a=>a.kundeId===k.id).length,(Math.round(inv.reduce((s,r)=>s+calc(r).brutto,0)*100)/100).toFixed(2).replace(".",",")]; },
        cols:[{h:"Knd.-Nr.",w:17,g:k=>kundenNr(k)},{h:"Name",w:45,g:k=>[k.name,k.firma&&k.firma!==k.name?k.firma:""].filter(Boolean).join("\n"),b:1},{h:"Ort",w:50,g:k=>[k.strasse,[k.land?landCode(k.land)+"-":"",k.plz?k.plz+" ":"",k.ort||""].join("").trim()].filter(Boolean).join("\n")},{h:"Telefon",w:27,g:k=>k.tel||""},{h:"E-Mail",w:31,g:k=>k.mail||""}] };
    }
    const rows=[...S.teile].sort((a,b)=>String(a.artnr||"").localeCompare(String(b.artnr||""),"de",{numeric:true})||(a.bez||"").localeCompare(b.bez||"","de"));
    return { title:"Produktliste", file:"produkte", rows,
      csvHead:["Artikelnummer","Bezeichnung","Kategorie","Einheit","Verkaufspreis (EUR)","Einkaufspreis (EUR)","Bestand","Lagerort"],
      csvRow:t=>[t.artnr,t.bez,t.kategorie||"Artikel",t.einheit||"Stk.",(+t.preis||0).toFixed(2).replace(".",","),t.ek!==""&&t.ek!=null?(+t.ek).toFixed(2).replace(".",","):"",t.kategorie==="Dienstleistung"?"":numIn(t.bestand||0),t.lager],
      cols:[{h:"Nr.",w:20,g:t=>t.artnr||""},{h:"Bezeichnung",w:72,g:t=>t.bez,b:1},{h:"Kategorie",w:24,g:t=>t.kategorie||"Artikel"},{h:"Einheit",w:15,g:t=>t.einheit||"Stk."},{h:"Preis",w:22,g:t=>eurTxt(t.preis),r:1},{h:"Bestand",w:17,g:t=>t.kategorie==="Dienstleistung"?"–":numIn(t.bestand||0),r:1}] };
  }
  function exportListCsv(kind){
    const D=listDef(kind); if(!D.rows.length){ toast("Keine Einträge zum Exportieren"); return; }
    const cell=v=>{ const s=String(v??""); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; };
    const csv="﻿"+[D.csvHead, ...D.rows.map(D.csvRow)].map(l=>l.map(cell).join(";")).join("\r\n")+"\r\n";
    saveFile(`repairmobile-${D.file}-${today()}.csv`, new Blob([csv],{type:"text/csv;charset=utf-8"}), `CSV mit ${D.rows.length} Einträgen bereit`);
  }
  function exportListPdf(kind){
    if(!window.jspdf){ toast("PDF-Erstellung nicht verfügbar"); return; }
    const D=typeof kind==="object" ? kind : listDef(kind); if(!D.rows.length){ toast("Keine Einträge zum Exportieren"); return; }
    const {jsPDF}=window.jspdf; const doc=new jsPDF({unit:"mm",format:"a4"}); const f=S.firma, L=20, R=190, INK=[21,27,36], GREY=[93,102,115], ACC=hexRgb((ACCENTS[f.akzent]||ACCENTS.repair).c);
    let y=0;
    const head=(first)=>{ if(first){ try{ const src=docLogo(), p=doc.getImageProperties(src), ra=p.width/p.height; let w=46,h=w/ra; if(h>14){h=14;w=h*ra;} doc.addImage(src, src.startsWith("data:image/png")?"PNG":"JPEG", L, 14, w, h); }catch(e){}
        doc.setFont("helvetica","bold"); doc.setFontSize(16); doc.setTextColor(...INK); doc.text(D.title,R,20,{align:"right"});
        doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(...GREY); doc.text((D.sub || `${f.name?f.name+" · ":""}Stand ${deDate(today())} · ${D.rows.length} Einträge`),R,25.5,{align:"right"}); y=38; } else y=20;
      doc.setFillColor(228,228,228); doc.rect(L,y,R-L,7,"F"); doc.setDrawColor(...ACC); doc.setLineWidth(.5); doc.line(L,y+7,R,y+7);
      doc.setFont("helvetica","bold"); doc.setFontSize(8); doc.setTextColor(...INK); let x=L; D.cols.forEach(c=>{ doc.text(c.h, c.r?x+c.w-2:x+2, y+4.7, c.r?{align:"right"}:undefined); x+=c.w; }); y+=7; };
    head(true);
    D.rows.forEach((row,i)=>{ doc.setFontSize(8); const cells=D.cols.map(c=>doc.splitTextToSize(String(c.g(row)??""), c.w-4)); const h=Math.max(...cells.map(cl=>cl.length))*3.5+3.6;
      if(y+h>280){ doc.addPage(); head(false); }
      if(i%2===1){ doc.setFillColor(243,244,246); doc.rect(L,y,R-L,h,"F"); }
      let x=L; D.cols.forEach((c,ci)=>{ cells[ci].forEach((ln,li)=>{ doc.setFont("helvetica", c.b&&li===0?"bold":"normal"); doc.setTextColor(...(li?GREY:INK)); doc.text(ln, c.r?x+c.w-2:x+2, y+4.6+li*3.5, c.r?{align:"right"}:undefined); }); x+=c.w; });
      y+=h; });
    if(D.total){ if(y+9>282){ doc.addPage(); head(false); } doc.setFillColor(228,228,228); doc.rect(L,y,R-L,8,"F"); doc.setFont("helvetica","bold"); doc.setFontSize(8.3); doc.setTextColor(...INK);
      let x=L; D.cols.forEach((c,ci)=>{ const v=D.total[ci]; if(v) doc.text(String(v), c.r?x+c.w-2:x+2, y+5.3, c.r?{align:"right"}:undefined); x+=c.w; }); y+=8; }
    const pages=doc.getNumberOfPages(); for(let pg=1;pg<=pages;pg++){ doc.setPage(pg); doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(...GREY); doc.text(`${D.title} · Seite ${pg} von ${pages}`,105,290,{align:"center"}); }
    saveFile(D.fileName || `repairmobile-${D.file}-${today()}.pdf`, doc.output("blob"), "PDF-Liste bereit");
  }

  /* ---------- Rechnungen: Export (PDF-Liste, CSV, ZIP, DATEV) & Import ---------- */
  const EXF = {
    pdf:{l:"PDF-Liste", s:"PDF", d:"Übersicht aller Belege mit Summen"},
    csv:{l:"CSV (Excel)", s:"CSV", d:"Tabelle mit Netto, MwSt., Brutto und Status"},
    zip:{l:"ZIP-Archiv", s:"ZIP", d:"Alle Belege als einzelne PDFs plus Liste"},
    datev:{l:"DATEV (für Steuerberater)", s:"DATEV", d:"Buchungsstapel zum Einlesen in DATEV"}
  };
  function exportDocsMenu(){
    openPicker("Belege exportieren", Object.entries(EXF).map(([k,v])=>({label:v.l, sub:v.d, v:k})), o=>openExportDocs(o.v));
  }
  let EX=null;
  function exportRows(){
    const pre = EX.year==="alle" ? "" : EX.year + (EX.month ? "-"+EX.month : "");
    const art = EX.fmt==="datev" ? "rechnungen" : EX.art;
    return S.rechnungen.filter(r => !isTest(r) && (art==="rechnungen" ? dTyp(r)==="rechnung" : dTyp(r)!=="rechnung") && r.nr && dStatus(r)!=="entwurf"
        && (EX.fmt!=="datev" || dStatus(r)!=="storniert") && (r.datum||"").startsWith(pre))
      .sort((a,b)=>(a.datum||"").localeCompare(b.datum||"") || (a.nr||"").localeCompare(b.nr||"",undefined,{numeric:true}));
  }
  function datevDefaults(){ const f=S.firma, skr=f.datevSkr||"03";
    return { berater:f.datevBerater||"", mandant:f.datevMandant||"", skr, deb:f.datevDebitor||"10000",
      k19:f.datevKonto19||(skr==="04"?"4400":"8400"), k7:f.datevKonto7||(skr==="04"?"4300":"8300"),
      k0:f.datevKonto0||(f.kleinunternehmer?(skr==="04"?"4185":"8195"):(skr==="04"?"4200":"8200")) }; }
  function openExportDocs(fmt){
    const years=[...new Set([String(new Date().getFullYear()), ...S.rechnungen.map(r=>(r.datum||"").slice(0,4)).filter(Boolean)])].sort().reverse();
    EX = { fmt, art: UI.docSeg==="angebote" ? "angebote" : "rechnungen", year: years[0], month:"", years };
    openSheet("Belege exportieren", "", null, "", { foot:`<button class="btn accent wide" id="exGo">${ico.dl} Exportieren</button>` });
    renderExportBody();
    $("#exGo").onclick = runExport;
  }
  function readDatevForm(){ return { berater:val("dvB"), mandant:val("dvM"), skr:val("dvS")||"03", deb:val("dvD")||"10000", k19:val("dv19"), k7:val("dv7"), k0:val("dv0") }; }
  function renderExportBody(){
    const isD=EX.fmt==="datev"; if(isD && EX.year==="alle") EX.year=EX.years[0];
    const rows=exportRows(), sum=rows.reduce((s,r)=>s+calc(r).brutto,0), dv=EX.dv||datevDefaults();
    $("#sBody").innerHTML = `
      <div class="sec"><h4>${ico.dl}Format</h4>
        <div class="seg">${Object.entries(EXF).map(([k,v])=>`<button type="button" data-exf="${k}" aria-pressed="${EX.fmt===k}">${v.s}</button>`).join("")}</div>
        <p class="help" style="margin:0">${EXF[EX.fmt].d}.</p></div>
      ${isD?"":`<div class="sec"><h4>${ico.doc}Belege</h4><div class="seg"><button type="button" data-exa="rechnungen" aria-pressed="${EX.art==="rechnungen"}">Rechnungen</button><button type="button" data-exa="angebote" aria-pressed="${EX.art==="angebote"}">Angebote &amp; KVA</button></div></div>`}
      <div class="sec"><h4>${ico.cal}Zeitraum</h4><div class="csvrow">
        <select id="exY" class="input" aria-label="Jahr">${isD?"":`<option value="alle" ${EX.year==="alle"?"selected":""}>Alle Jahre</option>`}${EX.years.map(y=>`<option ${EX.year===y?"selected":""}>${y}</option>`).join("")}</select>
        <select id="exM" class="input" aria-label="Monat" ${EX.year==="alle"?"disabled":""}><option value="">Ganzes Jahr</option>${MONTHS.map((n,i)=>`<option value="${pad(i+1)}" ${EX.month===pad(i+1)?"selected":""}>${n}</option>`).join("")}</select></div>
        <div class="lineform" style="border-top:1px solid var(--line);padding-top:10px"><span class="lbl">${rows.length} Beleg${rows.length===1?"":"e"} ohne Entwürfe${isD?" und Stornos":""}</span><strong class="num">${eur(sum)}</strong></div></div>
      ${isD?`<div class="sec"><h4>${ico.table}DATEV-Angaben</h4>
        <p class="help" style="margin:0">Berater- und Mandantennummer bekommen Sie von Ihrem Steuerberater. Die Konten sind Standardwerte – lassen Sie sie beim ersten Mal kurz bestätigen.</p>
        <div class="box">
          <div class="field"><label for="dvB">Beraternummer</label><input id="dvB" inputmode="numeric" placeholder="z. B. 1234567" value="${esc(dv.berater)}"></div>
          <div class="field"><label for="dvM">Mandantennummer</label><input id="dvM" inputmode="numeric" placeholder="z. B. 10001" value="${esc(dv.mandant)}"></div>
          <div class="field"><label for="dvS">Kontenrahmen</label><select id="dvS"><option value="03" ${dv.skr==="03"?"selected":""}>SKR 03</option><option value="04" ${dv.skr==="04"?"selected":""}>SKR 04</option></select></div>
          <div class="field"><label for="dvD">Debitorenkonto</label><input id="dvD" class="mono" inputmode="numeric" value="${esc(dv.deb)}"></div>
          <div class="field"><label for="dv19">Erlöse 19 %</label><input id="dv19" class="mono" inputmode="numeric" value="${esc(dv.k19)}"></div>
          <div class="field"><label for="dv7">Erlöse 7 %</label><input id="dv7" class="mono" inputmode="numeric" value="${esc(dv.k7)}"></div>
          <div class="field"><label for="dv0">${S.firma.kleinunternehmer?"Erlöse § 19 UStG":"Erlöse 0 %"}</label><input id="dv0" class="mono" inputmode="numeric" value="${esc(dv.k0)}"></div>
        </div></div>`:""}`;
    const b=$("#sBody");
    $$("[data-exf]",b).forEach(x=>x.onclick=()=>{ if(EX.fmt==="datev") EX.dv=readDatevForm(); EX.fmt=x.dataset.exf; renderExportBody(); });
    $$("[data-exa]",b).forEach(x=>x.onclick=()=>{ EX.art=x.dataset.exa; renderExportBody(); });
    $("#exY").onchange=()=>{ if(isD) EX.dv=readDatevForm(); EX.year=$("#exY").value; if(EX.year==="alle") EX.month=""; renderExportBody(); };
    $("#exM").onchange=()=>{ if(isD) EX.dv=readDatevForm(); EX.month=$("#exM").value; renderExportBody(); };
    const dvS=$("#dvS"); if(dvS) dvS.onchange=()=>{ const cur=readDatevForm(); const d=datevDefaults(); const skr=cur.skr; const ku=S.firma.kleinunternehmer;
      EX.dv={...cur, k19:skr==="04"?"4400":"8400", k7:skr==="04"?"4300":"8300", k0:ku?(skr==="04"?"4185":"8195"):(skr==="04"?"4200":"8200")}; renderExportBody(); };
    const go=$("#exGo"); if(go){ go.disabled=!rows.length; go.style.opacity=rows.length?"":".5"; go.innerHTML=`${ico.dl} ${EXF[EX.fmt].s} exportieren`; }
  }
  function zeitLabel(){ return EX.year==="alle" ? "alle" : EX.year+(EX.month?"-"+EX.month:""); }
  async function runExport(){
    const rows=exportRows(); if(!rows.length){ toast("Keine Belege in diesem Zeitraum"); return; }
    const z=zeitLabel(), art=EX.fmt==="datev"?"rechnungen":EX.art;
    if(EX.fmt==="csv") return exportDocsCsv(rows, z, art);
    if(EX.fmt==="pdf") return exportDocsPdf(rows, z, art);
    if(EX.fmt==="zip") return exportDocsZip(rows, z, art);
    const dv=readDatevForm();
    if(!/^\d{3,7}$/.test(dv.berater) || !/^\d{1,5}$/.test(dv.mandant)){ toast("Bitte Berater- und Mandantennummer eintragen (nur Ziffern)"); ($("#dvB").value?$("#dvM"):$("#dvB")).focus(); return; }
    setFirma({datevBerater:dv.berater, datevMandant:dv.mandant, datevSkr:dv.skr, datevDebitor:dv.deb, datevKonto19:dv.k19, datevKonto7:dv.k7, datevKonto0:dv.k0});
    exportDatev(rows, dv);
  }
  const num2 = n => (Math.round((+n||0)*100)/100).toFixed(2).replace(".",",");
  function docsCsvText(rows){
    const cell=v=>{ const s=String(v??""); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; };
    const head=["Belegart","Nummer","Datum","Leistungsdatum","Fällig / gültig bis","Kunden-Nr.","Kunde","Kunden-Adresse","Gerät / Betreff","Netto (EUR)","MwSt-Satz (%)","MwSt (EUR)","Brutto (EUR)","Rabatt (%)","Status","Bezahlt am"];
    const lines=[head, ...rows.map(r=>{ const k=kunde(r.kundeId)||{}, c=calc(r);
      return [TYP[dTyp(r)].l, r.nr, deDate(r.datum), deDate(r.leistung||r.datum), deDate(r.faellig), k.id?kundenNr(k):"", k.firma&&k.firma!==k.name?`${k.firma} (${k.name||""})`:(k.name||""), [k.strasse,[k.plz,k.ort].filter(Boolean).join(" ")].filter(Boolean).join(", "), r.geraet||"",
        num2(c.netto), num2(c.p), num2(c.mwst), num2(c.brutto), r.rabatt?num2(r.rabatt):"", DST[dStatus(r)], r.bezahltAm?deDate(r.bezahltAm):""]; })];
    return "﻿"+lines.map(l=>l.map(cell).join(";")).join("\r\n")+"\r\n";
  }
  function exportDocsCsv(rows, zeit, art="rechnungen"){
    saveFile(`repairmobile-${art}-${zeit}.csv`, new Blob([docsCsvText(rows)],{type:"text/csv;charset=utf-8"}), `CSV mit ${rows.length} Beleg${rows.length===1?"":"en"} bereit`);
  }
  function exportDocsPdf(rows, zeit, art="rechnungen"){
    const sum=k=>rows.filter(r=>dStatus(r)!=="storniert").reduce((s,r)=>s+calc(r)[k],0);
    exportListPdf({ title: art==="rechnungen"?"Rechnungsliste":"Angebotsliste", file:`${art}-${zeit}`, fileName:`repairmobile-${art}-${zeit}.pdf`, rows,
      sub: `${S.firma.name?S.firma.name+" · ":""}${zeit==="alle"?"Alle Jahre":zeit.length===4?"Jahr "+zeit:MONTHS[+zeit.slice(5)-1]+" "+zeit.slice(0,4)} · ${rows.length} Belege`,
      cols:[{h:"Nummer",w:28,g:r=>r.nr,b:1},{h:"Datum",w:20,g:r=>deDate(r.datum)},{h:"Kunde",w:50,g:r=>{ const k=kunde(r.kundeId); return [k?.name||"–", r.geraet||""].filter(Boolean).join("\n"); }},{h:"Status",w:24,g:r=>DST[dStatus(r)]},{h:"Netto",w:24,g:r=>eurTxt(calc(r).netto),r:1},{h:"Brutto",w:24,g:r=>eurTxt(calc(r).brutto),r:1}],
      total:[`Summe${rows.some(r=>dStatus(r)==="storniert")?" (ohne Storno)":""}`,"","","",eurTxt(sum("netto")),eurTxt(sum("brutto"))] });
  }
  const safeName = s => String(s||"Beleg").replace(/[\\/:*?"<>|]+/g,"-").replace(/\s+/g,"").replace(/-+/g,"-");
  async function exportDocsZip(rows, zeit, art="rechnungen"){
    if(!window.JSZip || !window.jspdf){ toast("ZIP-Erstellung nicht verfügbar"); return; }
    const go=$("#exGo"); const zip=new window.JSZip(); const used=new Set();
    for(let i=0;i<rows.length;i++){ const r=rows[i];
      if(go) go.textContent=`PDF ${i+1} von ${rows.length} …`;
      await new Promise(res=>setTimeout(res,0));
      let name=safeName(r.nr)+".pdf"; while(used.has(name)) name=name.replace(/\.pdf$/,"_2.pdf"); used.add(name);
      try{ zip.file(name, buildPdfDoc(r).output("arraybuffer")); }catch(e){ toast(`PDF für ${r.nr} fehlgeschlagen`); }
    }
    zip.file(`Belegliste-${zeit}.csv`, docsCsvText(rows));
    const blob=await zip.generateAsync({type:"blob", compression:"DEFLATE"});
    if(go) go.innerHTML=`${ico.dl} ZIP exportieren`;
    saveFile(`repairmobile-${art}-${zeit}.zip`, blob, `ZIP mit ${rows.length} PDF${rows.length===1?"":"s"} bereit`);
  }
  function toCp1252(str){
    const map={"€":0x80,"‚":0x82,"ƒ":0x83,"„":0x84,"…":0x85,"†":0x86,"‡":0x87,"ˆ":0x88,"‰":0x89,"Š":0x8A,"‹":0x8B,"Œ":0x8C,"Ž":0x8E,"‘":0x91,"’":0x92,"“":0x93,"”":0x94,"•":0x95,"–":0x96,"—":0x97,"˜":0x98,"™":0x99,"š":0x9A,"›":0x9B,"œ":0x9C,"ž":0x9E,"Ÿ":0x9F};
    const out=new Uint8Array(str.length); let n=0;
    for(const ch of str){ const c=ch.codePointAt(0); out[n++] = map[ch] ?? (c<256 && !(c>=0x80&&c<0xA0) ? c : 0x3F); }
    return out.slice(0,n);
  }
  function exportDatev(rows, dv){
    const y=EX.year, m=EX.month, now=new Date();
    const last = m ? new Date(+y, +m, 0).getDate() : 31;
    const from = m ? `${y}${m}01` : `${y}0101`, to = m ? `${y}${m}${pad(last)}` : `${y}1231`;
    const stamp=`${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}000`;
    const q=v=>`"${String(v??"").replace(/"/g,'""')}"`;
    const header=[q("EXTF"),700,21,q("Buchungsstapel"),13,stamp,"",q("RE"),q(""),q(""),dv.berater,dv.mandant,`${y}0101`,4,from,to,q(`Ausgangsrechnungen ${m?MONTHS[+m-1]+" ":""}${y}`.slice(0,30)),q(""),1,0,0,q("EUR"),"",q(""),"","",q(dv.skr),"","","",q("")].join(";");
    const cols=["Umsatz (ohne Soll/Haben-Kz)","Soll/Haben-Kennzeichen","WKZ Umsatz","Kurs","Basis-Umsatz","WKZ Basis-Umsatz","Konto","Gegenkonto (ohne BU-Schlüssel)","BU-Schlüssel","Belegdatum","Belegfeld 1","Belegfeld 2","Skonto","Buchungstext"].join(";");
    const lines=[header, cols];
    for(const r of rows){ const c=calc(r); if(!c.brutto) continue;
      const konto = c.p>=10 ? dv.k19 : c.p>0 ? dv.k7 : dv.k0;
      const k=kunde(r.kundeId);
      const beleg=String(r.nr||"").replace(/[^A-Za-z0-9$&%*+\-/]/g,"").slice(0,36);
      const text=[k?.name, r.geraet].filter(Boolean).join(", ").slice(0,60);
      lines.push([num2(Math.abs(c.brutto)), c.brutto<0?q("H"):q("S"), q("EUR"), "", "", "", dv.deb, konto, "", r.datum.slice(8,10)+r.datum.slice(5,7), q(beleg), "", "", q(text)].join(";"));
    }
    const bytes=toCp1252(lines.join("\r\n")+"\r\n");
    saveFile(`EXTF_Buchungsstapel_${safeName(S.firma.name||"RepairMobile")}_${y}${m||""}.csv`, new Blob([bytes],{type:"text/csv"}), `DATEV-Datei mit ${lines.length-2} Buchung${lines.length===3?"":"en"} bereit`);
  }

  /* --- Rechnungen importieren (z. B. sevdesk-Export „CSV (Excel)“) --- */
  IMPORT_FIELDS.rechnungen = [
    ["nr","Rechnungsnr.",["rechnungsnummer","rechnungsnr","rechnungnr","belegnummer","belegnr","invoicenumber","nummer","nr"]],
    ["datum","Datum",["rechnungsdatum","belegdatum","datum","date","erstelltam"]],
    ["leistung","Leistungsdatum",["leistungsdatum","lieferdatum","leistungszeitraum"]],
    ["faellig","Fällig am",["faelligkeit","faelligam","faelligkeitsdatum","zahlungsziel","faelligbis"]],
    ["kundennr","Kunden-Nr.",["kundennr","kundennummer","kndnr","kdnr","kontaktnr"]],
    ["kunde","Kunde",["kunde","kontakt","kundenname","kontaktname","empfaenger","rechnungsempfaenger","name","firma","organisation"]],
    ["betreff","Betreff",["betreff","titel","kopftext","beschreibung","bezeichnung","header"]],
    ["netto","Netto",["nettobetrag","betragnetto","netto","summenetto","gesamtnetto","nettosumme"]],
    ["mwst","MwSt.",["steuerbetrag","mwst","umsatzsteuer","ustbetrag","steuer","mwstbetrag","ust"]],
    ["satz","Steuersatz",["steuersatz","mwstsatz","ustsatz","steuersatzprozent"]],
    ["brutto","Brutto",["bruttobetrag","betragbrutto","brutto","summebrutto","gesamtbrutto","gesamtbetrag","betrag","rechnungsbetrag","bruttosumme"]],
    ["offen","Offen",["offenerbetrag","offen","restbetrag","ausstehend","offenbetrag"]],
    ["status","Status",["status","zahlungsstatus","rechnungsstatus"]],
    ["bezahltAm","Bezahlt am",["bezahltam","zahlungsdatum","bezahltdatum","zahldatum"]],
    ["art","Belegart",["belegart","rechnungsart","rechnungstyp","typ","art"]]
  ];
  function parseDateAny(v){ v=String(v||"").trim(); let m;
    if((m=v.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
    if((m=v.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{2,4})/))){ const y=m[3].length===2?"20"+m[3]:m[3]; return `${y}-${pad(+m[2])}-${pad(+m[1])}`; }
    return ""; }
  const money = v => { const t=String(v||"").trim(); if(!t) return null; const n=parseNum(t.replace(/[^\d,.\-]/g,"")); return isNaN(n)?null:n; };
  function docRecords(rows, map){
    const get=(r,k)=> map[k]!=null ? (r[map[k]]||"").trim() : "";
    const out=[]; let storno=0, drafts=0;
    for(const r of rows){
      const nr=get(r,"nr"), datum=parseDateAny(get(r,"datum"));
      let brutto=money(get(r,"brutto")), netto=money(get(r,"netto")), mw=money(get(r,"mwst")), satz=money(get(r,"satz")), offen=money(get(r,"offen"));
      const st=normH(get(r,"status")), art=normH(get(r,"art"));
      if(!nr && !datum) continue;
      if(/entwurf|draft/.test(st) || !nr){ drafts++; continue; }
      if(/gutschrift|storno|korrektur/.test(art) || (brutto!=null && brutto<0)){ storno++; continue; }
      if(brutto==null && netto!=null) brutto = mw!=null ? netto+mw : satz!=null ? netto*(1+satz/100) : netto;
      if(brutto==null) continue;
      if(satz==null){ if(netto && Math.abs(netto)>0.004){ const raw=(brutto/netto-1)*100; satz=[0,7,19].reduce((a,b)=>Math.abs(b-raw)<Math.abs(a-raw)?b:a); if(Math.abs(satz-raw)>1.5) satz=Math.round(raw); } else satz = S.firma.kleinunternehmer ? 0 : 19; }
      let status="offen";
      if(/storn|cancel/.test(st)) status="storniert";
      else if(/teil/.test(st)) status="offen";
      else if(/bezahlt|paid|beglichen|ausgeglichen|erledigt/.test(st)) status="bezahlt";
      else if(!st && offen!=null) status = Math.abs(offen)<0.005 ? "bezahlt" : "offen";
      out.push({ nr, datum: datum||today(), leistung: parseDateAny(get(r,"leistung")), faellig: parseDateAny(get(r,"faellig")), kundennr:get(r,"kundennr"), kunde:get(r,"kunde"), betreff:get(r,"betreff"),
        brutto:r2(brutto), satz, status, bezahltAm: status==="bezahlt" ? parseDateAny(get(r,"bezahltAm")) : "" });
    }
    return {recs:out, storno, drafts};
  }
  function seqNo(nr, year){ const nums=(String(nr).match(/\d+/g)||[]).map(Number).filter(n=>n!==+year && n<100000); return nums.length ? Math.max(...nums) : 0; }
  function previewDocImport(fname, rows){
    if(rows.length<2){ toast("Die Datei enthält keine Datenzeilen"); return; }
    let hi=0, map={}; for(let i=0;i<Math.min(5,rows.length-1);i++){ const m=mapHeader("rechnungen", rows[i]); if(Object.keys(m).length>Object.keys(map).length){ map=m; hi=i; } }
    if(map.nr==null || (map.brutto==null && map.netto==null)){ toast("Spalten „Rechnungsnummer“ und „Betrag“ nicht gefunden"); return; }
    const {recs, storno, drafts}=docRecords(rows.slice(hi+1), map);
    if(!recs.length){ toast("Keine importierbaren Rechnungen gefunden"); return; }
    const exists=r=>S.rechnungen.some(d=>d.nr && normH(d.nr)===normH(r.nr));
    const findK=r=> (r.kundennr && S.kunden.find(k=>String(kundenNr(k))===String(r.kundennr))) || (r.kunde && S.kunden.find(k=>normH(k.name)===normH(r.kunde)||normH(k.firma)===normH(r.kunde)));
    const neu=recs.filter(r=>!exists(r)), dup=recs.length-neu.length;
    const newKunden=new Set(neu.filter(r=>r.kunde && !findK(r)).map(r=>normH(r.kunde))).size;
    const y=new Date().getFullYear(), seqMax=Math.max(0,...neu.filter(r=>r.datum.startsWith(String(y))).map(r=>seqNo(r.nr,y)));
    const ownMax=nrMax(S.rechnungen.filter(echteRe), "rechnung");
    const suggest = seqMax ? Math.max(seqMax, ownMax)+1 : 0;
    const sum=neu.reduce((s,r)=>s+r.brutto,0);
    const chips=IMPORT_FIELDS.rechnungen.filter(([k])=>map[k]!=null).map(([k,l])=>`<span class="mapchip"><b>${esc(l)}</b><span>← ${esc(rows[hi][map[k]])}</span></span>`).join("");
    const prev=recs.slice(0,8).map(r=>`<div class="ir"><span class="mono jobnr">${esc(r.nr)}</span><b>${esc(r.kunde||"Ohne Kunde")}</b><span class="num">${eur(r.brutto)}</span><small>${deDate(r.datum)} · ${DST[r.status]}${r.satz?` · ${numIn(r.satz)} % MwSt.`:""}${exists(r)?" · schon vorhanden":""}</small></div>`).join("");
    openSheet("Rechnungen importieren", `
      <div class="card"><h4>${ico.table}${esc(fname)}</h4><span style="color:var(--muted)">${recs.length} Rechnung${recs.length===1?"":"en"} erkannt · ${eur(sum)} brutto (neu)${drafts?` · ${drafts} Entwürfe übersprungen`:""}${storno?` · ${storno} Gutschriften/Stornos übersprungen`:""}.</span></div>
      <div class="group"><span class="glabel">Erkannte Spalten</span><div class="mapgrid">${chips}</div></div>
      <div class="group"><span class="glabel">Vorschau${recs.length>8?` (erste 8 von ${recs.length})`:""}</span><div class="box imprev">${prev}</div></div>
      <div class="card" style="gap:8px">
        <span>${neu.length} neu${dup?`, ${dup} schon vorhanden (werden übersprungen)`:""}${newKunden?` · ${newKunden===1?"1 neuer Kunde wird":newKunden+" neue Kunden werden"} angelegt`:""}.</span>
        ${suggest?`<div class="lineform" style="border-top:1px solid var(--line);padding-top:10px"><span><b style="font-weight:600">Nummern fortsetzen</b><br><small style="color:var(--muted)">Neue Rechnungen in der Werkbank starten mit ${esc(fmtNr("rechnung",suggest))}, damit sie an Ihre sevdesk-Nummern anschließen.</small></span><input type="checkbox" class="toggle" id="imSeq" checked></div>`:""}
        <p class="help" style="margin:0">Übernommen werden Nummer, Datum, Kunde, Betrag, Steuersatz und Status. Die einzelnen Positionen stehen nicht in der sevdesk-Liste – jede Rechnung bekommt eine Sammelposition. Die Original-PDFs aus sevdesk bleiben Ihre Belege.</p></div>
    `, null, "", { foot:`<button class="btn accent wide" id="imGo" ${neu.length?"":"disabled style='opacity:.5'"}>${ico.upl} ${neu.length} Rechnung${neu.length===1?"":"en"} importieren</button>` });
    $("#imGo").onclick=()=>{
      const createdK=new Map(), docs=[], kunden=[];
      for(const r of neu){
        let k=findK(r);
        if(!k && r.kunde){ const key=normH(r.kunde); k=createdK.get(key); if(!k){ k={id:uid(), nr:r.kundennr||nextKundenNr(), name:r.kunde, created:today()}; createdK.set(key,k); upsertLocal("kunden",k); kunden.push(k); } }
        const bez = r.betreff || `Leistungen gemäß Rechnung ${r.nr}`;
        docs.push({ id:uid(), typ:"rechnung", nr:r.nr, status:r.status, kundeId:k?.id||"", auftragId:"", geraet:r.betreff||"", imei:"", datum:r.datum, leistung:r.leistung||r.datum, faellig:r.faellig||r.datum,
          positionen:[{bez, menge:1, einheit:"psch.", preis:r.brutto}], mwst:r.satz, brutto:true, rabatt:0, notiz:"", importiert:true, bezahltAm:r.bezahltAm||"",
          verlauf:[{t:nowStamp(), e:`Importiert aus ${fname}`}], created:nowStamp() });
      }
      docs.forEach(d=>upsertLocal("rechnungen",d));
      const seq=$("#imSeq"); if(suggest && seq && seq.checked) S.firma={...S.firma, reStart:suggest, reStartYear:y};
      lsSave(); closeSheet(); UI.view="rechnungen"; UI.docSeg="rechnungen"; UI.docFilter="alle"; render();
      if(mode==="db") (async()=>{ try{ if(suggest && seq && seq.checked) await dbRefs.firma.set(S.firma);
        for(const k of kunden){ const {id,...b}=k; await dbRefs.kunden.doc(id).set(b); }
        for(const d of docs){ const {id,...b}=d; await dbRefs.rechnungen.doc(id).set(b); } }catch(e){ toast("Import teilweise nicht gespeichert – bitte erneut importieren"); } })();
      toast(`${docs.length} Rechnung${docs.length===1?"":"en"} importiert${kunden.length?`, ${kunden.length} Kunde${kunden.length===1?"":"n"} angelegt`:""}`);
    };
  }

  /* ---------- Datensicherung ---------- */
  const BACKUP_APP = "repairmobile-werkbank";
  async function exportBackup(){
    const belegBilder={}; for(const x of S.ausgaben) if(x.bild){ const b=await BILD.get(x.id); if(b) belegBilder[x.id]=b; }
    for(const a of S.auftraege) for(const f of (a.fotos||[])){ const b=await BILD.get(f.id); if(b) belegBilder[f.id]=b; }
    const data = { app:BACKUP_APP, version:2, exportiert:nowStamp(), firma:{...S.firma, geminiApiKey:undefined, kiCfg:undefined}, kunden:S.kunden, auftraege:S.auftraege, rechnungen:S.rechnungen, teile:S.teile, ausgaben:S.ausgaben, belegBilder };
    const filename = `repairmobile-backup-${today()}.json`;
    saveFile(filename, new Blob([JSON.stringify(data, null, 2)], {type:"application/json"}), `Backup gespeichert: ${filename}`);
  }
  function importBackup(event){
    const input = event.target; const file = input.files && input.files[0];
    if(!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      input.value = "";
      let data;
      try{ data = JSON.parse(rd.result); }catch(e){ toast("Die Datei ist kein gültiges Backup (kein JSON)"); return; }
      if(!data || typeof data!=="object" || Array.isArray(data) || (data.app && data.app!==BACKUP_APP)){ toast("Diese Datei ist kein RepairMobile-Backup"); return; }
      const clean = { exportiert: data.exportiert || "", firma: (data.firma && typeof data.firma==="object" && !Array.isArray(data.firma)) ? data.firma : {} };
      clean.belegBilder = (data.belegBilder && typeof data.belegBilder==="object" && !Array.isArray(data.belegBilder)) ? data.belegBilder : {};
      for(const c of COLLS) clean[c] = Array.isArray(data[c]) ? data[c].filter(o => o && typeof o==="object" && typeof o.id==="string" && o.id) : [];
      if(!Object.keys(clean.firma).length && COLLS.every(c=>!clean[c].length)){ toast("Das Backup enthält keine Daten"); return; }
      UI.pendingImport = clean; UI.view = "mehr"; render();
      $("#backupFile")?.closest(".card")?.scrollIntoView({block:"center", behavior:"smooth"});
    };
    rd.onerror = () => toast("Datei konnte nicht gelesen werden");
    rd.readAsText(file);
  }
  async function applyBackup(data){
    if(!data) return;
    UI.pendingImport = null;
    S.firma = {...data.firma, geminiApiKey: data.firma.geminiApiKey || S.firma.geminiApiKey || "", geminiModel: data.firma.geminiModel || S.firma.geminiModel || "", kiCfg: data.firma.kiCfg || S.firma.kiCfg, kiAnbieter: data.firma.kiAnbieter || S.firma.kiAnbieter};
    const before={}; for(const c of COLLS) before[c]=S[c].map(x=>x.id);
    for(const c of COLLS) S[c] = data[c].map(o=>({...o}));
    try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){ speicherVoll(e); }
    render();
    if(cloudOn()){ for(const c of COLLS){ const keep=new Set(S[c].map(x=>x.id)); before[c].filter(id=>!keep.has(id)).forEach(id=>cloudQueue(c, id, null, true)); }
      const now=Date.now(); for(const c of COLLS) S[c].forEach(x=>x._upd=now); S.firma._upd=now; cloudQueueAll(); }
    for(const [id,b] of Object.entries(data.belegBilder||{})) if(b && typeof b.data==="string" && /^data:/.test(b.data)) await BILD.put(id, {typ:b.typ, data:b.data, name:b.name, size:b.size});
    if(mode==="db"){
      toast("Wiederherstellen läuft …");
      try{
        await dbRefs.firma.set(S.firma);
        for(const c of COLLS){
          const keep = new Set(data[c].map(o=>o.id));
          const cur = await dbRefs[c].get();
          for(const d of cur.docs) if(!keep.has(d.id)) await dbRefs[c].doc(d.id).delete();
          for(const o of data[c]){ const {id, ...body} = o; await dbRefs[c].doc(id).set(body); }
        }
      }catch(e){ toast("Wiederherstellen unvollständig – bitte erneut versuchen"); return; }
    }
    toast(`Backup wiederhergestellt: ${S.kunden.length} Kunden, ${S.auftraege.length} Aufträge, ${S.rechnungen.length} Belege, ${S.ausgaben.length} Ausgaben`);
  }


  /* ---------- Header: Suche, Menü, Tour ---------- */
  const ICON_DOTS = {
    teile:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
    text:ico.text, backup:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
    design:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.9 1.2-1.7-.4-1 .3-2.3 1.6-2.3H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/></svg>',
    help:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.8M12 17.3h.01"/></svg>',
    example:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.2l1.2-5.6L4 8.8l5.6-.6z"/></svg>'
  };
  function gotoGroup(id){ closeMenu(); UI.mopen=id; UI.view="mehr"; render(); requestAnimationFrame(()=>{ const g=$("#"+id); if(g){ g.scrollIntoView({block:"start",behavior:"smooth"}); } }); }
  function openMenu(){
    const m=$("#menu"), items=[
      {k:"teile", l:"Ersatzteile & Lager", f:()=>gotoGroup("grpTeile")},
      {k:"text", l:"Textbausteine", f:()=>{ closeMenu(); openTexte(); }},
      {k:"design", l:"Design & PDF-Layout", f:()=>gotoGroup("grpDesign")},
      {k:"backup", l:"Datensicherung", f:()=>gotoGroup("grpBackup")},
      ...(S.auftraege.length?[]:[{k:"example", l:"Beispiel-Daten laden", f:()=>{ closeMenu(); loadExamples(); }}]),
      {hr:true},
      {k:"help", l:"Tour-Hilfe", f:()=>{ closeMenu(); startTour(UI.view); }}
    ];
    m.innerHTML=items.map((it,i)=>it.hr?"<hr>":`<button role="menuitem" data-mi="${i}">${ICON_DOTS[it.k]}${esc(it.l)}</button>`).join("");
    m.onclick=e=>{ const b=e.target.closest("[data-mi]"); if(b) items[+b.dataset.mi].f(); };
    const top=$(".top").getBoundingClientRect().bottom; m.style.top=(top+6)+"px";
    m.hidden=false; $("#mscrim").hidden=false; $("#btnMenu").setAttribute("aria-expanded","true");
    m.querySelector("button")?.focus();
  }
  function closeMenu(){ $("#menu").hidden=true; $("#mscrim").hidden=true; $("#btnMenu").setAttribute("aria-expanded","false"); }
  $("#btnMenu").onclick=()=>{ closeMenu(); if(UI.view==="mehr"){ switchView(UI.lastTab||"home"); } else { UI.lastTab=UI.view; switchView("mehr"); } };
  $("#mscrim").onclick=closeMenu;
  $("#btnSearch").onclick=()=>openSearch();
  document.addEventListener("keydown", e=>{ if(e.key!=="Escape") return; if(!$("#tour").hidden) endTour(); else if(!$("#menu").hidden) closeMenu(); });

  /* recents for the search sheet */
  function getRecent(){ try{ return JSON.parse(localStorage.getItem("rm-recent")||"[]"); }catch(e){ return []; } }
  function pushRecent(t,id){ const list=[{t,id}, ...getRecent().filter(x=>!(x.t===t&&x.id===id))].slice(0,8); try{ localStorage.setItem("rm-recent", JSON.stringify(list)); }catch(e){} }

  function hl(text, q){ const s=esc(text); if(!q) return s; const i=String(text).toLowerCase().indexOf(q); if(i<0) return s; return esc(String(text).slice(0,i))+"<mark>"+esc(String(text).slice(i,i+q.length))+"</mark>"+esc(String(text).slice(i+q.length)); }
  function sRow(type, id, title, sub, pill, q){
    const icon={job:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/></svg>', kunde:ico.user, doc:ico.doc, termin:ico.cal}[type];
    return `<button class="srow" data-st="${type==="termin"?"job":type}" data-sid="${id}"><span class="sicon si-${type}">${icon}</span><span style="min-width:0"><b>${hl(title,q)}</b><small>${hl(sub,q)}</small></span>${pill?`<span class="pill s-${pill[0]}">${pill[1]}</span>`:"<span></span>"}${ico.right}</button>`;
  }
  const rowJob = (a,q,asTermin) => sRow(asTermin?"termin":"job", a.id, a.geraet||"Gerät", asTermin ? `${longDate(a.termin)}${a.termin.length>10?", "+a.termin.slice(11,16)+" Uhr":""} · ${kName(a.kundeId)}` : `#${a.nr} · ${kName(a.kundeId)}`, [a.status, STATUS[a.status].l], q);
  const rowKunde = (k,q) => sRow("kunde", k.id, k.name, [k.tel, k.mail, [k.plz,k.ort].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "Kunde", null, q);
  const rowDoc = (r,q) => { const st=dStatus(r); return sRow("doc", r.id, r.nr || `${TYP[dTyp(r)].l} (Entwurf)`, `${kName(r.kundeId)} · ${eur(calc(r).brutto)}`, [st, DST[st]], q); };
  function searchResults(raw){
    const q=raw.trim().toLowerCase();
    const grp=(t,rows)=>rows.length?`<div class="group"><span class="glabel">${t}</span><div class="slist">${rows.join("")}</div></div>`:"";
    if(!q){
      const rec=getRecent().map(x=> x.t==="job" ? (S.auftraege.find(a=>a.id===x.id)&&rowJob(S.auftraege.find(a=>a.id===x.id))) : x.t==="doc" ? (S.rechnungen.find(r=>r.id===x.id)&&rowDoc(S.rechnungen.find(r=>r.id===x.id))) : (kunde(x.id)&&rowKunde(kunde(x.id)))).filter(Boolean);
      const next=S.auftraege.filter(a=>a.termin && a.termin.slice(0,10)>=today() && a.status!=="abgeholt").sort((a,b)=>a.termin.localeCompare(b.termin)).slice(0,5).map(a=>rowJob(a,"",true));
      const out=grp("Zuletzt",rec)+grp("Nächste Termine",next);
      return out || `<div class="empty"><p>Suchen Sie nach Gerät, Auftragsnummer, IMEI, Kunde, Telefonnummer, Rechnungsnummer oder Datum (z. B. 13.10.).</p></div>`;
    }
    const has=(...v)=>v.filter(Boolean).join(" ").toLowerCase().includes(q);
    const jobs=S.auftraege.filter(a=>has(a.geraet,a.nr,a.problem,a.imei,a.zubehoer,kName(a.kundeId))).slice(0,20).map(a=>rowJob(a,q));
    const ter=S.auftraege.filter(a=>a.termin && has(deDate(a.termin), longDate(a.termin), a.termin.slice(11,16))).sort((a,b)=>a.termin.localeCompare(b.termin)).slice(0,20).map(a=>rowJob(a,q,true));
    const kun=S.kunden.filter(k=>has(k.name,k.firma,k.tel,k.mail,k.strasse,k.ort,k.plz)).slice(0,20).map(k=>rowKunde(k,q));
    const docs=S.rechnungen.filter(r=>has(r.nr,TYP[dTyp(r)].l,r.geraet,kName(r.kundeId))).slice(0,20).map(r=>rowDoc(r,q));
    const out=grp("Aufträge",jobs)+grp("Termine",ter)+grp("Kunden",kun)+grp("Rechnungen & Angebote",docs);
    return out || `<div class="empty"><p>Nichts gefunden für „${esc(raw.trim())}“.</p></div>`;
  }
  function openSearch(){
    closeMenu();
    openSheet("Suchen", `<label class="ssearch">${ico.search}<input id="sq" type="search" placeholder="Aufträge, Kunden, Termine suchen…" autocomplete="off" enterkeyhint="search"></label><div id="sres" style="display:flex;flex-direction:column;gap:16px">${searchResults("")}</div>`, null, "", {cancelLabel:"Schließen"});
    const inp=$("#sq"); let sqT=0;   // v76: Suche erst nach kurzer Tipp-Pause ausführen
    inp.oninput=()=>{ clearTimeout(sqT); sqT=setTimeout(()=>{ const res=$("#sres"); if(res && inp.isConnected) res.innerHTML=searchResults(inp.value); }, 160); };
    $("#sres").onclick=e=>{ const b=e.target.closest("[data-sid]"); if(!b) return; const t=b.dataset.st, id=b.dataset.sid; if(t==="job") openJobDetail(id); else if(t==="doc") openDoc(id); else openKunde(id); };
    setTimeout(()=>inp.focus(), 280);
  }

  /* guided tour with speech bubbles */
  const TOURS = {
    home:[
      {sel:"#main .kpis", t:"Auf einen Blick", x:"Offene Rechnungen, Umsatz des Monats und laufende Aufträge. Tippen Sie eine Karte an, um direkt zur Liste zu springen."},
      {sel:"#main .qgrid", t:"Schnellaktionen", x:"Die häufigsten Aufgaben mit einem Tipp: Rechnung, Auftrag, Kunde oder Beleg per Foto."},
      {sel:"#btnAdd", t:"Neu anlegen", x:"Mit dem + oben legen Sie in jeder Ansicht direkt etwas Neues an. Hier auf der Übersicht wählen Sie aus: Auftrag, Rechnung, Angebot, Kunde oder Beleg."},
      {sel:"#btnSearch", t:"Alles finden", x:"Die Lupe durchsucht Aufträge, Kunden, Termine und Rechnungen auf einmal – auch nach IMEI oder Datum."},
      {sel:"#btnMenu", t:"Einstellungen", x:"Das Zahnrad öffnet Firmendaten, Ersatzteile, Textbausteine, Datensicherung und die Tour-Hilfe."}
    ],
    auftraege:[
      {sel:"#btnAdd", t:"Neuen Auftrag erstellen", x:"Tippen Sie hier, um ein Gerät anzunehmen – mit Kunde, Fehlerbeschreibung, Termin und Ersatzteilen."},
      {sel:"#main .chips", t:"Aufträge filtern", x:"Wechseln Sie zwischen offenen, abholbereiten und abgeholten Aufträgen."},
      {sel:"#main [data-job]", t:"Auftrag öffnen", x:"Im Auftrag ändern Sie den Status, tragen „Heute repariert“ ein und erstellen Rechnung oder Kostenvoranschlag."},
      {sel:"#btnSearch", t:"Alles finden", x:"Die Lupe durchsucht Aufträge, Kunden, Termine und Rechnungen auf einmal – auch nach IMEI oder Datum."},
      {sel:"#btnMenu", t:"Einstellungen", x:"Das Zahnrad öffnet Firmendaten, Ersatzteile, Textbausteine, Datensicherung und die Tour-Hilfe."}
    ],
    kalender:[
      {sel:"#main .grid", t:"Monatsübersicht", x:"Blaue Punkte sind Termine, grüne Punkte Reparaturen, graue Abholungen. Tippen Sie auf einen Tag."},
      {sel:"#main .calhead", t:"Monat wechseln", x:"Mit den Pfeilen blättern Sie, „Heute“ springt zurück zum aktuellen Tag."},
      {sel:"#dayList", t:"Tagesübersicht", x:"Alles, was am gewählten Tag ansteht oder erledigt wurde. Tippen öffnet den Auftrag."},
      {sel:"#btnAdd", t:"Termin anlegen", x:"Legt einen neuen Auftrag mit Termin direkt am gewählten Tag an."}
    ],
    rechnungen:[
      {sel:"#main .seg", t:"Rechnungen und Angebote", x:"Oben wechseln Sie zwischen Rechnungen, Angeboten & Kostenvoranschlägen und Ihren Ausgaben."},
      {sel:"#main .tri", t:"Auf einen Blick", x:"Wie viel noch offen ist, was überfällig ist und was schon bezahlt wurde."},
      {sel:"#main [data-doc]", t:"Beleg öffnen", x:"Übersicht mit Blatt-Ansicht, PDF zum Teilen, Verlauf und Status."},
      {sel:"#btnAdd", t:"Neues Dokument", x:"Mit dem + legen Sie eine Rechnung oder ein Angebot an – passend zur Liste, in der Sie gerade sind."}
    ],
    kunden:[
      {sel:"#main .search", t:"Kunden finden", x:"Nach Name, Telefonnummer oder E-Mail filtern."},
      {sel:"#main [data-kunde]", t:"Kunde öffnen", x:"Kontakt, Rechnungsadresse und alle Aufträge und Belege dieses Kunden."},
      {sel:"#btnAdd", t:"Kunde anlegen", x:"Neue Kunden legen Sie hier an – oder direkt beim Auftrag."}
    ],
    mehr:[
      {sel:"#main [data-act=firma]", t:"Firmendaten", x:"Name, Adresse, Bankverbindung, Steuernummer und Logo für Ihre Belege."},
      {sel:"#grpTexte", t:"Textbausteine", x:"Garantie-Hinweis und Haftungsausschluss, die automatisch auf Ihre Belege kommen."},
      {sel:"#grpDesign", t:"Design & Layout", x:"PDF-Design, Akzentfarbe der Belege und der „BEZAHLT“-Stempel. Hell oder dunkel stellen Sie unter „Erscheinungsbild“ ein."},
      {sel:"#grpBackup", t:"Datensicherung", x:"Backup herunterladen und wiederherstellen. Den CSV-Export für den Steuerberater finden Sie direkt darunter."}
    ]
  };
  let TS=null;
  function startTour(view){
    if(!$("#sheet").hidden) closeSheet();
    const steps=(TOURS[view]||[]).filter(s=>{ const el=$(s.sel); return el && el.getClientRects().length>0; });   // nur sichtbare Ziele if(!steps.length){ toast("Für diese Ansicht gibt es noch keine Tour"); return; }
    TS={view, steps, i:0}; $("#tour").hidden=false; showStep();
  }
  function endTour(){ if(TS){ try{ localStorage.setItem("rm-tour-"+TS.view,"1"); }catch(e){} } TS=null; $("#tour").hidden=true; }
  function showStep(){
    const st=TS.steps[TS.i], n=TS.steps.length, el=$(st.sel), ring=$("#tRing"), bub=$("#tBub"), tour=$("#tour");
    bub.innerHTML=`<div class="t-head"><span class="t-num">${TS.i+1}</span><h3 id="tTitle">${esc(st.t)}</h3><button class="t-x" id="tX" aria-label="Tour beenden">×</button></div>
      <p>${esc(st.x)}</p><div class="t-foot"><span>${TS.i+1} von ${n}</span>${TS.i?`<button class="t-back" id="tBack">Zurück</button>`:""}<button class="t-next" id="tNext">${TS.i===n-1?"Fertig":"Weiter"}</button></div>
      <div class="t-dots">${TS.steps.map((_,i)=>`<i class="${i===TS.i?"on":""}"></i>`).join("")}</div>`;
    $("#tX").onclick=endTour; $("#tNext").onclick=()=>{ if(TS.i<n-1){ TS.i++; showStep(); } else endTour(); };
    const tb=$("#tBack"); if(tb) tb.onclick=()=>{ TS.i--; showStep(); };
    const fixed = el && getComputedStyle(el).position==="fixed" || el?.closest(".top,.tabs");
    if(el && !fixed){ const r0=el.getBoundingClientRect(); if(r0.top<80 || r0.bottom>innerHeight-180) el.scrollIntoView({block:"center"}); }
    requestAnimationFrame(()=>{
      if(!el){ tour.classList.add("noring"); ring.hidden=true; bub.style.top=Math.max(80,(innerHeight-bub.offsetHeight)/2)+"px"; return; }
      tour.classList.remove("noring"); ring.hidden=false;
      const r=el.getBoundingClientRect(), pad=6, maxH=Math.min(r.height+pad*2, innerHeight*.45);
      Object.assign(ring.style,{left:(r.left-pad)+"px", top:(r.top-pad)+"px", width:(r.width+pad*2)+"px", height:maxH+"px", borderRadius: el.matches("#fab,.iconbtn")?"50%":"18px"});
      const bh=bub.offsetHeight, below=innerHeight-(r.top-pad+maxH);
      bub.style.top = (below > bh+24 ? (r.top-pad+maxH+14) : Math.max(12, r.top-pad-bh-14)) + "px";
      $("#tNext").focus();
    });
  }
  window.addEventListener("resize", ()=>{ if(TS) showStep(); });


  /* tab bar shrinks while scrolling down, expands when scrolling up */
  (()=>{ let last=window.scrollY, ticking=false; const bar=$("#tabs");
    const upd=()=>{ const y=window.scrollY, d=y-last;
      if(y<24) bar.classList.remove("compact");
      else if(d>6) bar.classList.add("compact");
      else if(d<-6) bar.classList.remove("compact");
      if(Math.abs(d)>6||y<24) last=y; ticking=false; };
    window.addEventListener("scroll", ()=>{ if(!ticking){ ticking=true; requestAnimationFrame(upd); } }, {passive:true});
    bar.addEventListener("click", ()=>bar.classList.remove("compact"));
  })();

  /* ===================== v49: Zustandsfotos ===================== */
  let JF=null;
  const jfNow = () => { const d=new Date(); return `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const jfStamp = ts => ts ? `${deDate(ts.slice(0,10))}${ts.length>10?" "+ts.slice(11,16):""}` : "";
  const ICO_CAM = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
  function jfInit(a){ JF={list:(a?.fotos||[]).map(f=>({...f})), neu:new Map(), weg:[]}; jfRender(); }
  function jfRender(){
    const g=$("#jfGrid"); if(!g || !JF) return;
    g.innerHTML = JF.list.map((f,i)=>{ const n=JF.neu.get(f.id);
      return `<div class="jf" data-jfo="${i}">${n?`<span class="jfimg" style="background-image:url('${n.data}')"></span>`:`<span class="jfimg" data-thumb="${f.id}"></span>`}<small>${jfStamp(f.ts).slice(-5)}</small><button type="button" class="jfx" data-jfx="${i}" aria-label="Foto entfernen">×</button></div>`; }).join("")
      + (JF.list.length<4 ? `<button type="button" class="jf add" id="jfAdd">${ICO_CAM}<span>${JF.list.length?"Weiteres":"Foto"}</span></button>` : "");
    fillThumbs(g);
    g.onclick = async e => {
      const x=e.target.closest("[data-jfx]"); if(x){ const f=JF.list[+x.dataset.jfx]; JF.list.splice(+x.dataset.jfx,1); if(JF.neu.has(f.id)) JF.neu.delete(f.id); else JF.weg.push(f.id); jfRender(); return; }
      if(e.target.closest("#jfAdd")) return jfPick();
      const o=e.target.closest("[data-jfo]"); if(o){ const f=JF.list[+o.dataset.jfo]; const r=JF.neu.get(f.id) ? {typ:"image/jpeg", data:JF.neu.get(f.id).data, name:"Zustandsfoto.jpg"} : await BILD.get(f.id); if(r) showBeleg(r,{title:`Zustandsfoto · ${jfStamp(f.ts)}`}); }
    };
  }
  function jfInputs(){
    if($("#jfCam")) return;
    document.body.insertAdjacentHTML("beforeend", `<input type="file" id="jfCam" accept="image/*" capture="environment" hidden><input type="file" id="jfLib" accept="image/*" multiple hidden>`);
    for(const id of ["jfCam","jfLib"]) $("#"+id).onchange = async e => {
      const files=[...(e.target.files||[])]; e.target.value=""; if(!JF) return; const rest=4-JF.list.length;
      for(const f of files.slice(0, rest)){
        try{ const data=await compressImage(f); const id="jf-"+uid(), ts=jfNow(); JF.neu.set(id,{data}); JF.list.push({id, ts}); }catch(err){ toast("Dieses Bildformat kann nicht gelesen werden"); }
      }
      if(files.length > rest) toast("Maximal 4 Fotos pro Auftrag – die ersten "+rest+" wurden übernommen");
      jfRender();
    };
  }
  function jfPick(){
    jfInputs(); const rest=4-JF.list.length; if(rest<=0){ toast("Maximal 4 Fotos pro Auftrag"); return; }
    openPicker("Zustandsfoto hinzufügen", [{label:"Foto aufnehmen", sub:"Kamera öffnen – Kratzer, Glasbruch, Dellen festhalten", k:"cam"},{label:"Aus Fotos wählen", sub:`Bis zu ${rest} Bild${rest===1?"":"er"}`, k:"lib"}],
      o => $(o.k==="cam"?"#jfCam":"#jfLib").click());
  }
  function jfCommit(obj){
    if(!JF) return; obj.fotos=JF.list.map(f=>({id:f.id, ts:f.ts}));
    for(const [id,n] of JF.neu) BILD.put(id, {typ:"image/jpeg", data:n.data, name:`Auftrag-${obj.nr}-Zustand.jpg`, size:Math.round(n.data.length*.75)});
    for(const id of JF.weg) BILD.del(id);
    JF=null;
  }

  /* ===================== v49: Wischen nach unten schließt Fenster ===================== */
  function swipeDismiss(panel, {scroller, handle, onClose, scrim, canClose, onBlocked}){
    let g=null;
    panel.addEventListener("touchstart", e => {
      g=null; if(e.touches.length!==1 || panel.hidden) return; const t=e.touches[0], el=e.target;
      if(el.closest("input,textarea,select,[contenteditable],canvas,iframe,.nodrag")) return;
      const inH=!!(handle && el.closest(handle)), sc=scroller?.(); if(!inH && sc && sc.scrollTop>2) return;
      g={x:t.clientX, y:t.clientY, t:performance.now(), dy:0, lock:0, inH, sc};
    }, {passive:true});
    panel.addEventListener("touchmove", e => {
      if(!g) return; const t=e.touches[0], dy=t.clientY-g.y, dx=t.clientX-g.x;
      if(!g.lock){ if(Math.abs(dy)<8 && Math.abs(dx)<8) return;
        g.lock = (dy>0 && Math.abs(dy)>Math.abs(dx)*1.2 && (g.inH || !g.sc || g.sc.scrollTop<=0)) ? 1 : -1;
        if(g.lock===1){ panel.style.transition="none"; if(scrim) scrim.style.transition="none"; } }
      if(g.lock!==1) return; if(e.cancelable) e.preventDefault();
      g.dy=Math.max(0,dy); panel.style.transform=`translateY(${g.dy}px)`;
      if(scrim) scrim.style.opacity=String(Math.max(0, 1-g.dy/Math.max(300,panel.offsetHeight)));
    }, {passive:false});
    const end = () => {
      if(!g) return; const s=g; g=null; if(s.lock!==1) return;
      const v=s.dy/Math.max(1,performance.now()-s.t);
      const want = s.dy>120 || (v>.55 && s.dy>40), blocked = want && canClose && !canClose();
      if(want && !blocked){
        panel.style.transition="transform .2s cubic-bezier(.4,0,1,1)"; panel.style.transform=`translateY(${panel.offsetHeight+40}px)`;
        if(scrim){ scrim.style.transition="opacity .2s"; scrim.style.opacity="0"; }
        setTimeout(()=>{ onClose(); setTimeout(()=>{ panel.style.transition=""; panel.style.transform=""; if(scrim){ scrim.style.transition=""; scrim.style.opacity=""; } }, 260); }, 190);
      } else {
        panel.style.transition="transform .32s cubic-bezier(.2,.9,.3,1.08)"; panel.style.transform="";
        if(scrim){ scrim.style.transition="opacity .3s"; scrim.style.opacity=""; }
        setTimeout(()=>{ panel.style.transition=""; if(scrim) scrim.style.transition=""; }, 340);
        if(blocked) onBlocked?.();
      }
    };
    panel.addEventListener("touchend", end, {passive:true}); panel.addEventListener("touchcancel", end, {passive:true});
  }
  swipeDismiss($("#sheet"), {scroller:()=>$("#sBody"), handle:".sheet-h", scrim:$("#scrim"), onClose:()=>{ MORPH=null; closeSheet(); }, canClose:()=>!sheetGuarded(), onBlocked:requestCloseSheet});
  swipeDismiss($("#picker"), {scroller:()=>$("#picker"), handle:"h3", scrim:$("#pscrim"), onClose:()=>closePicker(true)});
  swipeDismiss($("#viewer"), {scroller:()=>$("#vBody"), handle:".viewer-h", onClose:()=>closeViewer()});

  /* ===================== v49: Rückgängig + Schütteln ===================== */
  const UNDO=[], UNDO_BILD=new Map();
  const COLL_L={kunden:["Kunde","Kunden"],auftraege:["Auftrag","Aufträge"],rechnungen:["Dokument","Dokumente"],teile:["Ersatzteil","Ersatzteile"],ausgaben:["Ausgabe","Ausgaben"]};
  const clone = o => o==null ? o : JSON.parse(JSON.stringify(o));
  function undoPush(label, fn){ UNDO.push({label, fn, t:Date.now()}); if(UNDO.length>25) UNDO.shift(); }
  const _save=save, _remove=remove, _removeMany=removeMany, _bildDel=BILD.del.bind(BILD);
  async function undoRestoreBilder(o){ for(const id of [o.id, ...(o.fotos||[]).map(f=>f.id)]){ const b=UNDO_BILD.get(id); if(b) await BILD.put(id,b); } }
  save = function(coll, obj){
    const prev=clone(S[coll].find(x=>x.id===obj.id)), L=COLL_L[coll]||["Eintrag","Einträge"];
    let label = !prev ? `${L[0]} angelegt` : `${L[0]} geändert`;
    if(coll==="auftraege"){ const nm=`#${obj.nr||""} ${obj.geraet||""}`.trim(); label = !prev ? `Auftrag ${nm} angelegt` : prev.status!==obj.status ? `Status „${STATUS[obj.status]?.l||obj.status}“ bei ${nm}` : `Auftrag ${nm} geändert`; }
    undoPush(label, () => prev ? _save(coll, prev) : _remove(coll, obj.id));
    return _save(coll, obj);
  };
  remove = function(coll, id){
    const prev=clone(S[coll].find(x=>x.id===id)), L=COLL_L[coll]||["Eintrag","Einträge"];
    if(prev) undoPush(coll==="auftraege" ? `Auftrag #${prev.nr} ${prev.geraet||""} gelöscht` : `${L[0]} gelöscht`, async () => { await _save(coll, prev); undoRestoreBilder(prev); });
    return _remove(coll, id);
  };
  removeMany = function(coll, ids){
    const set=new Set(ids), prev=clone(S[coll].filter(x=>set.has(x.id))), L=COLL_L[coll]||["Eintrag","Einträge"];
    if(prev.length) undoPush(`${prev.length} ${prev.length===1?L[0]:L[1]} gelöscht`, async () => { for(const p of prev){ upsertLocal(coll, p); undoRestoreBilder(p); } lsSave(); render();
      if(mode==="db") for(const p of prev){ const {id,...b}=p; try{ await dbRefs[coll].doc(id).set(b); }catch(e){} } });
    return _removeMany(coll, ids);
  };
  BILD.del = async function(id){ try{ const b=await BILD.get(id); if(b){ UNDO_BILD.set(id,b); if(UNDO_BILD.size>40) UNDO_BILD.delete(UNDO_BILD.keys().next().value); } }catch(e){} return _bildDel(id); };
  function undoLast(){
    const u=UNDO.pop(); if(!u){ toast("Nichts zum Rückgängigmachen"); return; }
    try{ u.fn(); toast(`Rückgängig: ${u.label}`); }catch(e){ toast("Rückgängig fehlgeschlagen"); }
  }
  function onShake(){
    if(!$("#picker").hidden || !$("#tour").hidden) return;
    try{ navigator.vibrate?.(30); }catch(e){}
    const u=UNDO[UNDO.length-1];
    if(!u || Date.now()-u.t > 30*60*1000){ toast("Nichts zum Rückgängigmachen"); return; }
    openPicker("Aktion rückgängig machen?", [{label:"Rückgängig machen", sub:u.label}], () => undoLast());
  }
  const SHAKE={on:false, last:0, hits:[], p:null};
  function onMotion(e){
    const a=e.accelerationIncludingGravity||e.acceleration; if(!a || a.x==null) return;
    const now=Date.now();
    if(SHAKE.p){ const d=Math.abs(a.x-SHAKE.p.x)+Math.abs(a.y-SHAKE.p.y)+Math.abs(a.z-SHAKE.p.z);
      if(d>26){ SHAKE.hits=SHAKE.hits.filter(t=>now-t<800); SHAKE.hits.push(now);
        if(SHAKE.hits.length>=3 && now-SHAKE.last>2500){ SHAKE.last=now; SHAKE.hits=[]; onShake(); } } }
    SHAKE.p={x:a.x, y:a.y, z:a.z};
  }
  const shakePref = () => { try{ return localStorage.getItem("wb-shake"); }catch(e){ return null; } };
  const shakeAvail = () => typeof window.DeviceMotionEvent!=="undefined" && ("ontouchstart" in window);
  const shakeNeedsPerm = () => typeof window.DeviceMotionEvent?.requestPermission==="function";
  function shakeStart(){ if(SHAKE.on) return; SHAKE.on=true; window.addEventListener("devicemotion", onMotion); }
  async function shakeEnable(){
    if(!shakeAvail()) return false;
    if(shakeNeedsPerm()){ try{ if(await DeviceMotionEvent.requestPermission()!=="granted") return false; }catch(e){ return false; } }
    try{ localStorage.setItem("wb-shake","1"); }catch(e){} shakeStart(); return true;
  }
  function shakeDisable(){ try{ localStorage.setItem("wb-shake","0"); }catch(e){} SHAKE.on=false; window.removeEventListener("devicemotion", onMotion); }
  const shakeInfo = () => !shakeAvail() ? "Nur auf dem Smartphone verfügbar" : SHAKE.on ? "An – Handy kurz schütteln, um die letzte Aktion zurückzunehmen" : shakeNeedsPerm() && shakePref()!=="0" ? "Einmal aktivieren, damit das iPhone den Bewegungssensor freigibt" : "Aus";
  const shakeBtn = () => !shakeAvail() ? "" : SHAKE.on ? `<button class="btn sm ghost" data-act="shakeOff">Ausschalten</button>` : `<button class="btn sm" data-act="shakeOn">Aktivieren</button>`;
  (()=>{ if(!shakeAvail() || shakePref()==="0") return;
    if(!shakeNeedsPerm()){ shakeStart(); return; }                                       // Android: sofort an
    if(shakePref()==="1"){ const once=async()=>{ window.removeEventListener("touchend", once, true);   // iPhone: bereits erlaubt → beim ersten Tippen still wieder anmelden
        try{ if(await DeviceMotionEvent.requestPermission()==="granted"){ shakeStart(); if(UI.view==="mehr") render(); } }catch(e){} };
      window.addEventListener("touchend", once, true); }
  })();

  /* ===================== v49: Header schrumpft beim Scrollen ===================== */
  (()=>{ const top=$(".top"); let on=false, tick=false;
    const upd=()=>{ tick=false; const y=window.scrollY; if(!on && y>56){ on=true; top.classList.add("shrink"); } else if(on && y<12){ on=false; top.classList.remove("shrink"); } };
    window.addEventListener("scroll", ()=>{ if(!tick){ tick=true; requestAnimationFrame(upd); } }, {passive:true});
  })();

  /* ===================== v49: Zahlen zählen beim Öffnen hoch ===================== */
  function countUp(root){
    if(!root || reducedMotion()) return;
    $$(".stats .stat b, .tri b, .asum .abig, .kpis .kpi > b", root).forEach(el=>{
      const txt=el.textContent.trim(), isEur=/€/.test(txt);
      const n = isEur ? parseFloat(txt.replace(/[^\d,\-]/g,"").replace(",",".")) : parseInt(txt.replace(/[^\d\-]/g,""),10);
      if(!isFinite(n) || n===0) return;
      const t0=performance.now(), dur=Math.min(1200, 650+Math.log10(Math.abs(n)+1)*160);
      const fmt = isEur ? (x=>eur(Math.round(x*100)/100)) : (x=>String(Math.round(x)));
      el.textContent=fmt(0);
      const step=now=>{ if(!el.isConnected) return; const p=Math.min(1,(now-t0)/dur), k=1-Math.pow(1-p,3);
        if(p<1){ el.textContent=fmt(n*k); requestAnimationFrame(step); } else el.textContent=txt; };
      requestAnimationFrame(step);
    });
  }

  /* ===================== Kalender – mit zwei Fingern zoomen: nächste Ansicht blendet live ein ===================== */
  (()=>{ let pz=null, raf=0;
    const ORD=["month","week","day"];
    const dist=t=>Math.hypot(t[0].clientX-t[1].clientX, t[0].clientY-t[1].clientY);
    const active=()=>UI.view==="kalender" && $("#sheet").hidden && $("#picker").hidden && $("#viewer").hidden;
    const htmlFor=(z, day)=>{ const s0={z:UI.calZoom, d:UI.calDay, m:UI.calMonth}; UI.calZoom=z; if(day){ UI.calDay=day; UI.calMonth=day.slice(0,7); } if(z==="month") UI.calMonth=UI.calDay.slice(0,7);
      let h=""; try{ h=vKalender(); }finally{ UI.calZoom=s0.z; UI.calDay=s0.d; UI.calMonth=s0.m; } return h; };
    const ease=x=>1-Math.pow(1-x,2);
    function prep(dir){                                   // dir: +1 = hineinzoomen, -1 = herauszoomen
      if(pz.dir===dir) return; pz.prev?.remove(); pz.prev=null; pz.dir=dir; pz.target=null;
      const i=ORD.indexOf(UI.calZoom||"month"), j=i+dir; if(j<0||j>2) return;
      pz.target=ORD[j];
      const el=document.createElement("div"); el.className="view zprev"; el.innerHTML=htmlFor(pz.target, dir>0?pz.day:null);
      el.style.top=pz.v.offsetTop+"px"; el.style.opacity="0"; el.style.transformOrigin=pz.v.style.transformOrigin;
      $("#main").appendChild(el); pz.prev=el; fillThumbs?.(el);
    }
    const paint=()=>{ raf=0; if(!pz) return; const sc=pz.sc;
      if(Math.abs(sc-1)>.025) prep(sc>1?1:-1);
      const dir=pz.dir||0, has=!!pz.prev;
      let p = dir>0 ? (sc-1)/.38 : dir<0 ? (1-sc)/.3 : 0; p=Math.max(0,Math.min(1,p)); if(!has) p=Math.min(p,.08);
      pz.p=p; const e=ease(p);
      const so = dir>0 ? 1+.3*e : 1-.16*e;               // alte Ansicht zoomt mit
      pz.v.style.transform=`scale(${so})`; pz.v.style.opacity=String(1-e*(has?1:.15));
      if(has){ const sn = dir>0 ? .86+.14*e : 1.14-.14*e; pz.prev.style.transform=`scale(${sn})`; pz.prev.style.opacity=String(e); }
    };
    document.addEventListener("touchstart", e=>{
      if(e.touches.length!==2 || !active() || !e.target.closest?.("#main")) return;
      const t=e.touches, v=$("#main .view:not(.zprev)"); if(!v) return;
      $$("#main .zprev").forEach(x=>x.remove()); v.getAnimations?.().forEach(a=>a.cancel());
      const cx=(t[0].clientX+t[1].clientX)/2, cy=(t[0].clientY+t[1].clientY)/2;
      const hit=document.elementFromPoint(cx,cy)?.closest?.("[data-day],[data-wday]");
      pz={d0:dist(t), cx, cy, sc:1, p:0, v, dir:0, prev:null, day:hit?(hit.dataset.day||hit.dataset.wday):UI.calDay};
      const r=v.getBoundingClientRect(); v.style.transformOrigin=`${cx-r.left}px ${cy-r.top}px`; v.style.transition="none"; v.style.willChange="transform,opacity";
    }, {passive:true});
    document.addEventListener("touchmove", e=>{
      if(!pz || e.touches.length!==2) return; if(e.cancelable) e.preventDefault();
      pz.sc=dist(e.touches)/pz.d0; if(!raf) raf=requestAnimationFrame(paint);
    }, {passive:false});
    const end=e=>{
      if(!pz || (e.touches && e.touches.length>=2)) return; const P=pz; pz=null; if(raf){ cancelAnimationFrame(raf); raf=0; }
      const v=P.v, nv=P.prev, commit = nv && P.target && P.p>=.4;
      const dur=commit?170:200, ez="cubic-bezier(.2,.8,.25,1)";
      const vFrom={transform:v.style.transform||"none", opacity:v.style.opacity||1};
      if(commit){
        const sEnd = P.dir>0 ? 1.3 : .84;
        v.animate([vFrom,{transform:`scale(${sEnd})`, opacity:0}],{duration:dur,easing:ez,fill:"forwards"});
        const fin=nv.animate([{transform:nv.style.transform, opacity:nv.style.opacity},{transform:"none", opacity:1}],{duration:dur,easing:ez,fill:"forwards"});
        fin.onfinish=()=>{ UI.calZoom=P.target; if(P.dir>0 && P.day){ UI.calDay=P.day; } UI.calMonth=UI.calDay.slice(0,7);
          render(); const rv=$("#main .view"); if(rv){ rv.style.willChange=""; } };
      } else {
        v.animate([vFrom,{transform:"none", opacity:1}],{duration:dur,easing:"cubic-bezier(.2,.9,.3,1.08)"}).onfinish=()=>{ v.style.willChange=""; };
        v.style.transform=""; v.style.opacity=""; v.style.transition="";
        if(nv){ nv.animate([{transform:nv.style.transform, opacity:nv.style.opacity},{opacity:0}],{duration:dur,fill:"forwards"}).onfinish=()=>nv.remove(); }
      }
    };
    document.addEventListener("touchend", end, {passive:true}); document.addEventListener("touchcancel", end, {passive:true});
    for(const ev of ["gesturestart","gesturechange"]) document.addEventListener(ev, e=>{ if(active()) e.preventDefault(); }, {passive:false});   // iOS: Seite nicht mitzoomen
  })();;;

  /* ===================== Kunden-Unterschrift (Annahme / Abholung) ===================== */
  const SIG_T={annahme:{t:"Annahme",h:"Unterschrift bei Annahme",txt:"Ich übergebe das Gerät zur Reparatur und bestätige den beschriebenen Zustand (inkl. Zustandsfotos) sowie die Auftragsbedingungen."},
    abholung:{t:"Abholung",h:"Unterschrift bei Abholung",txt:"Ich habe das Gerät repariert und vollständig zurückerhalten."}};
  const ICO_PEN=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3-1 4-4 6-4s1 3 4 3 4-5 8-5"/><path d="M14 4l6 6-8 8H6v-6z"/></svg>`;
  function sigTile(a, k){
    const g=a.sign?.[k];
    return g ? `<button class="sigtile" data-sig="${k}"><b>${SIG_T[k].t}</b><span class="sigimg" style="background-image:url('${g.img}')"></span><small>${esc(g.name||"")}${g.name?" · ":""}${jfStamp(g.ts)}</small></button>`
             : `<button class="sigtile todo" data-sig="${k}">${ICO_PEN}<b>${SIG_T[k].t}</b><small>Jetzt unterschreiben lassen</small></button>`;
  }
  function sigTap(id, k){
    const a=S.auftraege.find(x=>x.id===id); if(!a) return;
    if(!a.sign?.[k]) return openSigPad(id,k);
    openPicker(`${SIG_T[k].h}`, [{label:"Neu unterschreiben lassen", sub:"Die bisherige Unterschrift wird ersetzt", k:"neu"},{label:"Unterschrift entfernen", sub:`${a.sign[k].name||""} · ${jfStamp(a.sign[k].ts)}`, k:"del"}],
      o=>{ if(o.k==="neu") openSigPad(id,k); else { const sign={...(a.sign||{})}; delete sign[k]; save("auftraege",{...a, sign}); toast("Unterschrift entfernt"); if(!$("#sheet").hidden) openJobDetail(id); } });
  }
  function sigPaper(r){
    const a=r.auftragId && S.auftraege.find(x=>x.id===r.auftragId); const sg=a?.sign; if(!sg || (!sg.annahme && !sg.abholung)) return "";
    const one=k=>sg[k]?`<div class="sig"><img src="${sg[k].img}" alt="Unterschrift"><div class="sl"></div><small>${SIG_T[k].t} bestätigt${sg[k].name?" – "+esc(sg[k].name):""}<br>${jfStamp(sg[k].ts)} Uhr</small></div>`:"";
    return `<div class="sigs">${one("annahme")}${one("abholung")}</div>`;
  }
  let SIG_CLOSE=null;   // v76: offenes Unterschriftsfeld sauber schließen, bevor ein neues aufgeht (sonst bleibt der resize-Listener hängen)
  function openSigPad(id, k, opt={}){
    const a=S.auftraege.find(x=>x.id===id); if(!a) return; SIG_CLOSE?.(true); $("#sigpad")?.remove();
    const kn=kunde(a.kundeId);
    document.body.insertAdjacentHTML("beforeend", `<div class="sigpad" id="sigpad" role="dialog" aria-modal="true" aria-label="${SIG_T[k].h}"><div class="sigcard">
      <h3>${SIG_T[k].h}</h3><p class="sigtxt"><b>Auftrag #${esc(a.nr)} · ${esc(a.geraet||"")}</b><br>${SIG_T[k].txt}</p>
      <div class="sigarea" id="sigArea"><canvas id="sigCv"></canvas><span class="sigx">×</span><span class="sigline"></span><span class="sighint">Hier mit dem Finger unterschreiben</span></div>
      <div class="sigrow"><input class="input" id="sigName" placeholder="Name in Druckbuchstaben" value="${esc(kn?.name||"")}" autocomplete="off"></div>
      <div class="sigbtns"><button class="btn ghost" id="sigClr">Löschen</button><button class="btn ghost" id="sigNo">${opt.neu?"Später":"Abbrechen"}</button><button class="btn accent" id="sigOk" disabled>Übernehmen</button></div></div></div>`);
    const pad=$("#sigpad"), cv=$("#sigCv"), area=$("#sigArea"), g=cv.getContext("2d"); requestAnimationFrame(()=>pad.classList.add("on"));
    let dpr=1, strokes=[], cur=null;
    const fit=()=>{ const r=area.getBoundingClientRect(); dpr=Math.min(3, window.devicePixelRatio||1); cv.width=Math.round(r.width*dpr); cv.height=Math.round(r.height*dpr); redraw(); };
    const seg=(c,p0,p1,p2)=>{ const m1={x:(p0.x+p1.x)/2,y:(p0.y+p1.y)/2}, m2={x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2}; c.lineWidth=p1.w; c.beginPath(); c.moveTo(m1.x,m1.y); c.quadraticCurveTo(p1.x,p1.y,m2.x,m2.y); c.stroke(); };
    const drawStroke=(c,st,sc=1,ox=0,oy=0)=>{ const P=st.map(p=>({x:(p.x-ox)*sc, y:(p.y-oy)*sc, w:p.w*sc}));
      c.lineCap="round"; c.lineJoin="round"; c.strokeStyle="#0b1b33"; c.fillStyle="#0b1b33";
      if(P.length<3){ c.beginPath(); c.arc(P[0].x,P[0].y,P[0].w/2,0,7); c.fill(); return; }
      for(let i=1;i<P.length-1;i++) seg(c,P[i-1],P[i],P[i+1]); };
    function redraw(){ g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height); g.setTransform(dpr,0,0,dpr,0,0); strokes.forEach(st=>drawStroke(g,st)); }
    const pos=e=>{ const r=cv.getBoundingClientRect(); return {x:e.clientX-r.left, y:e.clientY-r.top, t:performance.now()}; };
    cv.onpointerdown=e=>{ e.preventDefault(); cv.setPointerCapture?.(e.pointerId); const p=pos(e); p.w=2.6; cur=[p]; strokes.push(cur); area.classList.add("has"); $("#sigOk").disabled=false; redraw(); };
    cv.onpointermove=e=>{ if(!cur) return; e.preventDefault();
      const evs=e.getCoalescedEvents?.()||[e];
      for(const ev of evs){ const p=pos(ev), q=cur[cur.length-1], d=Math.hypot(p.x-q.x,p.y-q.y); if(d<1.2) continue;
        const v=d/Math.max(1,p.t-q.t); p.w=Math.max(1.6, Math.min(3.6, 3.8-v*1.1))*.6+q.w*.4; cur.push(p); }
      const n=cur.length; if(n>=3){ g.setTransform(dpr,0,0,dpr,0,0); g.lineCap="round"; g.strokeStyle="#0b1b33"; seg(g,cur[n-3],cur[n-2],cur[n-1]); } };
    cv.onpointerup=cv.onpointercancel=()=>{ cur=null; redraw(); };
    const close=(sofort)=>{ if(SIG_CLOSE===close) SIG_CLOSE=null; window.removeEventListener("resize",fit);
      const weg=()=>{ canvasFrei(cv); pad.remove(); }; if(sofort===true) weg(); else { pad.classList.remove("on"); setTimeout(weg,220); } };
    SIG_CLOSE=close;
    $("#sigClr").onclick=()=>{ strokes=[]; area.classList.remove("has"); $("#sigOk").disabled=true; redraw(); };
    $("#sigNo").onclick=close; pad.onclick=e=>{ if(e.target===pad) close(); };
    $("#sigOk").onclick=()=>{
      const pts=strokes.flat(); if(pts.length<4){ toast("Bitte unterschreiben"); return; }
      let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity; pts.forEach(p=>{ x0=Math.min(x0,p.x); y0=Math.min(y0,p.y); x1=Math.max(x1,p.x); y1=Math.max(y1,p.y); });
      const padd=6, w=x1-x0+padd*2, h=y1-y0+padd*2, sc=Math.min(2.2, 560/w, 200/h), out=document.createElement("canvas");
      out.width=Math.max(20,Math.round(w*sc)); out.height=Math.max(20,Math.round(h*sc)); const og=out.getContext("2d");
      strokes.forEach(st=>drawStroke(og,st,sc,x0-padd,y0-padd));
      const img=out.toDataURL("image/png"), fresh=S.auftraege.find(x=>x.id===id)||a; canvasFrei(out);
      save("auftraege", {...fresh, sign:{...(fresh.sign||{}), [k]:{img, ts:jfNow(), name:val("sigName")}}});
      close(); toast(`${SIG_T[k].t} unterschrieben`);
      if(!$("#sheet").hidden && $("#sTitle").textContent.includes(fresh.nr)) openJobDetail(id);
    };
    window.addEventListener("resize",fit); requestAnimationFrame(fit);
  }

  /* ===================== KI-Belegerkennung: mehrere Anbieter ===================== */
  const KI_PROV = {
    gemini:{l:"Google Gemini", kurz:"Google", direkt:true},
    mindee:{l:"Mindee API", kurz:"Mindee", direkt:true},
    veryfi:{l:"Veryfi API", kurz:"Veryfi", direkt:false},
    klippa:{l:"Klippa SpendControl / DocHorizon API", kurz:"Klippa", direkt:true},
    docai:{l:"WerkDoc-Cloud · Google Document AI (Invoice Parser)", kurz:"WerkDoc-Cloud", direkt:false}
  };
  const GEM_SUGGEST=["gemini-2.5-flash","gemini-flash-latest","gemini-2.5-pro","gemini-flash-lite-latest","gemini-1.5-flash"];
  const KI_FIELDS = {
    mindee:[["key","API-Key (V2)","password","md_…"],["modelId","Modell-ID","text","UUID aus dem Mindee-Dashboard"]],
    veryfi:[["clientId","Client-ID","text","vrf…"],["user","Benutzername","text","z. B. oleg.schaefer"],["key","API-Key","password",""]],
    klippa:[["key","API-Key","password",""],["preset","Konfiguration (Slug)","text","optional, z. B. financial"]],
    docai:[["project","Projekt-ID","text","werkdoc-ai"],["location","Region","select","eu|us"],["processor","Invoice-Parser-ID","text","optional – sonst aus Supabase"],["processorExpense","Expense-Parser-ID","text","optional – sonst aus Supabase"],["sa","Dienstkonto-Schlüssel (JSON)","textarea","Leer lassen (empfohlen): Der Schlüssel liegt sicher als Secret GOOGLE_SA_JSON in Supabase"]]
  };
  const KI_HELP = {
    mindee:"Im Mindee-Dashboard das Modell „Invoice“ oder „Receipt“ aus dem Katalog hinzufügen und dessen Modell-ID hier eintragen. Mindee wird zuerst direkt angesprochen; blockiert der Browser das, läuft es automatisch über den WerkDoc-Vermittler.",
    veryfi:"Veryfi erlaubt aus Sicherheitsgründen keine Aufrufe direkt aus Web-Apps. Die Belege laufen deshalb immer über den WerkDoc-Vermittler in Ihrem Supabase-Konto (einmalig einrichten).",
    klippa:"Klippa DocHorizon (heute „Doxis AI.dp“), Modell „Financial“. Wird zuerst direkt angesprochen, sonst über den WerkDoc-Vermittler.",
    docai:"In WerkDoc enthalten – Sie brauchen keinen eigenen Schlüssel, nur die Anmeldung mit Ihrem WerkDoc-Konto. Der Beleg wird verschlüsselt an den WerkDoc-Server und von dort an Google Document AI (EU) geschickt; Zugangsschlüssel liegen nur auf dem Server, nie in der App. Die Felder oben sind nur für eigene Google-Zugänge und können leer bleiben. PDF-Rechnungen gehen an den Invoice Parser, Fotos von Kassenbons an den Expense Parser. Zurück kommen Lieferant, Rechnungs-Nr., Datum, Netto, MwSt.-Sätze, Brutto und die einzelnen Positionen."
  };
  // Standard: eigener Gemini-Key, falls hinterlegt – sonst (angemeldet) die in WerkDoc enthaltene Erkennung über den Server
  const kiProv = () => { const p = KI_PROV[S.firma.kiAnbieter] ? S.firma.kiAnbieter : "gemini";
    return p==="gemini" && !geminiKey() && CLOUD?.user ? "docai" : p; };
  const kiCfgOf = (p, f=S.firma) => (f.kiCfg||{})[p] || {};
  function kiCfgOk(p, c){ return p==="mindee" ? !!(c.key && c.modelId) : p==="veryfi" ? !!(c.clientId && c.user && c.key) : p==="klippa" ? !!c.key : p==="docai" ? !!CLOUD?.user : false; }   // Document AI: Zugang liegt als Secret in Supabase, braucht nur die Anmeldung
  function kiReady(){ const p=kiProv(); return p==="gemini" ? !!geminiKey() : kiCfgOk(p, kiCfgOf(p)); }
  async function kiBeleg(beleg, onModel){ const p=kiProv(); return p==="gemini" ? geminiBeleg(beleg, onModel) : provBeleg(p, beleg, onModel); }

  function kiCfgFields(f){
    return Object.entries(KI_FIELDS).map(([p,fields])=>{ const c=kiCfgOf(p,f);
      return `<div data-kp="${p}" hidden>${fields.map(([k,l,t,ph])=>{ const id=`cKi_${p}_${k}`, v=esc(c[k]||"");
        if(t==="select") return `<div class="field"><label for="${id}">${l}</label><select id="${id}">${ph.split("|").map(o=>`<option value="${o}" ${(c[k]||"eu")===o?"selected":""}>${o==="eu"?"EU (eu)":"USA (us)"}</option>`).join("")}</select></div>`;
        if(t==="textarea") return `<div class="field stack"><label for="${id}">${l}</label><textarea id="${id}" class="mono" autocapitalize="off" spellcheck="false" placeholder="${esc(ph)}">${v}</textarea></div>`;
        return `<div class="field"><label for="${id}">${l}</label><input id="${id}" type="${t}" class="mono" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(ph)}" value="${v || (p==="docai"&&k==="project" ? "werkdoc-ai" : "")}"></div>`; }).join("")}</div>`; }).join("");
  }
  function readKiCfg(){ const out={...(S.firma.kiCfg||{})};
    for(const [p,fields] of Object.entries(KI_FIELDS)){ const c={}; for(const [k] of fields){ const el=$(`#cKi_${p}_${k}`); if(el) c[k]=el.value.trim(); } out[p]=c; }
    return out; }
  function bindKiForm(){
    const sel=$("#cKiProv"); if(!sel) return;
    const upd=()=>{ const p=sel.value; $$("#grpKi [data-kp]").forEach(el=>el.hidden = el.dataset.kp!==p);
      $("#cKiHelp").textContent = KI_HELP[p] || ""; $("#cKiHelp").hidden = !KI_HELP[p];
      $("#cGemRes").textContent=""; $("#cGemSteps").hidden=true; kiQuotaShow(p); };
    sel.onchange=upd; upd();
    const note=()=>{ const m=val("cGemModel"), n=$("#cGemNote");
      if(/gemini-1\.5/i.test(m)){ n.className="help kpnote warn"; n.textContent="Hinweis: Google hat die 1.5-Modelle abgeschaltet. Die App versucht es trotzdem und weicht bei „Modell nicht verfügbar“ automatisch auf gemini-2.5-flash bzw. das neueste Flash-Modell aus."; }
      else if(m){ n.className="help kpnote"; n.textContent=`Feste Vorgabe: ${m} – fällt es aus, nimmt die App automatisch das nächste passende Modell.`; }
      else { n.className="help kpnote"; n.textContent="Automatisch: die App wählt das beste verfügbare Flash-Modell (derzeit meist gemini-2.5-flash bzw. gemini-flash-latest)."; } };
    $("#cGemModel").oninput=note; note();
    $$("#grpKi [data-gm]").forEach(b=>b.onclick=()=>{ $("#cGemModel").value=b.dataset.gm; note(); });
  }

  const kiQuotaTxt = k => !k ? "" : k.unbegrenzt||k.limit==null ? `${k.verbraucht} Belege diesen Monat · unbegrenzt` : `${k.verbraucht} von ${k.limit} Belegen diesen Monat`;
  let KI_QUOTA_T=0;
  async function kiQuotaShow(p){
    const el=$("#cKiQuota"); if(!el) return; const t=++KI_QUOTA_T;
    if(p!=="docai"){ el.hidden=true; return; }
    if(!CLOUD?.user){ el.hidden=false; el.className="kiquota warn"; el.innerHTML="Zum Nutzen bitte unter <b>Cloud-Sync</b> mit Ihrem WerkDoc-Konto anmelden."; return; }
    el.hidden=false; el.className="kiquota"; el.textContent="Kontingent wird geladen …";
    try{ const j=await kiProxy({provider:"docai", ping:true}, 20000); if(t!==KI_QUOTA_T) return; const k=j.info?.kontingent;
      if(!k){ el.hidden=true; return; }
      const pc = k.limit ? Math.min(100, Math.round(k.verbraucht/k.limit*100)) : 0;
      el.className = "kiquota" + (k.limit && k.verbraucht>=k.limit ? " warn" : "");
      el.innerHTML = `<span><b>KI-Belege</b> ${esc(kiQuotaTxt(k))}</span>${k.limit?`<i style="--p:${pc}%"></i>`:""}`; }
    catch(e){ if(t!==KI_QUOTA_T) return; el.className="kiquota warn"; el.textContent=gemMsg(e); }
  }

  /* Vermittler (Supabase Edge Function „beleg-ki“) */
  async function kiProxy(body, timeout=70000, fn="beleg-ki"){
    if(!(CLOUD?.user && typeof sb!=="undefined" && sb)) throw new GeminiError("proxy", GEMINI_MSG.proxy);
    let token=""; try{ token=(await sb.auth.getSession())?.data?.session?.access_token||""; }catch(e){}
    if(!token) throw new GeminiError("proxy", GEMINI_MSG.proxy);
    const ctl=new AbortController(), tm=setTimeout(()=>ctl.abort(), timeout);
    let res;
    try{ res=await fetch(`${SB_URL}/functions/v1/${fn}`, {method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`, apikey:SB_KEY}, body:JSON.stringify(body), signal:ctl.signal}); }
    catch(e){ throw new GeminiError(e.name==="AbortError"?"timeout":(navigator.onLine===false?"offline":"net"), e.message); }
    finally{ clearTimeout(tm); }
    const j=await res.json().catch(()=>null);
    if(res.status===404) throw new GeminiError("noproxy", fn==="beleg-ki" ? GEMINI_MSG.noproxy : `Die Cloud-Funktion „${fn}“ ist in Supabase noch nicht eingerichtet`);
    if(!res.ok || !j?.ok){ const e=new GeminiError(j?.code||"fail", j?.error || `Vermittler: ${res.status}`); if(j?.error) e.serverMsg=j.error; throw e; }   // Klartext vom Server hat Vorrang
    return j;
  }

  /* Direktaufrufe (wenn der Anbieter es aus dem Browser erlaubt) */
  const dataUrlBlob2 = (mime, b64) => new Blob([Uint8Array.from(atob(b64), c=>c.charCodeAt(0))], {type:mime});
  async function provDirect(p, c, mime, data, name){
    const httpErr=async res=>{ const t=await res.text().catch(()=> ""); let m=t; try{ const j=JSON.parse(t); m=j?.detail||j?.error?.message||j?.message||j?.error||t; }catch(e){}
      const s=res.status; return new GeminiError(s===401||s===403?"key":s===402||s===429?"quota":s===413?"big":s>=500?"busy":"fail", `${s}: ${String(m).slice(0,200)}`); };
    if(p==="mindee"){
      const base="https://api-v2.mindee.net", fd=new FormData(); fd.append("model_id", c.modelId); fd.append("file", dataUrlBlob2(mime,data), name);
      const enq=await fetch(`${base}/v2/products/extraction/enqueue`, {method:"POST", headers:{Authorization:c.key}, body:fd}); if(!enq.ok) throw await httpErr(enq);
      const job=(await enq.json())?.job; if(!job?.id) throw new GeminiError("parse","Mindee: keine Auftrags-ID");
      const t0=Date.now();
      while(Date.now()-t0<50000){ await new Promise(r=>setTimeout(r,1200));
        const r=await fetch(`${base}/v2/jobs/${job.id}?redirect=false`, {headers:{Authorization:c.key}}); if(!r.ok) throw await httpErr(r);
        const j=(await r.json())?.job;
        if(j?.status==="Failed") throw new GeminiError("fail","Mindee: "+(j?.error?.detail||"Verarbeitung fehlgeschlagen"));
        if(j?.status==="Processed"){ const res=await fetch(j.result_url||`${base}/v2/products/extraction/results/${j.id}`, {headers:{Authorization:c.key}}); if(!res.ok) throw await httpErr(res); return await res.json(); } }
      throw new GeminiError("timeout","Mindee hat nicht rechtzeitig geantwortet");
    }
    if(p==="klippa"){
      const body={documents:[{content_type:mime, data}]}; if(c.preset) body.preset={slug:c.preset};
      const res=await fetch("https://dochorizon.klippa.com/api/services/document_capturing/v1/financial", {method:"POST", headers:{"Content-Type":"application/json","x-api-key":c.key}, body:JSON.stringify(body)});
      if(!res.ok) throw await httpErr(res); return await res.json();
    }
    throw new GeminiError("proxy", GEMINI_MSG.proxy);
  }
  const DIRECT_BLOCKED = new Set();   // Anbieter, bei denen der Browser den Direktaufruf blockiert hat → gleich über den Vermittler
  async function provBeleg(p, beleg, onModel){
    const c0=kiCfgOf(p); if(!kiCfgOk(p,c0)) throw new GeminiError("nokey", GEMINI_MSG.nokey);
    const c=Object.fromEntries(Object.entries(c0).filter(([k,v])=>v!=="" && v!=null));   // leere Felder nicht senden → Secrets in Supabase gelten
    const img=await geminiImageData(beleg), mime=img.mime_type, data=img.data, name=(beleg.name||"beleg").replace(/[^\w.\-]+/g,"_");
    if(data.length > 14*1024*1024) throw new GeminiError("big","Datei zu groß");
    const t0=performance.now(); let raw, via="direkt", daten=null, nutzung=null;
    const viaProxy=async()=>{ via="Vermittler"; onModel?.(p==="docai" ? "Google Document AI über den WerkDoc-Server" : `${KI_PROV[p].kurz} über WerkDoc-Vermittler`, 0); const j=await kiProxy({provider:p, mime, data, name, cfg:c}); daten=j.data||null; nutzung=j.nutzung||null; return j.raw; };
    if(KI_PROV[p].direkt && !DIRECT_BLOCKED.has(p)){
      onModel?.(KI_PROV[p].kurz, 0);
      try{ raw=await provDirect(p, c, mime, data, name); }
      catch(e){ if(e instanceof TypeError || e.name==="TypeError"){ DIRECT_BLOCKED.add(p); raw=await viaProxy(); } else throw e; }   // TypeError = vom Browser blockiert (CORS)
    } else raw=await viaProxy();
    const n = daten ? { haendler:daten.lieferant, datum:daten.datum, rechnungsnr:daten.rechnungsnr, brutto:daten.brutto,
        mwst_prozent: daten.steuern?.length===1 ? daten.steuern[0].satz : (daten.steuern||[]).slice().sort((a,b)=>(b.steuer||0)-(a.steuer||0))[0]?.satz ?? null,
        notiz: (daten.positionen||[]).map(x=>x.bez).filter(Boolean).slice(0,3).join(", ").slice(0,80) || null,
        teile: (daten.positionen||[]).map(x=>teilGeraet(x.bez)).filter(z=>z?.geraet && TEIL_RX.test(z.teil)) }
      : provNormalize(p, raw);
    const r=geminiParse(JSON.stringify(n));
    return { ...r, model:`${KI_PROV[p].kurz}${daten?.parser?` · ${daten.parser==="invoice"?"Invoice":"Expense"} Parser`:""}${via==="Vermittler"&&p!=="docai"?" (Vermittler)":""}${nutzung?` · ${kiQuotaTxt(nutzung)}`:""}`, ms:Math.round(performance.now()-t0), tried:[], daten, raw:JSON.stringify(daten||raw).slice(0,4000) };
  }
  // Antworten der Anbieter → gemeinsames Format {haendler, datum, rechnungsnr, brutto, mwst_prozent}
  const unv = x => (x && typeof x==="object" && "value" in x) ? x.value : x;
  function deepFind(o, test, d=0){ if(!o || typeof o!=="object" || d>8) return null; if(test(o)) return o;
    for(const v of Array.isArray(o)?o:Object.values(o)){ const r=deepFind(v,test,d+1); if(r) return r; } return null; }
  const pctNorm = v => { let n=typeof v==="string" ? parseFloat(v.replace(",",".").replace(/[^\d.\-]/g,"")) : +v; if(!isFinite(n)) return null; if(n>0 && n<1) n*=100; return Math.round(n*10)/10; };
  const moneyNorm = v => { if(v==null||v==="") return null; if(typeof v==="number") return v;
    if(typeof v==="object" && ("units" in v || "nanos" in v)) return (+v.units||0) + (+v.nanos||0)/1e9;
    const s=String(v).replace(/[^\d,.\-]/g,""); return parseNum(s.includes(",") ? s : s); };
  function provNormalize(p, j){
    if(p==="mindee"){ const f=j?.inference?.result?.fields||{}, g=k=>unv(f[k]);
      const tax=f.taxes?.items?.find?.(t=>unv(t?.fields?.rate)!=null);
      return {haendler:g("supplier_name")||g("merchant_name")||null, datum:g("date")||g("purchase_date")||null, rechnungsnr:g("invoice_number")||g("receipt_number")||null,
        brutto:moneyNorm(g("total_amount")), mwst_prozent:tax?pctNorm(unv(tax.fields.rate)):null}; }
    if(p==="veryfi"){ const t=(j?.tax_lines||[]).find(x=>x?.rate!=null);
      return {haendler:j?.vendor?.name||j?.vendor?.raw_name||null, datum:String(j?.date||"").slice(0,10)||null, rechnungsnr:j?.invoice_number||null, brutto:moneyNorm(j?.total), mwst_prozent:t?pctNorm(t.rate):null}; }
    if(p==="klippa"){ const fin=deepFind(j, o=>!Array.isArray(o) && ("total_amount" in o || "document_date" in o)) || {};
      const m=unv(fin.merchant)||{}, items=unv(unv(fin.tax_details)?.items)||[];
      const vat=(Array.isArray(items)?items:[]).find(x=>/vat|mwst|ust/i.test(unv(x?.type)||"")) || (Array.isArray(items)?items[0]:null);
      return {haendler:unv(m.brand_name)||unv(m.company_name)||unv(m.name)||unv(fin.merchant_name)||null, datum:String(unv(fin.document_date)||unv(fin.date)||"").slice(0,10)||null,
        rechnungsnr:unv(fin.invoice_number)||null, brutto:moneyNorm(unv(fin.total_amount)), mwst_prozent:vat?pctNorm(unv(vat.percentage)??unv(vat.rate)):null}; }
    if(p==="docai"){ const ents=j?.document?.entities||[], all=[]; const walk=a=>a.forEach(e=>{ all.push(e); if(e.properties) walk(e.properties); }); walk(ents);
      const get=(...ts)=>all.find(e=>ts.includes(e.type));
      const txt=e=>e?.normalizedValue?.text || e?.mentionText || null;
      const dt=e=>{ const d=e?.normalizedValue?.dateValue; return d?.year ? `${d.year}-${pad(d.month)}-${pad(d.day)}` : txt(e); };
      const money=e=>{ const mv=e?.normalizedValue?.moneyValue; return mv ? moneyNorm(mv) : moneyNorm(txt(e)); };
      const rate=get("vat/tax_rate","tax_rate");
      return {haendler:txt(get("supplier_name","supplier_display_name")), datum:dt(get("invoice_date","receipt_date","purchase_date")), rechnungsnr:txt(get("invoice_id","receipt_id")),
        brutto:money(get("total_amount")), mwst_prozent:rate?pctNorm(txt(rate)):null}; }
    return {};
  }
  async function kiTestForm(){
    const out=$("#cGemRes"), box=$("#cGemSteps"), btn=$("#cGemTest"), p=val("cKiProv"), c=readKiCfg()[p]||{};
    const steps=[]; const draw=()=>{ box.hidden=false; box.innerHTML=steps.map(x=>`<div class="${x.ok?"ok":"bad"}"><i>${x.ok?"✓":"✕"}</i><span><b>${esc(x.t)}</b><small>${esc(x.d)}</small></span></div>`).join(""); };
    const fin=ok=>{ btn.disabled=false; out.className=ok?"good":"bad"; out.textContent=ok?"✓ Bereit":"✕ Noch nicht bereit – Details unten"; };
    btn.disabled=true; out.className=""; out.textContent="Teste …";
    if(!kiCfgOk(p,c)){ steps.push({ok:false, t:p==="docai"?"Anmeldung":"Zugangsdaten", d:p==="docai"?"Bitte zuerst unter Cloud-Sync mit Ihrem WerkDoc-Konto anmelden":"Bitte alle Pflichtfelder ausfüllen"}); draw(); return fin(false); }
    for(const k of Object.keys(c)) if(c[k]==="") delete c[k];
    if(p==="docai" && c.sa){ try{ const sa=JSON.parse(c.sa); if(!sa.client_email||!sa.private_key) throw 0; steps.push({ok:true, t:"Dienstkonto (aus der App)", d:sa.client_email}); }catch(e){ steps.push({ok:false, t:"Dienstkonto", d:"Das ist kein gültiger JSON-Schlüssel eines Google-Dienstkontos"}); draw(); return fin(false); } }
    else steps.push({ok:true, t:"Zugangsdaten", d:"Vollständig"});
    draw();
    try{ const j=await kiProxy({provider:p, ping:true, cfg:c}, 25000); steps.push({ok:true, t:"WerkDoc-Vermittler", d:`Erreichbar (Version ${j.version})`});
      if(p==="docai" && j.info){ const i=j.info; steps.push({ok:true, t:"Google-Anmeldung", d:`${i.dienstkonto} · Projekt ${i.project} (${i.location})`});
        if(i.kontingent) steps.push({ok:!(i.kontingent.limit && i.kontingent.verbraucht>=i.kontingent.limit), t:"Kontingent", d:kiQuotaTxt(i.kontingent)});
        steps.push({ok:!!(i.invoice||i.expense), t:"Parser", d:[i.invoice?"Invoice Parser ✓":"Invoice Parser fehlt", i.expense?"Expense Parser ✓":"Expense Parser fehlt (Fotos gehen dann an den Invoice Parser)"].join(" · ")}); }
      draw(); fin(true); }
    catch(e){
      if(KI_PROV[p].direkt && e.code==="proxy"){ steps.push({ok:true, t:"Direktverbindung", d:"Ohne Cloud-Anmeldung wird der Anbieter direkt angesprochen. Ob er das erlaubt, zeigt sich beim ersten Beleg."}); draw(); return fin(true); }
      steps.push({ok:false, t:"WerkDoc-Vermittler", d:gemMsg(e)}); draw(); fin(false); }
  }

  /* ===================== Konto löschen ===================== */
  const ICO_TRASH=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;
  const DEL_WORD="LÖSCHEN";
  function openDelAcct(){
    $("#delmodal")?.remove();
    const cloud=!!CLOUD.user;
    document.body.insertAdjacentHTML("beforeend", `<div class="delmodal" id="delmodal" role="dialog" aria-modal="true" aria-labelledby="delTitle"><div class="delbox" id="delBox">
      <span class="delico">${ICO_TRASH}</span>
      <h3 id="delTitle">${cloud?"Konto endgültig löschen?":"Alle Daten löschen?"}</h3>
      <p>${cloud?`Ihr WerkDoc-Konto <b>${esc(CLOUD.user.email||"")}</b> und alle zugehörigen Daten werden unwiderruflich gelöscht – in der Cloud und auf allen Geräten:`:"Alle Daten dieser App werden unwiderruflich gelöscht:"}</p>
      <ul><li>Aufträge, Kunden, Ersatzteile</li><li>Rechnungen, Angebote, Kostenvoranschläge</li><li>Ausgaben samt Belegfotos, Zustandsfotos, Unterschriften</li><li>Firmendaten, Logo und KI-Zugangsdaten</li></ul>
      <p>Tipp: Vorher unter „Backup herunterladen“ eine Sicherung speichern.</p>
      <label for="delIn">Zur Bestätigung <b>${DEL_WORD}</b> eintippen:</label>
      <input class="input" id="delIn" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="${DEL_WORD}" aria-describedby="delMsg">
      <div class="delmsg" id="delMsg" role="alert"></div>
      <div class="btnrow"><button class="btn ghost" id="delNo">Abbrechen</button><button class="btn danger" id="delGo" disabled>${cloud?"Konto löschen":"Daten löschen"}</button></div></div></div>`);
    const m=$("#delmodal"), inp=$("#delIn"), go=$("#delGo"), box=$("#delBox");
    requestAnimationFrame(()=>{ m.classList.add("on"); setTimeout(()=>inp.focus(), 250); });
    const ok=()=>inp.value.trim().toUpperCase()===DEL_WORD;
    inp.oninput=()=>{ const y=ok(); go.disabled=!y; inp.classList.toggle("ok",y); $("#delMsg").textContent=""; };
    inp.onkeydown=e=>{ if(e.key==="Enter"){ if(ok()) go.click(); else { box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake"); } } };
    const close=()=>{ if(m.dataset.busy) return; m.classList.remove("on"); setTimeout(()=>m.remove(),220); document.removeEventListener("keydown", esc_); };
    const esc_=e=>{ if(e.key==="Escape") close(); };
    document.addEventListener("keydown", esc_);
    $("#delNo").onclick=close; m.onclick=e=>{ if(e.target===m) close(); };
    go.onclick=async()=>{
      if(!ok()) return; m.dataset.busy="1"; go.disabled=true; $("#delNo").disabled=true; inp.disabled=true;
      go.innerHTML=`<span class="ocrspin" style="display:inline-block;width:16px;height:16px;vertical-align:-3px"></span> Lösche …`;
      try{ await deleteAccountNow(); delete m.dataset.busy; close(); }
      catch(e){ delete m.dataset.busy; $("#delMsg").textContent=e.message||"Löschen fehlgeschlagen"; go.textContent=cloud?"Konto löschen":"Daten löschen"; go.disabled=!ok(); $("#delNo").disabled=false; inp.disabled=false; }
    };
  }
  async function deleteAccountNow(){
    if(CLOUD.user){
      if(navigator.onLine===false) throw new Error("Keine Internetverbindung – zum Löschen des Kontos bitte online gehen.");
      const c=await sbClient(); const uid=CLOUD.user.id;
      const {error}=await c.rpc("wb_delete_account");
      if(error){
        if(error.code==="PGRST202" || /could not find the function|wb_delete_account/i.test(error.message||""))
          throw new Error("Die Lösch-Funktion ist in Supabase noch nicht eingerichtet (SQL „wb_delete_account“). Es wurde nichts gelöscht.");
        throw new Error("Löschen fehlgeschlagen: "+(error.message||"unbekannter Fehler")+" – es wurde nichts gelöscht.");
      }
      LOGGING_OUT=true; cloudStop();
      try{ await c.auth.signOut({ scope:"local" }); }catch(e){}
      try{ localStorage.removeItem(SB_STORE); }catch(e){}
      lsSet(obKey(), null); lsSet("wb-owner", null); lsSet("wb-lastpull-"+uid, null); lsSet("wb-gemkey-"+uid, null);
      CLOUD.user=null; CLOUD.ready=false; await wipeLocal(); UNDO.length=0; LOGGING_OUT=false; UI.view="home";
      showAuth("login", { msg:"Ihr Konto und alle Daten wurden gelöscht.", kind:"ok" });
      return;
    }
    // ohne Cloud-Konto: alle Daten in dieser App entfernen
    if(mode==="db"){ for(const c of COLLS){ const ids=S[c].map(x=>x.id); if(ids.length) await _removeMany(c, ids); } try{ for(const id of (await BILD.tx("readonly", s=>s.getAllKeys()))||[]) await BILD.del(id); }catch(e){} await saveFirma({}); }
    await wipeLocal(); UNDO.length=0; UI.view="home"; render(); toast("Alle Daten wurden gelöscht");
  }

  /* ===================== Sprachnotiz: einsprechen → Text → sauberer Kundenbericht ===================== */
  const ICO_MIC=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
  const MIC_KIND = {
    problem:{t:"Fehlerbeschreibung einsprechen", bsp:"z. B. „iPhone 13, ist runtergefallen, Display gesprungen, Touch unten geht nicht, Face ID ging vorher noch …“",
      auftrag:`Erstelle eine FEHLERBESCHREIBUNG BEI GERÄTEANNAHME:
  - 1 bis 4 kurze, sachliche Sätze im Präsens.
  - Inhalt: vom Kunden geschilderter Fehler, sichtbare Schäden/Zustand, Vorgeschichte (Sturz, Wasser, Fremdreparatur) – nur was gesagt wurde.
  - Keine Anrede, keine Preise, keine Vermutungen über die Ursache, wenn sie nicht genannt wurde.`},
    bericht:{t:"Reparaturbericht einsprechen", bsp:"z. B. „Display getauscht, Original-OLED, Kleber neu, Face ID getestet geht, Akku hat nur 78 Prozent, würde ich tauschen …“",
      auftrag:`Erstelle einen REPARATURBERICHT FÜR DEN KUNDEN (steht auf der Rechnung):
  - Optional 1 Satz Befund (was festgestellt wurde).
  - Danach die durchgeführten Arbeiten als Liste, jede Zeile beginnt mit "• ", im Perfekt/Passiv („Display wurde ersetzt“, „Rahmen gereinigt und neu verklebt“).
  - Danach Ergebnis des Funktionstests in 1 Satz (nur wenn erwähnt).
  - Zum Schluss ggf. "Hinweis: …" mit Empfehlungen (z. B. Akkutausch), nur wenn erwähnt.
  - Höchstens 8 Zeilen, keine Preise, keine internen Notizen (Lieferant, Einkaufspreis, Ärger, Zeitdruck).`},
    notiz:{t:"Hinweis für den Beleg einsprechen", bsp:"z. B. „Garantie sechs Monate aufs Display, nicht auf Wasserschäden …“",
      auftrag:`Erstelle einen kurzen HINWEISTEXT FÜR EINEN BELEG (Rechnung/Angebot): 1 bis 3 höfliche, sachliche Sätze.`}
  };
  function micBtn(target, kind){ return `<button type="button" class="micbtn" data-mic="${target}" data-kind="${kind}" aria-label="${MIC_KIND[kind].t}">${ICO_MIC}</button>`; }
  let MIC_CTX=()=>({});
  function bindMics(root, ctx){ if(ctx) MIC_CTX=ctx; $$(".micbtn", root).forEach(b=>b.onclick=e=>{ e.preventDefault(); startVoice(b.dataset.mic, b.dataset.kind); }); }

  /* Füllwörter raus, Satzzeichen per Sprache, Großschreibung – für die Variante ohne KI */
  function cleanSpeech(t){
    let s=" "+String(t||"").replace(/\s+/g," ")+" ";
    s=s.replace(/\s(?:komma)\s/gi,", ").replace(/\s(?:punkt)\s/gi,". ").replace(/\s(?:fragezeichen)\s/gi,"? ").replace(/\s(?:doppelpunkt)\s/gi,": ").replace(/\s(?:neue zeile|neuer absatz|absatz)\s/gi,"\n");
    s=s.replace(/(^|[\s,])(?:äh+m*|ähm|öhm|hm+|halt|quasi|sozusagen|irgendwie|ja genau|genau|okay|ok|also)(?=[\s,.!?]|$)/gi,"$1");
    for(let i=0;i<2;i++) s=s.replace(/(^|\s)((?:\p{L}+\s+){0,2}\p{L}+)(?:\s+\2)+(?=\s|[,.!?]|$)/giu,"$1$2");   // „das Display das Display“ → „das Display“
    s=s.replace(/\s+([,.!?:])/g,"$1").replace(/([,.!?:])(?=\p{L})/gu,"$1 ").replace(/,\s*,/g,",").replace(/[ \t]+/g," ").replace(/\s*\n\s*/g,"\n").trim();
    s=s.replace(/([^.!?:\n])\n/g,"$1.\n");
    s=s.replace(/(^|[.!?\n]\s*)(\p{Ll})/gu,(m,a,b)=>a+b.toUpperCase());
    if(s && !/[.!?]$/.test(s)) s+=".";
    return s;
  }

  /* Aufnahme → 16-kHz-Mono-WAV (klein, versteht Gemini sicher – auch die AAC/MP4-Aufnahmen vom iPhone) */
  async function toWav16k(blob){
    const AC=window.AudioContext||window.webkitAudioContext, OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    const ac=new AC(); const ab=await blob.arrayBuffer();
    const buf=await new Promise((res,rej)=>{ const p=ac.decodeAudioData(ab, res, rej); if(p&&p.then) p.then(res,rej); });
    try{ ac.close?.(); }catch(e){}
    const rate=16000, len=Math.max(1,Math.ceil(buf.duration*rate)), off=new OAC(1,len,rate), src=off.createBufferSource();
    src.buffer=buf; src.connect(off.destination); src.start(0);
    const out=await new Promise((res,rej)=>{ off.oncomplete=e=>res(e.renderedBuffer); const p=off.startRendering(); if(p&&p.then) p.then(res,rej); });
    const d=out.getChannelData(0), dv=new DataView(new ArrayBuffer(44+d.length*2)), w=(o,s)=>{ for(let i=0;i<s.length;i++) dv.setUint8(o+i,s.charCodeAt(i)); };
    w(0,"RIFF"); dv.setUint32(4,36+d.length*2,true); w(8,"WAVE"); w(12,"fmt "); dv.setUint32(16,16,true); dv.setUint16(20,1,true); dv.setUint16(22,1,true);
    dv.setUint32(24,rate,true); dv.setUint32(28,rate*2,true); dv.setUint16(32,2,true); dv.setUint16(34,16,true); w(36,"data"); dv.setUint32(40,d.length*2,true);
    let peak=0; for(let i=0;i<d.length;i++) peak=Math.max(peak,Math.abs(d[i])); const g=peak>0.02 ? Math.min(4, .9/peak) : 1;   // leise Aufnahmen etwas anheben
    for(let i=0;i<d.length;i++){ const v=Math.max(-1,Math.min(1,d[i]*g)); dv.setInt16(44+i*2, v<0?v*0x8000:v*0x7fff, true); }
    return { b64:bytesB64(new Uint8Array(dv.buffer)), mime:"audio/wav", sec:buf.duration };
  }
  function bytesB64(u8){ let s=""; for(let i=0;i<u8.length;i+=0x8000) s+=String.fromCharCode.apply(null, u8.subarray(i,i+0x8000)); return btoa(s); }
  const blobB64 = b => new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(String(r.result).split(",")[1]); r.onerror=rej; r.readAsDataURL(b); });

  /* KI: Audio (oder roher Text) → {transkript, text} */
  function voicePrompt(kind, ctx){
    const k=MIC_KIND[kind]||MIC_KIND.problem;
    return `Du bist Assistent in der Handy-Reparaturwerkstatt „${S.firma.name||"RepairMobile"}“ (Displaytausch, Akkutausch, Ladebuchse, Mikrolöten/Board-Reparatur).
  Ein Techniker hat an der Werkbank eine Sprachnotiz aufgenommen – oft mit Füllwörtern, Wiederholungen, Selbstkorrekturen und Werkstattjargon.

  Aufgabe:
  1. "transkript": möglichst wortgetreue Abschrift auf Deutsch.
  2. "text": daraus ein sauberer, professioneller, kundenfertiger Text.
  ${k.auftrag}

  Regeln für "text":
  - Korrektes Deutsch, sachlich und freundlich, keine Umgangssprache, keine Füllwörter („äh“, „halt“, „quasi“).
  - Bei Selbstkorrekturen („nee, ich meine …“) nur die korrigierte Aussage übernehmen.
  - NICHTS erfinden: keine Teile, Tests, Ursachen, Garantien oder Zahlen, die nicht gesagt wurden.
  - Fachbegriffe und Modellnamen korrekt schreiben (iPhone 13 Pro, Galaxy S22, Face ID, Flexkabel, Backcover, Ladebuchse, Akku, Mainboard).
  - Zahlen als Ziffern (78 %, 2 Stunden).
  - Ist nichts Verständliches gesagt worden: "text" leer lassen.
  ${ctx.geraet?`\nGerät laut Auftrag: ${ctx.geraet}`:""}${ctx.problem && kind!=="problem"?`\nFehlerbeschreibung bei Annahme: ${ctx.problem}`:""}${ctx.positionen?.length?`\nPositionen im Auftrag: ${ctx.positionen.map(p=>p.bez).filter(Boolean).join(", ")}`:""}

  Antworte NUR mit JSON: {"transkript":"…","text":"…"}`;
  }
  function voiceParse(t){ const s=String(t||"").replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,""); const a=s.indexOf("{"), b=s.lastIndexOf("}");
    if(a<0||b<a) throw new GeminiError("parse","keine JSON-Antwort"); const o=JSON.parse(s.slice(a,b+1));
    return { transkript:String(o.transkript||"").trim(), text:String(o.text||"").replace(/\r/g,"").replace(/\n{3,}/g,"\n\n").trim() }; }
  // Wie wird die Sprachnotiz aufbereitet? own = eigener Gemini-Key · cloud = WerkDoc-Cloud (Key nur auf dem Server) · device = nur Spracherkennung des Geräts
  const voiceMode = () => geminiKey() ? "own" : (CLOUD?.user && typeof sb!=="undefined" && sb) ? "cloud" : "device";
  async function voiceCloud(kind, ctx, audio, rawText){
    const c={ firma:S.firma.name||"", geraet:ctx.geraet||"", problem:kind!=="problem" ? (ctx.problem||"") : "", positionen:(ctx.positionen||[]).map(p=>p?.bez).filter(Boolean).slice(0,15) };   // keine Preise/Kundendaten mitschicken
    const body = audio ? {art:kind, ctx:c, audio:{mime:audio.mime, data:audio.b64, sek:Math.round(audio.sec||0)}} : {art:kind, ctx:c, text:rawText};
    const j=await kiProxy(body, 95000, "sprachnotiz-ki");
    return { transkript:j.transkript||"", text:j.text||"", model:"WerkDoc-Cloud", nutzung:j.nutzung||null };
  }
  async function voiceKi(kind, ctx, audio, rawText){
    if(voiceMode()==="cloud") return voiceCloud(kind, ctx, audio, rawText);
    const parts=[{text:voicePrompt(kind, ctx)}];
    if(audio) parts.push({inline_data:{mime_type:audio.mime, data:audio.b64}});
    else parts.push({text:`Sprachnotiz (bereits als Text erkannt):\n"""${rawText}"""`});
    const r=await geminiCall(parts, {json:false, timeout:60000, total:110000});
    return { ...voiceParse(r.text), model:r.model };
  }

  /* Aufnahme-Fenster */
  let VOICE=null;
  async function startVoice(target, kind){
    if(VOICE) return; const ta=$("#"+target); if(!ta) return;
    const k=MIC_KIND[kind]||MIC_KIND.problem, mode=voiceMode(), hasKey=mode!=="device";
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    const canRec=!!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
    if(!canRec && !SR){ toast("Dieses Gerät unterstützt keine Sprachaufnahme – bitte die Diktierfunktion der Tastatur nutzen"); return; }
    const useAudio = hasKey && canRec;                      // bester Weg: Ton an die KI (Transkript + Aufbereitung in einem Schritt) – mit eigenem Key direkt, sonst über die WerkDoc-Cloud
    $("#micpanel")?.remove();
    document.body.insertAdjacentHTML("beforeend", `<div class="micpanel" id="micpanel" role="dialog" aria-label="${k.t}"><div class="mpcard">
      <div class="mphead"><span class="mpdot"></span><b>${k.t}</b><span class="mptime num" id="mpTime">0:00</span></div>
      <div class="mpwave" id="mpWave">${"<i></i>".repeat(28)}</div>
      <div class="mplive hint" id="mpLive">${k.bsp}</div>
      <div class="mpbusy"><span class="ocrspin"></span><span id="mpBusyTxt">KI formuliert den Text …</span></div>
      <div class="mpbtns"><button class="btn ghost" id="mpCancel">Abbrechen</button><button class="btn accent" id="mpDone">■ Fertig</button></div>
      <small class="mpnote">${useAudio?(mode==="cloud"?"Frei sprechen – die WerkDoc-KI macht daraus einen sauberen Text. Die Aufnahme wird verschlüsselt übertragen und nicht gespeichert.":"Frei sprechen – Gemini macht daraus einen sauberen Text. Die Aufnahme wird nicht gespeichert."):hasKey?"Spracherkennung des Geräts · die KI formuliert danach den Text.":"Spracherkennung des Geräts · für fachlich formulierte Texte unter Cloud-Sync anmelden."}</small></div></div>`);
    const panel=$("#micpanel"); requestAnimationFrame(()=>panel.classList.add("on"));
    const V=VOICE={target, kind, ta, chunks:[], live:"", fin:"", t0:Date.now(), stopped:false, cancel:false};
    const bars=$$("#mpWave i"), live=$("#mpLive");
    const close=()=>{ panel.classList.remove("on"); setTimeout(()=>panel.remove(),300); cleanup(); VOICE=null; };
    const cleanup=()=>{ clearInterval(V.tick); cancelAnimationFrame(V.raf); try{ V.rec?.state!=="inactive" && V.rec?.stop(); }catch(e){} try{ V.sr?.abort(); }catch(e){} V.stream?.getTracks().forEach(t=>t.stop()); try{ V.ac?.close(); }catch(e){} };
    V.tick=setInterval(()=>{ const s=Math.floor((Date.now()-V.t0)/1000); $("#mpTime").textContent=`${Math.floor(s/60)}:${pad(s%60)}`; if(s>=180) $("#mpDone")?.click(); }, 250);
    $("#mpCancel").onclick=()=>{ V.cancel=true; close(); };
    try{
      if(canRec){
        V.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true}});
        if(V.cancel || VOICE!==V){ V.stream.getTracks().forEach(t=>t.stop()); return; }   // v76: während der Mikrofon-Freigabe abgebrochen → Mikrofon sofort wieder aus
        const AC=window.AudioContext||window.webkitAudioContext; V.ac=new AC(); const an=V.ac.createAnalyser(); an.fftSize=256; V.ac.createMediaStreamSource(V.stream).connect(an);
        const data=new Uint8Array(an.frequencyBinCount);
        const draw=()=>{ an.getByteFrequencyData(data); bars.forEach((b,i)=>{ const v=data[2+i*2]||0; b.style.height=Math.max(6, Math.min(56, v/255*64))+"px"; }); V.raf=requestAnimationFrame(draw); }; draw();
        if(useAudio){ const mt=["audio/mp4","audio/webm;codecs=opus","audio/webm"].find(t=>MediaRecorder.isTypeSupported?.(t));
          V.rec=new MediaRecorder(V.stream, mt?{mimeType:mt}:undefined); V.rec.ondataavailable=e=>{ if(e.data?.size) V.chunks.push(e.data); }; V.rec.start(1000); }
      }
      if(SR && !useAudio){
        const sr=V.sr=new SR(); sr.lang="de-DE"; sr.continuous=true; sr.interimResults=true;
        sr.onresult=e=>{ let fin="", tmp=""; for(const r of e.results){ (r.isFinal? (fin+=r[0].transcript+" ") : (tmp+=r[0].transcript)); } V.fin=fin; live.classList.remove("hint"); live.textContent=(fin+tmp).trim()||"…"; };
        sr.onerror=e=>{ if(e.error==="not-allowed") { toast("Mikrofon/Spracherkennung nicht erlaubt"); close(); } };
        sr.onend=()=>{ if(!V.stopped && !V.cancel){ try{ sr.start(); }catch(e){} } };    // iOS beendet gern nach Pausen → weiter zuhören
        sr.start();
      } else if(useAudio){ live.textContent="Aufnahme läuft – einfach frei erzählen."; }
    }catch(e){
      if(V.cancel || VOICE!==V) return;                     // schon abgebrochen – nichts mehr anfassen
      close(); toast(e?.name==="NotAllowedError" ? "Mikrofon-Zugriff verweigert – in den iPhone-Einstellungen für WerkDoc/Safari erlauben" : "Mikrofon nicht verfügbar"); return;
    }
    $("#mpDone").onclick=async()=>{
      if(V.stopped) return; V.stopped=true; clearInterval(V.tick); cancelAnimationFrame(V.raf);
      panel.classList.add("busy"); $("#mpDone").hidden=true;
      try{
        let res;
        if(useAudio){
          $("#mpBusyTxt").textContent="Aufnahme wird vorbereitet …";
          const blob=await new Promise(r=>{ V.rec.onstop=()=>r(new Blob(V.chunks,{type:V.rec.mimeType||"audio/mp4"})); V.rec.stop(); });
          V.stream.getTracks().forEach(t=>t.stop());
          if(blob.size<1200 || Date.now()-V.t0<1200) throw new Error("Zu kurz – bitte etwas länger sprechen");
          let audio; try{ audio=await toWav16k(blob); }catch(e){ audio={b64:await blobB64(blob), mime:(blob.type||"audio/mp4").split(";")[0]}; }
          if(V.cancel) return;
          $("#mpBusyTxt").textContent="KI hört zu und formuliert den Text …";
          res=await voiceKi(kind, MIC_CTX(), audio);
        } else {
          try{ V.sr?.stop(); }catch(e){} await new Promise(r=>setTimeout(r,500));
          const raw=(V.fin||live.textContent||"").replace(/^…$/,"").trim();
          if(!raw || live.classList.contains("hint")) throw new Error("Es wurde nichts erkannt – bitte nochmal versuchen");
          if(hasKey){ $("#mpBusyTxt").textContent="KI formuliert den Text …"; try{ res=await voiceKi(kind, MIC_CTX(), null, raw); }catch(e){ res={transkript:raw, text:cleanSpeech(raw), lokal:true, err:e}; } }
          else res={transkript:raw, text:cleanSpeech(raw), lokal:true};
        }
        if(V.cancel) return;
        if(!res.text) throw new Error("Es wurde nichts Verständliches erkannt – bitte nochmal versuchen");
        close(); voiceInsert(ta, res);
      }catch(e){
        if(V.cancel) return;
        close(); toast(e instanceof GeminiError ? (e.code==="kiquota" ? gemMsg(e) : "KI nicht verfügbar: "+gemMsg(e)) : (e.message||"Sprachnotiz fehlgeschlagen"), e?.code==="kiquota" ? 5000 : undefined);
      }
    };
  }
  function voiceInsert(ta, res){
    const before=ta.value, sep=before.trim() ? (before.endsWith("\n")?"\n":"\n\n") : "";
    const ki=before+sep+res.text, roh=before+sep+res.transkript;
    ta.value=ki; ta.dispatchEvent(new Event("input",{bubbles:true}));
    ta.classList.remove("micnew"); void ta.offsetWidth; ta.classList.add("micnew");
    const fit=()=>{ ta.style.height="auto"; ta.style.height=Math.min(340, ta.scrollHeight+6)+"px"; }; fit(); requestAnimationFrame(fit);
    const field=ta.closest(".micfield")||ta.parentElement; field.nextElementSibling?.classList.contains("micres") && field.nextElementSibling.remove();
    field.insertAdjacentHTML("afterend", `<div class="micres">✓ ${res.lokal?"Bereinigt":"Von KI formuliert"}${res.nutzung?.limit?` <span class="micq" style="opacity:.7">(${res.nutzung.verbraucht}/${res.nutzung.limit} im Monat)</span>`:""}${res.transkript&&res.transkript!==res.text?` · <button type="button" data-mo>Original anzeigen</button>`:""} · <button type="button" data-mu>Rückgängig</button></div>`);
    const box=field.nextElementSibling;
    box.querySelector("[data-mu]").onclick=()=>{ ta.value=before; ta.dispatchEvent(new Event("input",{bubbles:true})); fit(); box.remove(); };
    const mo=box.querySelector("[data-mo]"); if(mo) mo.onclick=()=>{ const raw=ta.value===roh; ta.value = raw ? ki : roh; fit(); mo.textContent = raw ? "Original anzeigen" : "KI-Version anzeigen"; };
    toast(res.lokal ? (res.err ? "KI nicht erreichbar – Text nur bereinigt" : "Text übernommen") : "Text übernommen – bitte kurz prüfen");
  }

  /* ---------- Kein Zoomen der ganzen App (natives App-Gefühl) ---------- */
  // iOS ignoriert „user-scalable=no“ → Pinch-Gesten der Seite hier abfangen. Der Kalender-Zoom nutzt eigene Touch-Events und funktioniert weiter.
  for(const ev of ["gesturestart","gesturechange","gestureend"]) document.addEventListener(ev, e=>e.preventDefault(), {passive:false});
  document.addEventListener("touchmove", e=>{ if(e.touches.length>1 && e.cancelable) e.preventDefault(); }, {passive:false});

  /* ===================== v74: Gastmodus ===================== */
  function guestBanner(){
    if(!GUEST) return "";
    return `<button type="button" class="guestbar" data-act="guestReg"><span class="gbic">${LU.sparkle}</span><span class="gbtx"><b>Gastmodus</b><small>Testdaten nur auf diesem Gerät</small><em>Gefällt's dir? Jetzt kostenlos registrieren</em></span>${CHEV}</button>`;
  }
  function enterGuest(){
    try{ localStorage.removeItem(LS_GUEST); localStorage.setItem("wb-guest","1"); localStorage.removeItem("rm-recent"); }catch(e){ toast("Gastmodus geht in diesem Browser nicht (Speicher gesperrt)"); return; }
    document.documentElement.classList.add("guest-enter");
    setTimeout(()=>location.reload(), reducedMotion()?0:380);
  }
  async function guestWipe(){
    // Belegbilder und Auftragsfotos der Gastdaten entfernen, dann den Gast-Speicher
    const ids=[...S.ausgaben.map(x=>x.id), ...S.auftraege.flatMap(a=>(a.fotos||[]).map(f=>f.id))];
    for(const id of ids){ try{ BILD.cache.delete(id); await BILD.tx("readwrite", st=>st.delete(id)); }catch(e){} }
    try{ localStorage.removeItem(LS_GUEST); localStorage.removeItem("rm-recent"); }catch(e){}
  }
  function leaveGuest(target){
    const reg = target==="register";
    openPicker(reg ? "Jetzt registrieren?" : "Gastmodus beenden?", [
      { label: reg ? "Weiter zur Registrierung" : "Gastmodus beenden", sub:"Die Testdaten werden von diesem Gerät gelöscht. Dein richtiges Konto startet leer.", cls: reg ? "" : "danger" }
    ], async()=>{
      await guestWipe();
      try{ localStorage.removeItem("wb-guest"); sessionStorage.setItem("wb-after-guest", reg ? "register" : "login"); }catch(e){}
      location.reload();
    });
  }
  function resetGuest(){
    openPicker("Testdaten zurücksetzen?", [{ label:"Zurücksetzen", sub:"Alle Änderungen im Gastmodus gehen verloren, die Beispieldaten kommen frisch dazu.", cls:"danger" }], async()=>{
      await guestWipe(); for(const c of COLLS) S[c]=[]; S.firma={}; UNDO.length=0; guestSeed(); render(); toast("Testdaten zurückgesetzt");
    });
  }
  function guestSeed(){
    const d=today(), mk=(o)=>({ id:uid(), created:nowStamp(), verlauf:[], ...o });
    S.firma={ name:"Muster-Werkstatt", inhaber:"Max Mustermann", ansprechpartner:"Max Mustermann", strasse:"Hauptstraße 1", plz:"12345", ort:"Musterstadt",
      tel:"0151 00000000", mail:"info@muster-werkstatt.de", kleinunternehmer:true, ziel:14, pauschale:39, iban:"DE02 1203 0000 0000 2020 51", bank:"Musterbank", kontoinhaber:"Max Mustermann" };
    const K=[["Lena Hofmann","Gartenstraße 12","12345","Musterstadt","0151 2345678","lena@example.com"],
             ["Mehmet Yılmaz","Bahnhofstraße 3","12345","Musterstadt","0160 9876543","mehmet@example.com"],
             ["Sabine Krüger","Rosenweg 8","12346","Nachbarort","0171 5550123","sabine@example.com"]]
      .map(([name,strasse,plz,ort,tel,mail],i)=>({ id:uid(), nr:String(1001+i), name, strasse, plz, ort, tel, mail, created:d }));
    S.kunden=K;
    const T=[{ id:uid(), bez:"Display iPhone 13 (OLED)", artnr:"DSP-13", preis:149, ek:62, bestand:3, lager:"Schublade 2", einheit:"Stk." },
             { id:uid(), bez:"Akku Galaxy S22", artnr:"AKK-S22", preis:69, ek:21, bestand:5, lager:"Schublade 4", einheit:"Stk." },
             { id:uid(), bez:"Panzerglas universal", artnr:"PG-UNI", preis:15, ek:3, bestand:20, lager:"Theke", einheit:"Stk." }];
    S.teile=T;
    const P=(bez,preis,teil)=>({ bez, menge:1, einheit:teil?"Stk.":"psch.", preis, ...(teil?{teilId:teil.id}:{}) });
    S.auftraege=[
      mk({ nr:"1001", geraet:"iPhone 14 – Display gesprungen", problem:"Display gesprungen, Touch reagiert unten nicht.", imei:"35 291611 482736 4", kundeId:K[2].id, status:"reparatur", termin:d+"T10:00", erledigt:"", positionen:[P("Display iPhone 13 (OLED) (DSP-13)",149,T[0]), P("Arbeitszeit / Reparatur",39)] }),
      mk({ nr:"1002", geraet:"Galaxy S22 – Akkutausch", problem:"Akku hält keinen halben Tag.", kundeId:K[1].id, status:"fertig", termin:addDays(d,1)+"T14:30", erledigt:d, positionen:[P("Akku Galaxy S22 (AKK-S22)",69,T[1])] }),
      mk({ nr:"1003", geraet:"iPad Air – Ladebuchse", problem:"Lädt nur, wenn das Kabel schräg steckt.", kundeId:K[0].id, status:"angenommen", termin:addDays(d,2)+"T09:00", erledigt:"", positionen:[] })];
    const y=new Date().getFullYear(), N=(k,n)=>`${k}-${String(n).padStart(3,"0")}/${y}`;
    const doc=(o)=>{ const k=S.kunden.find(x=>x.id===o.kundeId); return mk({ typ:"rechnung", status:"offen", ku:true, mwst:0, brutto:true, rabatt:0, leistung:o.datum, geraet:"", imei:"",
      faellig:addDays(o.datum,14), notiz:"", empfaenger:empfaengerZeilen(k), kundenNr:kundenNr(k), ...o }); };
    S.rechnungen=[
      doc({ nr:N("RE",3), kundeId:K[0].id, datum:d, geraet:"iPhone 13 – Display", positionen:[P("Display iPhone 13 (OLED) (DSP-13)",149,T[0]), P("Panzerglas universal (PG-UNI)",15,T[2])] }),
      doc({ nr:N("RE",2), kundeId:K[1].id, datum:addDays(d,-3), status:"bezahlt", bezahltAm:addDays(d,-1), geraet:"Galaxy S22 – Akku", positionen:[P("Akku Galaxy S22 (AKK-S22)",69,T[1]), P("Arbeitszeit / Reparatur",39)] }),
      doc({ nr:N("RE",1), kundeId:K[2].id, datum:addDays(d,-24), status:"versendet", geraet:"Pixel 7 – Backcover", positionen:[P("Backcover Pixel 7",59), P("Arbeitszeit / Reparatur",39)] }),
      doc({ nr:"", status:"entwurf", kundeId:K[0].id, datum:d, empfaenger:undefined, kundenNr:undefined, positionen:[P("Reinigung AirPods Pro",29)] }),
      doc({ typ:"angebot", nr:N("AN",1), kundeId:K[1].id, datum:addDays(d,-1), faellig:addDays(d,29), positionen:[P("MacBook Air – Tastatur tauschen",219)] })];
    S.ausgaben=[];
    lsSave();
  }

  /* ---------- start ---------- */
  document.addEventListener("touchstart", ()=>{}, {passive:true});
  applyTheme(); applyStyle(); lsLoad();
  if(GUEST){ if(!localHasData()) guestSeed(); CLOUD.skip=true; render(); hideSplash(); }
  else { render(); connectDb(); authBoot(); }
  // first visit: show the short tour for Aufträge once
  setTimeout(()=>{ let seen=false; try{ seen=!!localStorage.getItem("rm-tour-home"); }catch(e){} if(!seen && UI.view==="home" && $("#sheet").hidden && !$("#auth:not([hidden])")) startTour("home"); }, 900);
}
