// Det lokale API-laget: svarer på de samme kallene som MTN-reg-serveren, men mot .nplan-filer lokalt.
// Ingen server, ingen innlogging. Hvert prosjekt er én .nplan-fil (gzippet JSON) brukeren eier; ressursbiblioteket og indeksen ligger i appens datamappe.
const { app } = require("electron");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const { beregn } = require("./engine.cjs");
const { fraMspdi } = require("./mspdi.cjs");

// Programmet het NordPlanner før 0.8.0. Finnes dataene fra da, brukes de der de ligger, så ingen
// prosjekter, ressursbibliotek eller koblinger til MTN-reg blir borte ved navnebyttet.
const GAMMEL_DATA = () => path.join(app.getPath("appData"), "NordPlanner", "nordplanner");
const DATA = () => (fs.existsSync(path.join(GAMMEL_DATA(), "indeks.json")) ? GAMMEL_DATA() : path.join(app.getPath("userData"), "nordplanner"));
const INDEKS = () => path.join(DATA(), "indeks.json");
const nyId = () => crypto.randomUUID();
const naa = () => new Date().toISOString();

let indeks = null; // { prosjekter: [{id, navn, nummer, fil}], bibliotek: [...], profil: {navn, logo} }
const aapne = new Map(); // id -> prosjektobjekt i minnet

function lesIndeks() {
  if (indeks) return indeks;
  try { indeks = JSON.parse(fs.readFileSync(INDEKS(), "utf8")); } catch { indeks = { prosjekter: [], bibliotek: [], profil: { navn: "", logo: null } }; }
  indeks.prosjekter ??= []; indeks.bibliotek ??= []; indeks.profil ??= { navn: "", logo: null };
  return indeks;
}
function skrivIndeks() { fs.mkdirSync(DATA(), { recursive: true }); fs.writeFileSync(INDEKS(), JSON.stringify(lesIndeks(), null, 2)); }

// ---------- .nplan: gzippet JSON ----------
function skrivFil(fil, prosjekt) { fs.mkdirSync(path.dirname(fil), { recursive: true }); fs.writeFileSync(fil, zlib.gzipSync(Buffer.from(JSON.stringify(prosjekt)))); }
function lesFilProsjekt(fil) {
  const raa = fs.readFileSync(fil); const buf = raa[0] === 0x1f && raa[1] === 0x8b ? zlib.gunzipSync(raa) : raa; // tåler både gzip og ren JSON
  const p = JSON.parse(buf.toString("utf8")); p.planer ??= []; p.revisjoner ??= {}; p.historikk ??= {}; return p;
}
function standardFil(navn) {
  const gammelMappe = path.join(app.getPath("home"), "NordPlanner"); const mappe = fs.existsSync(gammelMappe) ? gammelMappe : path.join(app.getPath("home"), "ViddePlanner"); const rent = String(navn || "Prosjekt").replace(/[^\p{L}\p{N} _.-]/gu, "").trim() || "Prosjekt";
  let fil = path.join(mappe, `${rent}.nplan`), n = 2; while (fs.existsSync(fil)) fil = path.join(mappe, `${rent} (${n++}).nplan`); return fil;
}
function lastProsjekt(id) {
  if (aapne.has(id)) return aapne.get(id);
  const rad = lesIndeks().prosjekter.find((p) => p.id === id); if (!rad) return null;
  try { const p = lesFilProsjekt(rad.fil); p._fil = rad.fil; aapne.set(id, p); return p; } catch { return null; }
}
function lagre(p) { if (p._fil) skrivFil(p._fil, utenPrivat(p)); }
const utenPrivat = (p) => { const { _fil, ...rest } = p; return rest; };

function nyttProsjekt(navn, fil) {
  const id = nyId(); const p = { id, navn: String(navn || "Nytt prosjekt").slice(0, 150), nummer: null, planer: [], revisjoner: {}, historikk: {}, opprettet: naa() };
  p._fil = fil || standardFil(p.navn); skrivFil(p._fil, utenPrivat(p));
  lesIndeks().prosjekter.push({ id, navn: p.navn, nummer: p.nummer, fil: p._fil }); skrivIndeks(); aapne.set(id, p); return p;
}
function aapneFil(fil) {
  const p = lesFilProsjekt(fil); p._fil = fil; const ix = lesIndeks();
  const fra = ix.prosjekter.find((x) => x.id === p.id || x.fil === fil);
  if (fra) { fra.navn = p.navn; fra.nummer = p.nummer; fra.fil = fil; } else ix.prosjekter.push({ id: p.id, navn: p.navn, nummer: p.nummer, fil });
  skrivIndeks(); aapne.set(p.id, p); return p;
}

// ---------- hjelpere ----------
const planIndeks = (p, planId) => p.planer.findIndex((x) => x.id === planId);
const finnPlanProsjekt = (planId) => { for (const rad of lesIndeks().prosjekter) { const p = lastProsjekt(rad.id); if (p && planIndeks(p, planId) >= 0) return p; } return null; };
const antall = (d) => (Array.isArray(d?.aktiviteter) ? d.aktiviteter.length : 0);
const gyldig = (d) => d && typeof d === "object" && Array.isArray(d.aktiviteter) && d.aktiviteter.length <= 10000 && JSON.stringify(d).length < 8_000_000;
const utPlan = (pl) => ({ id: pl.id, kildeSti: pl.kildeSti ?? null, navn: pl.navn, data: pl.data, basis: pl.basis ?? null, revisjon: pl.revisjon ?? 0, endret: pl.endret, endretAv: pl.endretAv ?? (lesIndeks().profil.navn || null), styrer: true });

function auto(p, pl) { // øyeblikksbilde minst hvert 10. minutt
  const h = (p.historikk[pl.id] ??= []); const sist = h[h.length - 1];
  if (sist && Date.now() - new Date(sist.laget).getTime() < 10 * 60000) return;
  h.push({ id: nyId(), data: pl.data, laget: naa(), lagetAv: lesIndeks().profil.navn || null, type: "auto" });
  const autoRader = h.filter((x) => x.type === "auto"); if (autoRader.length > 300) p.historikk[pl.id] = h.filter((x) => x.type !== "auto").concat(autoRader.slice(-300));
}
function snapshot(p, pl, type) { (p.historikk[pl.id] ??= []).push({ id: nyId(), data: pl.data, laget: naa(), lagetAv: lesIndeks().profil.navn || null, type }); }

// ---------- ruteren ----------
const J = (obj, status = 200) => ({ status, body: JSON.stringify(obj), contentType: "application/json" });
const FEIL = (feil, status = 400) => J({ feil }, status);

async function rut(method, rawpath, body) {
  const [sti, qs] = rawpath.split("?"); const q = new URLSearchParams(qs || "");
  const b = () => { try { return typeof body === "string" && body ? JSON.parse(body) : body && body.byteLength != null ? null : body || {}; } catch { return {}; } };
  const deler = sti.replace(/^\//, "").split("/"); // f.eks. ["prosjekt-plan", ":id", "revisjon"]
  const ix = lesIndeks();

  // --- profil / firma ---
  if (sti === "/kunde-auth/meg") return J({ navn: ix.profil.navn || "", logoUrl: ix.profil.logo || null, type: "bygg" });
  if (sti === "/tilleggsroller/meg") return J([]);
  if (sti === "/prosjekter" && method === "GET") return J(ix.prosjekter.map((p) => ({ id: p.id, navn: p.navn, nummer: p.nummer })));
  if (deler[0] === "prosjekter" && deler[2] === "grupper") return J([]);
  if (sti.startsWith("/tilgjengelighet") || sti.startsWith("/time-oppsett") || sti.startsWith("/prosjekt-kalender")) return FEIL("Ikke tilgjengelig offline", 404);

  // --- ressursbibliotek ---
  if (sti === "/prosjekt-plan/bibliotek/ressurser") {
    if (method === "GET") return J({ ressurser: ix.bibliotek, endret: ix.profil.bibliotekEndret || null });
    const inn = Array.isArray(b().ressurser) ? b().ressurser : []; const erstatt = !!b().erstatt;
    const m = new Map((erstatt ? [] : ix.bibliotek).map((r) => [String(r.navn).toLowerCase(), r]));
    for (const r of inn) if (r && r.navn) m.set(String(r.navn).toLowerCase(), r);
    ix.bibliotek = [...m.values()]; ix.profil.bibliotekEndret = naa(); skrivIndeks(); return J({ ok: true, antall: ix.bibliotek.length });
  }

  // --- MS Project: eksport (planleggeren lager MSPDI-XML selv) ---
  if (sti === "/prosjekt-plan/mspdi") {
    const xml = typeof body === "string" ? body : "";
    if (!xml.includes("http://schemas.microsoft.com/project")) return FEIL("Ugyldig plan");
    return { status: 200, body: xml, contentType: "application/xml; charset=utf-8" };
  }
  // --- MS Project / Primavera: import av fil ---
  if (deler[0] === "prosjekt-plan" && deler[1] === "prosjekt" && deler[3] === "import") {
    const p = lastProsjekt(deler[2]); if (!p) return FEIL("Fant ikke prosjektet", 404);
    const filnavn = String(q.get("filnavn") || "plan.xml");
    if (!/\.(xml|pmxml)$/i.test(filnavn)) return FEIL("Binære .mpp/.mpx/.xer kan leses når MPXJ (Java) er lagt inn. Eksporter planen til XML i MS Project («Lagre som» → XML) og last opp .xml.", 501);
    let ut; try { ut = fraMspdi(Buffer.from(body).toString("utf8")); } catch (e) { return FEIL("Kunne ikke lese fila (" + String(e.message).slice(0, 120) + ")"); }
    for (const a of ut.data.aktiviteter) delete a._filStart;
    const navn = (String(q.get("navn") || "").trim() || ut.navn || filnavn.replace(/\.[^.]+$/, "")).slice(0, 150); const id = nyId();
    p.planer.push({ id, navn, data: ut.data, basis: ut.basis || null, revisjon: 0, endret: naa(), endretAv: ix.profil.navn || null, opprettet: naa() });
    lagre(p); return J({ ok: true, id, antall: ut.data.aktiviteter.length, ressurser: (ut.data.ressurser || []).length, basis: !!ut.basis });
  }
  if (deler[0] === "prosjekt-plan" && deler[1] === "prosjekt" && deler[3] === "fra-fil" && deler[4] === "valg") return J({ finnes: null, felter: [] });
  if (deler[0] === "prosjekt-plan" && deler[1] === "prosjekt" && deler[3] === "fra-fil") return FEIL("Ikke tilgjengelig offline", 404);

  // --- 3-ukers plan ---
  if (deler[0] === "prosjekt-kortid") return kortidRut(method, deler, q, b);
  if (deler[0] === "prosjekt-fremdrift") return FEIL("Ikke tilgjengelig offline", 404);

  // --- prosjektets planer ---
  if (deler[0] === "prosjekt-plan" && deler[1] === "prosjekt" && deler.length === 3) {
    const p = lastProsjekt(deler[2]); if (!p) return FEIL("Fant ikke prosjektet", 404);
    if (method === "GET") return J({ styrer: true, prosjekt: { nummer: p.nummer, navn: p.navn }, planer: p.planer.map((pl) => ({ id: pl.id, navn: pl.navn, revisjon: pl.revisjon ?? 0, endret: pl.endret, opprettet: pl.opprettet, antall: antall(pl.data) })) });
    // POST: ny plan
    const data = b().data ?? { aktiviteter: [], prosjektStart: new Date().toISOString().slice(0, 10), fridager: [], nesteUid: 1 };
    if (!gyldig(data)) return FEIL("Ugyldig plan"); const id = nyId();
    p.planer.push({ id, navn: String(b().navn || "Fremdriftsplan").slice(0, 150), data, basis: null, revisjon: 0, endret: naa(), endretAv: ix.profil.navn || null, opprettet: naa() });
    lagre(p); return J({ ok: true, id });
  }

  // --- én plan: /prosjekt-plan/:id[/...] ---
  if (deler[0] === "prosjekt-plan" && deler[1] && deler[1] !== "bibliotek") {
    const id = deler[1]; const under = deler[2];
    // oppslag som ikke er bundet til én plan
    if (id === "revisjon" && under) { const p = finnRevisjon(under); if (!p) return FEIL("Fant ikke revisjonen", 404); return J({ nr: p.r.nr, data: p.r.data, laget: p.r.laget }); }
    if (id === "historikk" && under) {
      const h = finnHistorikk(under); if (!h) return FEIL("Fant ikke versjonen", 404);
      if (deler[3] === "gjenopprett" && method === "POST") { const pl = h.p.planer[planIndeks(h.p, h.planId)]; snapshot(h.p, pl, "gjenoppretting"); pl.data = h.h.data; pl.endret = naa(); lagre(h.p); return J({ ok: true, data: h.h.data }); }
      return J({ data: h.h.data, laget: h.h.laget });
    }
    const p = finnPlanProsjekt(id); if (!p) return FEIL("Fant ikke planen", 404);
    const pl = p.planer[planIndeks(p, id)];

    if (!under) {
      if (method === "GET") return J({ ...utPlan(pl), kildeEndret: null, autoHentet: false });
      if (method === "PUT") { const data = b().data; if (!gyldig(data)) return FEIL("Ugyldig plan"); auto(p, pl); pl.data = data; if (b().navn) pl.navn = String(b().navn).slice(0, 150); pl.endret = naa(); lagre(p); return J({ ok: true }); }
      if (method === "DELETE") { p.planer.splice(planIndeks(p, id), 1); delete p.revisjoner[id]; delete p.historikk[id]; lagre(p); return J({ ok: true }); }
    }
    if (under === "okt") { snapshot(p, pl, "okt-start"); lagre(p); return J({ ok: true, hid: (p.historikk[id].at(-1)).id }); }
    if (under === "revisjon" && method === "POST") { const nr = (pl.revisjon ?? 0) + 1; (p.revisjoner[id] ??= []).push({ id: nyId(), nr, data: pl.data, laget: naa(), lagetAv: ix.profil.navn || null, kommentar: String(b().kommentar || "").slice(0, 500) || null }); pl.revisjon = nr; snapshot(p, pl, "revisjon"); lagre(p); return J({ ok: true, nr }); }
    if (under === "revisjoner") return J((p.revisjoner[id] ?? []).slice().reverse().map((r) => ({ id: r.id, nr: r.nr, laget: r.laget, lagetAv: r.lagetAv, kommentar: r.kommentar })));
    if (under === "basis" && method === "POST") { pl.basis = b().basis ?? null; lagre(p); return J({ ok: true }); }
    if (under === "historikk") return J((p.historikk[id] ?? []).slice().reverse().slice(0, 400).map((r) => ({ id: r.id, laget: r.laget, lagetAv: r.lagetAv, type: r.type, antall: antall(r.data) })));
    if (under === "kildeversjoner") return J([]);
    if (under === "hent-fra-fil") return FEIL("Planen er ikke laget fra en fil", 400);
    if (under === "kopier" && method === "POST") { const mal = lastProsjekt(String(b().prosjektId || "")); if (!mal) return FEIL("Fant ikke prosjektet", 404); const nid = nyId(); mal.planer.push({ id: nid, navn: String(b().navn || pl.navn).slice(0, 150), data: pl.data, basis: pl.basis, revisjon: 0, endret: naa(), endretAv: ix.profil.navn || null, opprettet: naa() }); lagre(mal); return J({ ok: true, id: nid, prosjekt: mal.navn }); }
  }
  return FEIL("Ukjent kall: " + sti, 404);
}
function finnRevisjon(rid) { for (const rad of lesIndeks().prosjekter) { const p = lastProsjekt(rad.id); if (!p) continue; for (const liste of Object.values(p.revisjoner)) { const r = liste.find((x) => x.id === rid); if (r) return { p, r }; } } return null; }
function finnHistorikk(hid) { for (const rad of lesIndeks().prosjekter) { const p = lastProsjekt(rad.id); if (!p) continue; for (const [planId, liste] of Object.entries(p.historikk)) { const h = liste.find((x) => x.id === hid); if (h) return { p, planId, h }; } } return null; }

// ---------- 3-ukers plan (kortidsplan) ----------
const tomKortid = () => ({ rader: [], visHelg: false, antallUker: 3, visKryss: false, firmaFarger: {}, revidert: null, revidertAv: null, versjoner: [] });
function firmaerFor(p) {
  const s = new Set();
  for (const pl of p.planer) { for (const a of pl.data?.aktiviteter ?? []) if (a.firma) s.add(String(a.firma).trim()); for (const q of pl.data?.ressurser ?? []) if (q.navn) s.add(String(q.navn).trim()); }
  return [...s].filter((x) => x && x.length <= 120).sort((a, b) => a.localeCompare(b, "nb"));
}
// Prosjektets plan = sist endrede plan med aktiviteter; datoer regnes med motoren (som portalen)
function prosjektetsPlan(p) {
  const pl = p.planer.filter((x) => (x.data?.aktiviteter ?? []).length).sort((a, b) => String(b.endret).localeCompare(String(a.endret)))[0]; if (!pl) return null;
  const d = pl.data; const { r } = beregn(d); const res = new Map((d.ressurser ?? []).map((q) => [Number(q.uid), String(q.navn ?? "")]));
  const rader = []; const stakk = [];
  (d.aktiviteter ?? []).forEach((a, i) => {
    const niva = Number(a.niva ?? 0); while (stakk.length && stakk[stakk.length - 1].niva >= niva) stakk.pop(); const b = r[i]; if (!b) return;
    if (b.sammendrag) { stakk.push({ niva, navn: String(a.navn ?? "") }); return; }
    if (a.inaktiv || !b.start) return;
    const firma = String(a.firma ?? "").trim() || (a.tildelinger ?? []).map((t) => res.get(Number(t.ressurs))).filter(Boolean).join(", ");
    rader.push({ uid: Number(a.uid), navn: String(a.navn ?? ""), seksjon: stakk.length ? stakk[stakk.length - 1].navn : null, start: b.start, slutt: b.milepael ? b.start : b.slutt, firma: firma || "", milepael: !!b.milepael });
  });
  return { navn: pl.navn, rader };
}
function kortidRut(method, deler, q, b) {
  const p = lastProsjekt(deler[1]); if (!p) return FEIL("Fant ikke prosjektet", 404);
  const k = (p.kortid ??= tomKortid()); const under = deler[2]; const navn = lesIndeks().profil.navn || null;
  const maxNr = () => k.versjoner.reduce((m, v) => Math.max(m, v.nr), 0);
  if (!under) {
    if (method === "GET") return J({ festet: [], antallUker: k.antallUker, visKryss: k.visKryss, firmaFarger: k.firmaFarger, rader: k.rader, revidert: k.revidert, revidertAv: k.revidertAv, styrer: true, visHelg: k.visHelg, revisjonNr: maxNr(), prosjekt: { navn: p.navn, nummer: p.nummer }, firmaer: firmaerFor(p) });
    if (method === "PUT") {
      const d = b(); if (!Array.isArray(d.rader)) return FEIL("Ugyldig plan");
      k.rader = d.rader.slice(0, 500); k.visHelg = d.visHelg === true;
      if (Number.isFinite(Number(d.antallUker))) k.antallUker = Math.min(8, Math.max(1, Math.round(Number(d.antallUker))));
      if (typeof d.visKryss === "boolean") k.visKryss = d.visKryss;
      if (d.firmaFarger && typeof d.firmaFarger === "object") k.firmaFarger = d.firmaFarger;
      let nr = null; if (d.revisjon === true) { nr = maxNr() + 1; k.versjoner.push({ id: nyId(), nr, laget: naa(), lagetAv: navn, rader: k.rader, visHelg: k.visHelg }); k.revidert = naa(); k.revidertAv = navn; }
      lagre(p); return J({ ok: true, nr });
    }
    if (method === "DELETE") { const hadde = k.versjoner.length; p.kortid = tomKortid(); const revisjoner = q.get("revisjoner") === "1" ? hadde : 0; if (q.get("revisjoner") !== "1") p.kortid.versjoner = k.versjoner; lagre(p); return J({ ok: true, revisjoner }); }
  }
  if (under === "versjoner" && !deler[3]) return J(k.versjoner.slice().reverse().map((v) => ({ id: v.id, nr: v.nr, laget: v.laget, lagetAv: v.lagetAv })));
  if (under === "versjoner" && deler[3]) { const v = k.versjoner.find((x) => x.id === deler[3]); return v ? J({ id: v.id, nr: v.nr, laget: v.laget, lagetAv: v.lagetAv, rader: v.rader, visHelg: v.visHelg }) : FEIL("Fant ikke revisjonen", 404); }
  if (under === "forslag") {
    const fra = q.get("fra") || "", til = q.get("til") || ""; if (!/^\d{4}-\d{2}-\d{2}$/.test(fra) || !/^\d{4}-\d{2}-\d{2}$/.test(til)) return FEIL("Ugyldig periode");
    const pp = prosjektetsPlan(p); if (!pp) return FEIL("Prosjektet har ingen plan i planleggeren ennå", 404);
    // seksjoner og nr: rekkefølgen i hovedplanen, så 3-ukers planen kan ordnes likt
    return J({ plan: pp.navn, seksjoner: [...new Set(pp.rader.map((a) => a.seksjon).filter(Boolean))],
      aktiviteter: pp.rader.map((a, nr) => ({ a, nr })).filter(({ a }) => !a.milepael && a.slutt >= fra && a.start <= til).slice(0, 300).map(({ a, nr }) => ({ uid: a.uid, navn: a.navn, firma: a.firma, start: a.start, slutt: a.slutt, seksjon: a.seksjon, nr })) });
  }
  if (under === "hendelse" || under === "fest") return FEIL("Prosjektkalenderen er ikke med offline ennå", 501);
  return FEIL("Ukjent kall", 404);
}

module.exports = {
  rut,
  nyttProsjekt: (navn, fil) => { const p = nyttProsjekt(navn, fil); return { id: p.id, navn: p.navn, fil: p._fil }; },
  aapneFil: (fil) => { const p = aapneFil(fil); return { id: p.id, navn: p.navn, fil: p._fil }; },
  listProsjekter: () => lesIndeks().prosjekter.map((p) => ({ id: p.id, navn: p.navn, fil: p.fil })),
  profil: () => lesIndeks().profil,
  settProfil: (pr) => { const ix = lesIndeks(); ix.profil = { ...ix.profil, ...pr }; skrivIndeks(); return ix.profil; },
  filFor: (id) => (lesIndeks().prosjekter.find((p) => p.id === id) || {}).fil || null,
  leggInnProsjekt: (navn, planerInn) => {
    const pr = nyttProsjekt(navn || "MTN-reg-prosjekt");
    for (const pl of (planerInn || [])) pr.planer.push({ id: nyId(), navn: pl.navn || "Fremdriftsplan", data: pl.data, basis: pl.basis || null, revisjon: pl.revisjon || 0, endret: naa(), endretAv: lesIndeks().profil.navn || null, opprettet: naa(), mtnPlanId: pl.id || null, mtnProsjektId: pl.mtnProsjektId || null,
      mtnBasis: pl.id ? { ...JSON.parse(JSON.stringify(pl.data || {})), __navn: pl.navn || "Fremdriftsplan" } : null });
    pr.mtnProsjektId = (planerInn || []).map((x) => x.mtnProsjektId).find(Boolean) || null;
    lagre(pr); return { id: pr.id, navn: pr.navn, fil: pr._fil };
  },
  // Synk mot MTN-reg (mtnsynk.cjs) jobber på selve prosjektobjektet
  ra: (id) => lastProsjekt(id),
  lagreRa: (p) => lagre(p),
  nyId,
  kobletTil: (id) => { const p = lastProsjekt(id); return p ? { mtnProsjektId: p.mtnProsjektId || (p.planer.find((x) => x.mtnProsjektId) || {}).mtnProsjektId || null, sistSynket: p.mtnSistSynket || null } : null; },
  kobleTil: (id, pid) => { const p = lastProsjekt(id); if (!p) return false; p.mtnProsjektId = pid; lagre(p); return true; },
  plansFor: (id) => { const pr = lastProsjekt(id); return pr ? pr.planer.map((pl) => ({ id: pl.id, navn: pl.navn, data: pl.data, mtnPlanId: pl.mtnPlanId || null })) : []; },
  settMtnPlanId: (lokalPlanId, mtnPlanId, mtnProsjektId) => { for (const rad of lesIndeks().prosjekter) { const pr = lastProsjekt(rad.id); if (!pr) continue; const pl = pr.planer.find((x) => x.id === lokalPlanId); if (pl) { pl.mtnPlanId = mtnPlanId; pl.mtnProsjektId = mtnProsjektId; lagre(pr); return true; } } return false; },
  importerMsFil: (filsti) => {
    const navnFil = path.basename(filsti);
    if (!/\.(xml|pmxml)$/i.test(navnFil)) return { feil: "Binære .mpp/.mpx/.xer kan leses når MPXJ (Java) er lagt inn. Eksporter planen til XML i MS Project («Lagre som» → XML) og velg .xml-fila." };
    let ut; try { ut = fraMspdi(fs.readFileSync(filsti, "utf8")); } catch (e) { return { feil: "Kunne ikke lese fila (" + String(e.message).slice(0, 140) + ")" }; }
    for (const a of ut.data.aktiviteter) delete a._filStart;
    const navn = (ut.navn || navnFil.replace(/\.[^.]+$/, "")).slice(0, 150);
    const p = nyttProsjekt(navn);
    p.planer.push({ id: nyId(), navn, data: ut.data, basis: ut.basis || null, revisjon: 0, endret: naa(), endretAv: lesIndeks().profil.navn || null, opprettet: naa() });
    lagre(p); return { id: p.id, navn: p.navn, fil: p._fil, aktiviteter: ut.data.aktiviteter.length };
  },
  seedDemo: () => {
    const p = nyttProsjekt("Demo project (example data)");
    p.planer.push({ id: nyId(), navn: "Main schedule", basis: null, revisjon: 0, endret: naa(), endretAv: null, opprettet: naa(),
      data: { prosjektStart: "2026-01-05", fridager: [], nesteUid: 6, aktiviteter: [
        { uid: 1, navn: "Foundation and footing", niva: 0, varighet: 8, forgjengere: [], ferdig: 100, firma: "Example Groundworks Ltd" },
        { uid: 2, navn: "Concrete and masonry", niva: 0, varighet: 10, forgjengere: [{ uid: 1, type: "FS", lag: 0 }], ferdig: 40, firma: "Example Masonry Ltd" },
        { uid: 3, navn: "Carpentry: framing", niva: 0, varighet: 12, forgjengere: [{ uid: 2, type: "SS", lag: 3 }], ferdig: 0, firma: "Example Build Ltd" },
        { uid: 4, navn: "Roof and weatherproofing", niva: 0, varighet: 6, forgjengere: [{ uid: 3, type: "FS", lag: 0 }], ferdig: 0, firma: "Example Build Ltd" },
        { uid: 5, navn: "Handover", niva: 0, varighet: 0, forgjengere: [{ uid: 4, type: "FS", lag: 0 }], ferdig: 0 },
      ], ressurser: [
        { uid: 1, navn: "Carpenter 1", type: "arbeid", maks: 100, sats: 650, gruppe: "Example Build Ltd", tilgj: { stilling: 100, turnus: null, fravaer: [{ fra: "2026-01-19", til: "2026-01-23", type: "ferie" }] } },
        { uid: 2, navn: "Carpenter 2", type: "arbeid", maks: 100, sats: 620, gruppe: "Example Build Ltd", tilgj: { stilling: 100, turnus: null, fravaer: [] } },
        { uid: 3, navn: "Excavator", type: "arbeid", maks: 100, sats: 1200, gruppe: "Example Groundworks Ltd", tilgj: null },
      ], nesteRessurs: 4 } });
      p.planer[p.planer.length - 1].data.aktiviteter[2].tildelinger = [{ ressurs: 1, enheter: 100 }, { ressurs: 2, enheter: 100 }];
      p.planer[p.planer.length - 1].data.aktiviteter[0].tildelinger = [{ ressurs: 3, enheter: 100 }];
    lagre(p); return p.id;
  },
};
