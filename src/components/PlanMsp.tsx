// Flere funksjoner fra MS Project i planleggeren (portalen og ViddePlanner bruker samme fil):
//  Planlegging: oppgavetyper (fast enheter/varighet/arbeid) og innsatsstyrt, delte aktiviteter, delprosjekter, arbeidskontur og satser fra en dato
//  Oppfølging: basisplan 0–10 og sporings-Gantt, opptjent verdi, sammenligning av versjoner, budsjett
//  Visninger: teamplanlegger, oppgavebruk og ressursbruk (timer per dag/uke/måned), gruppering og utheving, flere rapporter
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { api } from "../api";
import { barnAv, beregn, firmaFarge, fraIso, iso, timefordeling, KONTURER, type PlanData, type PlanAkt, type Beregnet, type Ressurs, type Oppgavetype, type Kontur, type Del, type Basis, type Kalender } from "./planMotor";

const DAG = 864e5;
const j = (r: Response) => r.json().catch(() => ({}));
const dT = (s: string | null | undefined) => (s ? fraIso(s).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
const kr = (n: number) => `${Math.round(n || 0).toLocaleString("nb-NO")} kr`;
const tall = (n: number, d = 1) => (Math.round((n || 0) * 10 ** d) / 10 ** d).toLocaleString("nb-NO");
const kort: CSSProperties = { margin: 0, display: "grid", gap: 8 };
const th: CSSProperties = { textAlign: "left", padding: "4px 6px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap", fontWeight: 600 };
const td: CSSProperties = { padding: "3px 6px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
const tdH: CSSProperties = { ...td, textAlign: "right" };
type Kal = Pick<Kalender, "dato" | "til" | "tilBakover" | "mellom" | "erArbeidsdag">;
function ukeNr(s: string) { const t = fraIso(s); t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); const f = new Date(t.getFullYear(), 0, 4); return 1 + Math.round(((t.getTime() - f.getTime()) / DAG - 3 + ((f.getDay() + 6) % 7)) / 7); }
const periodeAv = (s: string, per: "dag" | "uke" | "mnd") => (per === "dag" ? s : per === "uke" ? `${s.slice(0, 4)}-U${String(ukeNr(s)).padStart(2, "0")}` : s.slice(0, 7));
const periodeTekst = (k: string, per: "dag" | "uke" | "mnd") => (per === "dag" ? dT(k).slice(0, 5) : per === "uke" ? `U${Number(k.slice(6))}` : fraIso(`${k}-01`).toLocaleDateString("nb-NO", { month: "short", year: "2-digit" }));
function Modal({ tittel, lukk, children, bredde = 720 }: { tittel: string; lukk: () => void; children: React.ReactNode; bredde?: number }) {
  return <div onClick={lukk} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "grid", placeItems: "center", padding: 16 }}>
    <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: `min(${bredde}px, 100%)`, maxHeight: "90vh", overflowY: "auto", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ fontSize: 16, flex: 1 }}>{tittel}</b><button className="secondary" onClick={lukk}>✕</button></div>{children}</div></div>;
}

// ---------- Oppgavetyper og innsatsstyrt (som MS Project) ----------
// Kalles etter hver endring: sammenligner aktivitetene før og etter, og justerer varighet eller enheter etter oppgavetypen.
//  Fast enheter: endres enhetene eller ressursene, regnes varigheten om så arbeidet står (endres varigheten, endres arbeidet).
//  Fast arbeid:  arbeidet står alltid fast – endres varigheten, regnes enhetene om; endres enhetene, regnes varigheten om.
//  Fast varighet: varigheten står – endres enhetene, endres arbeidet; legges ressurser til (innsatsstyrt), deles arbeidet på flere.
//  Innsatsstyrt: når ressurser legges til eller fjernes, beholdes arbeidet.
export function medOppgavetyper(gml: PlanData, ny: PlanData): PlanData {
  if (!ny.aktiviteter.some((a) => a.oppgavetype)) return ny;
  const fra = new Map(gml.aktiviteter.map((a) => [a.uid, a])); const ress = new Map((ny.ressurser ?? []).map((r) => [r.uid, r]));
  const arbEnh = (a: PlanAkt) => (a.tildelinger ?? []).filter((t) => ress.get(t.ressurs)?.type === "arbeid");
  const sumE = (a: PlanAkt) => arbEnh(a).reduce((s, t) => s + (t.enheter || 0), 0);
  let endret = false;
  const l = ny.aktiviteter.map((a) => {
    const o = fra.get(a.uid); const type = a.oppgavetype; if (!o || !type || (a.varighet || 0) <= 0 || (o.varighet || 0) <= 0) return a;
    const durEndret = (a.varighet || 0) !== (o.varighet || 0); const tildEndret = JSON.stringify(arbEnh(a)) !== JSON.stringify(arbEnh(o));
    if (!durEndret && !tildEndret) return a;
    const U0 = sumE(o), U1 = sumE(a); const W = (o.varighet || 0) * U0; // arbeid i «dag-prosent»
    const settDur = (v: number) => { const nv = Math.max(1, Math.round(v)); return nv === a.varighet ? a : { ...a, varighet: nv, varighetMin: a.varighetMin != null && a.varighet ? Math.round(a.varighetMin * nv / a.varighet) : a.varighetMin }; };
    if (durEndret && !tildEndret) {
      if (type === "arbeid" && U0 > 0) { endret = true; const f = (o.varighet || 0) / (a.varighet || 1); return { ...a, tildelinger: (a.tildelinger ?? []).map((t) => (ress.get(t.ressurs)?.type === "arbeid" ? { ...t, enheter: Math.round((t.enheter || 0) * f) } : t)) }; }
      return a; // fast enheter / fast varighet: arbeidet følger varigheten
    }
    if (U0 <= 0 || U1 <= 0) return a;
    const sett0 = new Set(arbEnh(o).map((t) => t.ressurs)), sett1 = new Set(arbEnh(a).map((t) => t.ressurs));
    const andreRessurser = sett0.size !== sett1.size || [...sett1].some((x) => !sett0.has(x));
    if (andreRessurser && a.innsats) {
      endret = true;
      if (type === "varighet") { const f = U0 / U1; return { ...a, tildelinger: (a.tildelinger ?? []).map((t) => (ress.get(t.ressurs)?.type === "arbeid" ? { ...t, enheter: Math.round((t.enheter || 0) * f) } : t)) }; }
      return settDur(W / U1);
    }
    if (!andreRessurser && (type === "enheter" || type === "arbeid")) { endret = true; return settDur(W / U1); }
    return a;
  });
  return endret ? { ...ny, aktiviteter: l } : ny;
}

// Felter i «Aktivitetsinformasjon»: oppgavetype, innsatsstyrt, budsjett og delt aktivitet
export type MspFelt = { oppgavetype: Oppgavetype | ""; innsats: boolean; budsjett: number; deler: Del[] };
export const mspFeltFra = (a: PlanAkt): MspFelt => ({ oppgavetype: a.oppgavetype ?? "", innsats: !!a.innsats, budsjett: a.budsjett ?? 0, deler: a.deler ?? [] });
export const mspFeltTil = (v: MspFelt): Partial<PlanAkt> => ({ oppgavetype: v.oppgavetype || null, innsats: v.innsats || undefined, budsjett: Number(v.budsjett) || null, deler: v.deler.filter((x) => x.etter > 0 && x.pause > 0).length ? v.deler.filter((x) => x.etter > 0 && x.pause > 0) : null });
export function MspDetaljFelter({ v, sett, sammendrag, varighet }: { v: MspFelt; sett: (v: MspFelt) => void; sammendrag: boolean; varighet: number }) {
  const f: CSSProperties = { display: "grid", gap: 3, fontSize: 13 };
  return <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
      {!sammendrag && <label style={f}>Oppgavetype<select value={v.oppgavetype} onChange={(e) => sett({ ...v, oppgavetype: e.target.value as MspFelt["oppgavetype"] })}>
        <option value="">Vanlig (arbeidet følger varigheten)</option><option value="enheter">Fast enheter</option><option value="varighet">Fast varighet</option><option value="arbeid">Fast arbeid</option></select></label>}
      {!sammendrag && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }} title="Når ressurser legges til eller fjernes, beholdes arbeidet (timene)"><input type="checkbox" style={{ width: "auto" }} checked={v.innsats} onChange={(e) => sett({ ...v, innsats: e.target.checked })} /> Innsatsstyrt</label>}
      <label style={f}>Budsjett (kr)<input type="number" min={0} value={v.budsjett || ""} onChange={(e) => sett({ ...v, budsjett: Number(e.target.value) || 0 })} /></label>
    </div>
    {!sammendrag && varighet > 1 && <div style={{ display: "grid", gap: 4 }}>
      <b style={{ fontSize: 13 }}>✂ Delt aktivitet</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Arbeidet stopper etter et antall arbeidsdager og fortsetter etter pausen – som «Del aktivitet» i MS Project.</span>
      {v.deler.map((d, k) => <div key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
        Pause etter<input type="number" min={1} max={varighet - 1} value={d.etter} onChange={(e) => sett({ ...v, deler: v.deler.map((x, y) => (y === k ? { ...x, etter: Number(e.target.value) || 0 } : x)) })} style={{ width: 70 }} />arbeidsdager, i
        <input type="number" min={1} value={d.pause} onChange={(e) => sett({ ...v, deler: v.deler.map((x, y) => (y === k ? { ...x, pause: Number(e.target.value) || 0 } : x)) })} style={{ width: 70 }} />dager
        <button className="secondary" style={{ fontSize: 11, padding: "2px 6px" }} onClick={() => sett({ ...v, deler: v.deler.filter((_, y) => y !== k) })}>✕</button></div>)}
      <div><button className="secondary" style={{ fontSize: 12 }} onClick={() => sett({ ...v, deler: [...v.deler, { etter: Math.max(1, Math.floor(varighet / 2)), pause: 2 }] })}>＋ Legg til pause</button></div>
    </div>}
  </div>;
}
export function KonturVelger({ verdi, sett }: { verdi: Kontur | null | undefined; sett: (k: Kontur | null) => void }) {
  return <select value={verdi ?? "flat"} title="Arbeidskontur: hvordan timene fordeles over aktiviteten" onChange={(e) => sett(e.target.value === "flat" ? null : (e.target.value as Kontur))} style={{ width: 130 }}>{KONTURER.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>;
}

// ---------- Satser fra en dato (kostnadssatser) ----------
export function SatserDialog({ r, kan, sett, lukk }: { r: Ressurs; kan: boolean; sett: (satser: { fra: string; sats: number }[] | null) => void; lukk: () => void }) {
  const [l, setL] = useState(r.satser ?? []);
  return <Modal tittel={`💱 Timesatser – ${r.navn}`} lukk={lukk} bredde={480}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Grunnsats {kr(r.sats)}. Legg inn en ny sats som gjelder fra en dato (f.eks. lønnsoppgjør). Kostnaden regnes per dag med satsen som gjelder den dagen.</span>
    {l.map((x, k) => <div key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Fra<input type="date" disabled={!kan} value={x.fra} onChange={(e) => setL(l.map((y, q) => (q === k ? { ...y, fra: e.target.value } : y)))} />
      <input type="number" min={0} disabled={!kan} value={x.sats} onChange={(e) => setL(l.map((y, q) => (q === k ? { ...y, sats: Number(e.target.value) || 0 } : y)))} style={{ width: 100 }} />kr/t
      {kan && <button className="secondary" style={{ fontSize: 11, padding: "2px 6px" }} onClick={() => setL(l.filter((_, q) => q !== k))}>✕</button>}</div>)}
    {kan && <div style={{ display: "flex", gap: 8 }}><button className="secondary" onClick={() => setL([...l, { fra: iso(new Date()), sats: r.sats }])}>＋ Ny sats</button>
      <button onClick={() => { const ok = l.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.fra)).sort((a, b) => a.fra.localeCompare(b.fra)); sett(ok.length ? ok : null); lukk(); }}>Lagre</button></div>}
  </Modal>;
}

// ---------- Delprosjekter ----------
// Setter inn en annen plan i prosjektet som egen gren (sammendrag med alle aktivitetene under). Koblinger inne i delprosjektet beholdes,
// ressurser med samme navn brukes, nye legges til. «Oppdater» henter delprosjektet på nytt (koblinger til og fra sammendraget beholdes).
function settInnDel(d: PlanData, kilde: PlanData, navn: string, planId: string, etter: number | null, erstatt?: number): PlanData {
  const l = [...d.aktiviteter]; let u = d.nesteUid; const ressurser = [...(d.ressurser ?? [])]; let ur = d.nesteRessurs ?? Math.max(0, ...ressurser.map((r) => r.uid)) + 1;
  const rKart = new Map<number, number>(); for (const r of kilde.ressurser ?? []) { const f = ressurser.find((x) => x.navn.toLowerCase() === r.navn.toLowerCase()); if (f) rKart.set(r.uid, f.uid); else { ressurser.push({ ...r, uid: ur }); rKart.set(r.uid, ur++); } }
  let pos: number; let niva: number; let topp: PlanAkt;
  if (erstatt != null) { pos = erstatt; niva = l[erstatt].niva; topp = { ...l[erstatt], delprosjekt: { planId, navn, hentet: iso(new Date()) } }; const b = barnAv(l, erstatt); l.splice(erstatt, 1 + b.length); }
  else { pos = etter == null ? l.length : etter + 1 + barnAv(l, etter).length; niva = etter == null ? 0 : l[etter].niva; topp = { uid: u++, navn: `🧩 ${navn}`, niva, varighet: 0, forgjengere: [], ferdig: 0, delprosjekt: { planId, navn, hentet: iso(new Date()) } }; }
  const uKart = new Map<number, number>(); for (const a of kilde.aktiviteter) uKart.set(a.uid, u++);
  const nye = kilde.aktiviteter.map((a) => ({ ...a, uid: uKart.get(a.uid)!, niva: niva + 1 + a.niva, forgjengere: (a.forgjengere ?? []).filter((f) => uKart.has(f.uid)).map((f) => ({ ...f, uid: uKart.get(f.uid)! })),
    tildelinger: (a.tildelinger ?? []).filter((t) => rKart.has(t.ressurs)).map((t) => ({ ...t, ressurs: rKart.get(t.ressurs)! })), start: a.start ?? null }));
  if (!nye.length) return d;
  l.splice(pos, 0, topp, ...nye);
  return { ...d, aktiviteter: l, nesteUid: u, ressurser, nesteRessurs: ur };
}
export function DelprosjektDialog({ prosjektId, planId, d, merket, endre, lukk }: { prosjektId: string; planId: string; d: PlanData; merket: number | null; endre: (f: (d: PlanData) => PlanData) => void; lukk: () => void }) {
  const [planer, setPlaner] = useState<{ id: string; navn: string }[] | null>(null); const [feil, setFeil] = useState(""); const [laster, setLaster] = useState(false);
  useEffect(() => { api(`/prosjekt-plan/prosjekt/${prosjektId}`).then(j).then((x) => setPlaner((x?.planer ?? []).filter((p: any) => p.id !== planId).map((p: any) => ({ id: p.id, navn: p.navn })))).catch(() => setPlaner([])); }, [prosjektId, planId]);
  const deler = d.aktiviteter.map((a, i) => ({ a, i })).filter((x) => x.a.delprosjekt);
  async function hent(id: string, navn: string, erstatt?: number) {
    setLaster(true); setFeil("");
    try { const r = await api(`/prosjekt-plan/${id}`); const x = await j(r); if (!r.ok || !x?.data) { setFeil(x?.feil || "Fant ikke planen"); return; }
      const kilde = x.data as PlanData; if (kilde.aktiviteter.some((a) => a.delprosjekt?.planId === planId)) { setFeil("Den planen har allerede denne planen som delprosjekt – det ville gått i ring."); return; }
      endre((dd) => settInnDel(dd, kilde, navn, id, erstatt == null ? merket : null, erstatt)); if (erstatt == null) lukk();
    } finally { setLaster(false); }
  }
  return <Modal tittel="🧩 Delprosjekter" lukk={lukk} bredde={560}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Sett inn en annen plan i prosjektet som egen gren under {merket != null ? `«${d.aktiviteter[merket]?.navn}»` : "slutten av planen"}. Koblingene inne i delprosjektet tas med. Med «Oppdater» hentes delprosjektet på nytt.</span>
    {feil && <div style={{ color: "#b91c1c", fontSize: 13 }}>{feil}</div>}
    {!planer ? <span>Laster …</span> : !planer.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Prosjektet har ingen andre planer.</span>
      : <div style={{ display: "grid", gap: 6 }}>{planer.map((p) => <button key={p.id} className="secondary" disabled={laster} style={{ textAlign: "left" }} onClick={() => hent(p.id, p.navn)}>＋ {p.navn}</button>)}</div>}
    {deler.length > 0 && <div style={{ display: "grid", gap: 6 }}><b style={{ fontSize: 13 }}>Satt inn i planen</b>
      {deler.map(({ a, i }) => <div key={a.uid} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}><span style={{ flex: 1 }}>{a.navn} <span style={{ color: "var(--text-muted)" }}>(hentet {dT(a.delprosjekt!.hentet)})</span></span>
        <button className="secondary" disabled={laster} onClick={() => hent(a.delprosjekt!.planId, a.delprosjekt!.navn, i)}>🔄 Oppdater</button></div>)}</div>}
  </Modal>;
}

// ---------- Basisplan 0–10 ----------
type BasisVerdi = Record<string, { s: string; e: string; k?: number; t?: number }>;
export function basisNr(d: PlanData, basis0: BasisVerdi | null, nr: number): BasisVerdi | null { return nr === 0 ? basis0 : d.basiser?.[String(nr)]?.v ?? null; }
export function BasisDialog({ d, ber, basis0, settBasis0, kan, endre, lukk }: { d: PlanData; ber: Beregnet[]; basis0: BasisVerdi | null; settBasis0: () => void; kan: boolean; endre: (f: (d: PlanData) => PlanData) => void; lukk: () => void }) {
  function lagre(nr: number) {
    const gml = d.basiser?.[String(nr)]; if (gml && !confirm(`Erstatte basisplan ${nr} (${gml.navn}, ${dT(gml.dato)})?`)) return;
    const navn = prompt(`Navn på basisplan ${nr}:`, gml?.navn ?? `Basisplan ${nr}`); if (navn === null) return;
    const v: BasisVerdi = {}; d.aktiviteter.forEach((a, i) => { const b = ber[i]; if (b) v[a.uid] = { s: b.start, e: b.slutt, k: Math.round(b.kostnad || 0), t: Math.round((b.timer || 0) * 10) / 10 }; });
    endre((x) => ({ ...x, basiser: { ...(x.basiser ?? {}), [String(nr)]: { navn: navn || `Basisplan ${nr}`, dato: iso(new Date()), v } } }));
  }
  function fjern(nr: number) { if (!confirm(`Fjerne basisplan ${nr}?`)) return; endre((x) => { const b = { ...(x.basiser ?? {}) }; delete b[String(nr)]; return { ...x, basiser: b }; }); }
  return <Modal tittel="📌 Basisplaner" lukk={lukk} bredde={600}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Som i MS Project: basisplan 0 er den vanlige (vises som grå strek i Gantt). Basisplan 1–10 er ekstra øyeblikksbilder med datoer, timer og kostnad – f.eks. før en endringsmelding. Velg dem i 🛤 Sporings-Gantt og i opptjent verdi.</span>
    <table style={{ borderCollapse: "collapse", fontSize: 13 }}><thead><tr><th style={th}>Nr</th><th style={th}>Navn</th><th style={th}>Lagret</th><th style={th}></th></tr></thead><tbody>
      <tr><td style={td}>0</td><td style={td}>Basisplan</td><td style={td}>{basis0 ? "✓" : "–"}</td><td style={td}>{kan && <button className="secondary" style={{ fontSize: 12 }} onClick={settBasis0}>📌 Sett</button>}</td></tr>
      {Array.from({ length: 10 }, (_, k) => k + 1).map((nr) => { const b = d.basiser?.[String(nr)]; return <tr key={nr}><td style={td}>{nr}</td><td style={td}>{b?.navn ?? <span style={{ color: "var(--text-muted)" }}>–</span>}</td><td style={td}>{b ? dT(b.dato) : ""}</td>
        <td style={td}>{kan && <><button className="secondary" style={{ fontSize: 12 }} onClick={() => lagre(nr)}>📌 Lagre nå</button>{b && <button className="secondary" style={{ fontSize: 12, marginLeft: 4 }} onClick={() => fjern(nr)}>✕</button>}</>}</td></tr>; })}
    </tbody></table>
  </Modal>;
}
function BasisVelger({ d, basis0, nr, sett }: { d: PlanData; basis0: BasisVerdi | null; nr: number; sett: (n: number) => void }) {
  const valg = [0, ...Array.from({ length: 10 }, (_, k) => k + 1)].filter((n) => (n === 0 ? !!basis0 : !!d.basiser?.[String(n)]));
  if (!valg.length) return <span style={{ fontSize: 13, color: "#b45309" }}>Ingen basisplan er lagret ennå (Prosjekt → 📌 Basisplaner).</span>;
  return <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>Basisplan<select value={valg.includes(nr) ? nr : valg[0]} onChange={(e) => sett(Number(e.target.value))}>{valg.map((n) => <option key={n} value={n}>{n === 0 ? "0 – Basisplan" : `${n} – ${d.basiser![String(n)].navn}`}</option>)}</select></label>;
}

// ---------- Sporings-Gantt: planlagt (farge) mot valgt basisplan (grå), med avvik ----------
export function SporingGantt({ d, ber, kal, basis0, velg }: { d: PlanData; ber: Beregnet[]; kal: Kal; basis0: BasisVerdi | null; velg: (i: number) => void }) {
  const [nr, setNr] = useState(() => (basis0 ? 0 : Number(Object.keys(d.basiser ?? {})[0] ?? 0)));
  const b = basisNr(d, basis0, nr) ?? basis0 ?? (d.basiser ? Object.values(d.basiser)[0]?.v : null) ?? null;
  const alle = ber.flatMap((x, i) => { const y = b?.[d.aktiviteter[i].uid]; return [x.start, x.slutt, ...(y ? [y.s, y.e] : [])]; }).filter(Boolean).sort();
  if (!alle.length) return <div className="card" style={kort}>Ingen aktiviteter.</div>;
  const t0 = fraIso(alle[0]).getTime() - 3 * DAG; const dager = Math.ceil((fraIso(alle[alle.length - 1]).getTime() - t0) / DAG) + 4; const px = Math.max(2, Math.min(18, Math.floor(900 / dager)));
  const x = (s: string) => Math.round((fraIso(s).getTime() - t0) / DAG) * px;
  const avv = (a: string | undefined, c: string) => (a ? kal.mellom(a, c) - 1 : null);
  return <div className="card" style={kort}>
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><b>🛤 Sporings-Gantt</b><BasisVelger d={d} basis0={basis0} nr={nr} sett={setNr} /><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Øverst: planen nå (rød = kritisk). Under: basisplanen. Avvik i arbeidsdager (+ = senere).</span></div>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr>{["Nr", "Aktivitet", "Start", "Slutt", "Basis start", "Basis slutt", "Avvik start", "Avvik slutt", "%"].map((h) => <th key={h} style={th}>{h}</th>)}<th style={th}></th></tr></thead>
      <tbody>{d.aktiviteter.map((a, i) => { const r = ber[i]; const y = b?.[a.uid]; const as = y ? avv(y.s, r.start) : null, ae = y ? avv(y.e, r.slutt) : null;
        return <tr key={a.uid} onClick={() => velg(i)} style={{ cursor: "pointer", fontWeight: r.sammendrag ? 700 : 400 }}>
          <td style={td}>{r.nr}</td><td style={{ ...td, paddingLeft: 6 + a.niva * 12, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>{a.navn}</td>
          <td style={td}>{dT(r.start)}</td><td style={td}>{dT(r.slutt)}</td><td style={td}>{dT(y?.s)}</td><td style={td}>{dT(y?.e)}</td>
          <td style={{ ...tdH, color: (as ?? 0) > 0 ? "#dc2626" : undefined }}>{as == null ? "" : as > 0 ? `+${as}` : as}</td><td style={{ ...tdH, color: (ae ?? 0) > 0 ? "#dc2626" : undefined }}>{ae == null ? "" : ae > 0 ? `+${ae}` : ae}</td>
          <td style={tdH}>{r.sammendrag ? "" : `${a.ferdig || 0}`}</td>
          <td style={{ ...td, position: "relative", minWidth: dager * px, height: 26, padding: 0 }}>
            {!r.milepael && <div style={{ position: "absolute", left: x(r.start), top: 4, height: 8, width: Math.max(px, x(r.slutt) - x(r.start) + px), background: r.sammendrag ? "#0f172a" : r.kritisk ? "#ef4444" : "#3b82f6", borderRadius: 2 }}><div style={{ width: `${r.sammendrag ? 0 : a.ferdig || 0}%`, height: "100%", background: "rgba(15,23,42,0.45)" }} /></div>}
            {r.milepael && <div style={{ position: "absolute", left: x(r.start) - 5, top: 3, width: 10, height: 10, background: "#0f172a", transform: "rotate(45deg)" }} />}
            {y && <div style={{ position: "absolute", left: x(y.s), top: 15, height: 6, width: Math.max(px, x(y.e) - x(y.s) + px), background: "#94a3b8", borderRadius: 2 }} />}
          </td></tr>; })}</tbody></table></div>
  </div>;
}

// ---------- Teamplanlegger: én rad per person, dra aktiviteter mellom folk ----------
export function Teamplan({ d, ber, kan, endre, velg }: { d: PlanData; ber: Beregnet[]; kan: boolean; endre: (f: (d: PlanData) => PlanData) => void; velg: (i: number) => void }) {
  const folk = (d.ressurser ?? []).filter((r) => r.type === "arbeid");
  const akt = d.aktiviteter.map((a, i) => ({ a, i, b: ber[i] })).filter((x) => !x.b.sammendrag && !x.b.milepael && !x.a.inaktiv);
  const alle = akt.flatMap((x) => [x.b.start, x.b.slutt]).sort(); const [over, setOver] = useState<number | null>(null);
  if (!akt.length) return <div className="card" style={kort}>Ingen aktiviteter å fordele.</div>;
  const t0 = fraIso(alle[0]).getTime() - 2 * DAG; const dager = Math.ceil((fraIso(alle[alle.length - 1]).getTime() - t0) / DAG) + 4; const px = Math.max(3, Math.min(24, Math.floor(1000 / dager)));
  const x = (s: string) => Math.round((fraIso(s).getTime() - t0) / DAG) * px;
  const rader: { uid: number; navn: string; liste: typeof akt }[] = [...folk.map((r) => ({ uid: r.uid, navn: r.navn, liste: akt.filter((y) => (y.a.tildelinger ?? []).some((t) => t.ressurs === r.uid)) })),
    { uid: 0, navn: "Ikke tildelt", liste: akt.filter((y) => !(y.a.tildelinger ?? []).some((t) => folk.some((r) => r.uid === t.ressurs))) }];
  function flytt(uid: number, fra: number, til: number) { if (!kan || fra === til) return; endre((dd) => ({ ...dd, aktiviteter: dd.aktiviteter.map((a) => { if (a.uid !== uid) return a;
    const l = [...(a.tildelinger ?? [])]; const k = l.findIndex((t) => t.ressurs === fra);
    if (til === 0) return { ...a, tildelinger: l.filter((t) => t.ressurs !== fra) };
    if (l.some((t) => t.ressurs === til)) return { ...a, tildelinger: k >= 0 ? l.filter((_, q) => q !== k) : l };
    if (k >= 0) l[k] = { ...l[k], ressurs: til }; else l.push({ ressurs: til, enheter: 100 }); return { ...a, tildelinger: l }; }) })); }
  const ukeLinjer: number[] = []; for (let k = 0; k < dager; k++) if (new Date(t0 + k * DAG).getDay() === 1) ukeLinjer.push(k);
  return <div className="card" style={kort}>
    <div style={{ display: "flex", gap: 10, alignItems: "center" }}><b>👥 Teamplanlegger</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>{kan ? "Dra en aktivitet til en annen person for å flytte oppgaven. Rød kant = personen har flere aktiviteter samtidig." : "Én rad per person. Rød kant = flere aktiviteter samtidig."}</span></div>
    <div style={{ overflowX: "auto" }}><div style={{ minWidth: 200 + dager * px }}>
      {rader.map((r) => { const spor: { s: string; e: string }[][] = []; const plass = r.liste.map((y) => { let k = spor.findIndex((sp) => sp.every((z) => y.b.start > z.e || y.b.slutt < z.s)); if (k < 0) { spor.push([]); k = spor.length - 1; } spor[k].push({ s: y.b.start, e: y.b.slutt }); return k; });
        const h = Math.max(1, spor.length) * 22 + 8;
        return <div key={r.uid} onDragOver={(e) => { if (kan) { e.preventDefault(); setOver(r.uid); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); try { const v = JSON.parse(e.dataTransfer.getData("text/plain")); flytt(v.uid, v.fra, r.uid); } catch { /* */ } }}
          style={{ display: "flex", borderBottom: "1px solid var(--border)", background: over === r.uid ? "rgba(37,99,235,0.08)" : r.uid === 0 ? "rgba(148,163,184,0.08)" : undefined }}>
          <div style={{ width: 200, flex: "0 0 200px", padding: "6px 8px", fontSize: 13, fontWeight: 600, borderRight: "1px solid var(--border)" }}>{r.navn}<div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 400 }}>{r.liste.length} aktiviteter{spor.length > 1 && r.uid !== 0 ? " · ⚠ overlapp" : ""}</div></div>
          <div style={{ position: "relative", height: h, flex: 1 }}>
            {ukeLinjer.map((k) => <div key={k} style={{ position: "absolute", left: k * px, top: 0, bottom: 0, borderLeft: "1px dashed rgba(148,163,184,0.35)" }} />)}
            {r.liste.map((y, q) => { const kol = spor.length > 1 && r.uid !== 0 && r.liste.some((z) => z !== y && z.b.start <= y.b.slutt && z.b.slutt >= y.b.start);
              return <div key={y.a.uid} draggable={kan} onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify({ uid: y.a.uid, fra: r.uid }))} onClick={() => velg(y.i)} title={`${y.a.navn}: ${dT(y.b.start)} – ${dT(y.b.slutt)}`}
                style={{ position: "absolute", left: x(y.b.start), top: 4 + plass[q] * 22, height: 18, width: Math.max(px, x(y.b.slutt) - x(y.b.start) + px), background: firmaFarge(y.a.firma), border: `${kol ? 2 : 1}px solid ${kol ? "#dc2626" : "rgba(15,23,42,0.35)"}`, borderRadius: 4, fontSize: 11, overflow: "hidden", whiteSpace: "nowrap", padding: "1px 4px", boxSizing: "border-box", cursor: kan ? "grab" : "pointer" }}>{y.a.navn}</div>; })}
          </div></div>; })}
    </div></div>
  </div>;
}

// ---------- Oppgavebruk og ressursbruk: timer per dag/uke/måned ----------
export function Bruk({ d, ber, kal, type, kostSynlig }: { d: PlanData; ber: Beregnet[]; kal: Kal; type: "oppgave" | "ressurs"; kostSynlig: boolean }) {
  const [per, setPer] = useState<"dag" | "uke" | "mnd">("uke"); const [vis, setVis] = useState<"timer" | "kost">("timer"); const [lukket, setLukket] = useState<Set<number>>(new Set());
  const tf = useMemo(() => timefordeling(d, ber, kal), [d, ber, kal]);
  const perioder = [...new Set(tf.map((x) => periodeAv(kal.dato(x.dag), per)))].sort();
  const ress = new Map((d.ressurser ?? []).map((r) => [r.uid, r]));
  const verdi = (x: { timer: number; kost: number }) => (vis === "timer" ? x.timer : x.kost);
  const celler = (l: typeof tf) => { const m = new Map<string, number>(); for (const x of l) { const k = periodeAv(kal.dato(x.dag), per); m.set(k, (m.get(k) ?? 0) + verdi(x)); } return m; };
  const vTekst = (n: number) => (!n ? "" : vis === "timer" ? tall(n) : Math.round(n).toLocaleString("nb-NO"));
  const grupper = type === "oppgave"
    ? [...new Set(tf.map((x) => x.i))].sort((a, b) => a - b).map((i) => ({ id: i, navn: `${ber[i].wbs} ${d.aktiviteter[i].navn}`, l: tf.filter((x) => x.i === i), under: [...new Set(tf.filter((x) => x.i === i).map((x) => x.ressurs))].map((r) => ({ navn: ress.get(r)?.navn ?? "?", l: tf.filter((x) => x.i === i && x.ressurs === r) })) }))
    : [...new Set(tf.map((x) => x.ressurs))].map((r) => ({ id: r, navn: ress.get(r)?.navn ?? "?", l: tf.filter((x) => x.ressurs === r), under: [...new Set(tf.filter((x) => x.ressurs === r).map((x) => x.i))].sort((a, b) => a - b).map((i) => ({ navn: d.aktiviteter[i].navn, l: tf.filter((x) => x.ressurs === r && x.i === i) })) }));
  const totalt = celler(tf);
  return <div className="card" style={kort}>
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><b>{type === "oppgave" ? "📋 Oppgavebruk" : "👷 Ressursbruk"}</b>
      <select value={per} onChange={(e) => setPer(e.target.value as typeof per)}><option value="dag">Per dag</option><option value="uke">Per uke</option><option value="mnd">Per måned</option></select>
      {kostSynlig && <select value={vis} onChange={(e) => setVis(e.target.value as typeof vis)}><option value="timer">Timer</option><option value="kost">Kostnad (kr)</option></select>}
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{type === "oppgave" ? "Aktivitetene med ressursene under." : "Ressursene med aktivitetene under."} Arbeidskontur og delte aktiviteter er regnet med. Klikk på en rad for å lukke/åpne.</span></div>
    {!tf.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Ingen arbeid er tildelt ennå (tildel arbeidsressurser på aktivitetene).</span> :
    <div style={{ overflow: "auto", maxHeight: "70vh" }}><table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr><th style={{ ...th, position: "sticky", left: 0, background: "var(--card-bg, #fff)" }}>{type === "oppgave" ? "Aktivitet / ressurs" : "Ressurs / aktivitet"}</th><th style={th}>Sum</th>{perioder.map((p) => <th key={p} style={{ ...th, textAlign: "right" }}>{periodeTekst(p, per)}</th>)}</tr></thead>
      <tbody>{grupper.map((g) => { const c = celler(g.l); const sum = g.l.reduce((s, x) => s + verdi(x), 0); const apen = !lukket.has(g.id); const r0 = type === "ressurs" ? ress.get(g.id) : null;
        return [<tr key={`g${g.id}`} onClick={() => setLukket((s) => { const n = new Set(s); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })} style={{ cursor: "pointer", fontWeight: 700, background: "rgba(148,163,184,0.1)" }}>
          <td style={{ ...td, position: "sticky", left: 0, background: "var(--card-bg, #fff)" }}>{apen ? "▾" : "▸"} {g.navn}</td><td style={tdH}>{vTekst(sum)}</td>
          {perioder.map((p) => { const v = c.get(p) ?? 0; const over = r0 && vis === "timer" && per === "dag" && v > (d.timerPerDag || 8) * (r0.maks || 100) / 100 + 0.01; return <td key={p} style={{ ...tdH, background: over ? "#fecaca" : undefined, color: over ? "#b91c1c" : undefined }}>{vTekst(v)}</td>; })}</tr>,
          ...(apen ? g.under.map((u, k) => { const cu = celler(u.l); return <tr key={`g${g.id}u${k}`}><td style={{ ...td, paddingLeft: 22, position: "sticky", left: 0, background: "var(--card-bg, #fff)" }}>{u.navn}</td><td style={tdH}>{vTekst(u.l.reduce((s, x) => s + verdi(x), 0))}</td>{perioder.map((p) => <td key={p} style={tdH}>{vTekst(cu.get(p) ?? 0)}</td>)}</tr>; }) : [])]; })}
        <tr style={{ fontWeight: 700 }}><td style={{ ...td, position: "sticky", left: 0, background: "var(--card-bg, #fff)" }}>Totalt</td><td style={tdH}>{vTekst(tf.reduce((s, x) => s + verdi(x), 0))}</td>{perioder.map((p) => <td key={p} style={tdH}>{vTekst(totalt.get(p) ?? 0)}</td>)}</tr>
      </tbody></table></div>}
  </div>;
}

// ---------- Gruppering (Grupper etter) ----------
export const GRUPPER: [string, string][] = [["firma", "Fag/firma"], ["ressurs", "Ressurs"], ["kritisk", "Kritisk / ikke kritisk"], ["status", "Status (ikke startet / pågår / ferdig)"], ["fase", "Hovedfase"], ["oppgavetype", "Oppgavetype"]];
export function Gruppert({ d, ber, velg, kostSynlig }: { d: PlanData; ber: Beregnet[]; velg: (i: number) => void; kostSynlig: boolean }) {
  const [etter, setEtter] = useState("firma"); const ress = new Map((d.ressurser ?? []).map((r) => [r.uid, r.navn]));
  const felter = d.felter ?? []; const valg: [string, string][] = [...GRUPPER, ...felter.map((f) => [`felt:${f.key}`, f.navn] as [string, string])];
  const fase = (i: number) => { let k = i; while (k > 0 && d.aktiviteter[k].niva > 0) k--; return d.aktiviteter[k].niva === 0 && k !== i ? d.aktiviteter[k].navn : d.aktiviteter[i].niva === 0 ? "(på øverste nivå)" : "–"; };
  const nokler = (i: number): string[] => { const a = d.aktiviteter[i]; const b = ber[i];
    if (etter === "firma") return [a.firma || "(uten fag/firma)"]; if (etter === "ressurs") { const r = (a.tildelinger ?? []).map((t) => ress.get(t.ressurs) ?? "?"); return r.length ? r : ["(ingen ressurs)"]; }
    if (etter === "kritisk") return [b.kritisk ? "Kritisk" : "Ikke kritisk"]; if (etter === "status") return [(a.ferdig || 0) >= 100 ? "Ferdig" : (a.ferdig || 0) > 0 ? "Pågår" : "Ikke startet"];
    if (etter === "fase") return [fase(i)]; if (etter === "oppgavetype") return [({ enheter: "Fast enheter", varighet: "Fast varighet", arbeid: "Fast arbeid" } as Record<string, string>)[a.oppgavetype ?? ""] ?? "Vanlig"];
    if (etter.startsWith("felt:")) return [a.egne?.[etter.slice(5)] || "(tomt)"]; return ["–"]; };
  const m = new Map<string, number[]>(); d.aktiviteter.forEach((_, i) => { if (ber[i].sammendrag) return; for (const k of nokler(i)) { const l = m.get(k) ?? []; l.push(i); m.set(k, l); } });
  const g = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "nb"));
  return <div className="card" style={kort}>
    <div style={{ display: "flex", gap: 10, alignItems: "center" }}><b>🗂 Gruppert</b><label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>Grupper etter<select value={etter} onChange={(e) => setEtter(e.target.value)}>{valg.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%" }}><thead><tr>{["Nr", "Aktivitet", "Varighet", "Start", "Slutt", "%", "Timer", ...(kostSynlig ? ["Kostnad"] : [])].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
      <tbody>{g.map(([k, l]) => { const fra = l.map((i) => ber[i].start).sort()[0], til = l.map((i) => ber[i].slutt).sort().reverse()[0]; const tm = l.reduce((s, i) => s + ber[i].timer, 0); const ko = l.reduce((s, i) => s + ber[i].kostnad, 0);
        const pr = Math.round(l.reduce((s, i) => s + (d.aktiviteter[i].ferdig || 0) * Math.max(1, d.aktiviteter[i].varighet || 0), 0) / Math.max(1, l.reduce((s, i) => s + Math.max(1, d.aktiviteter[i].varighet || 0), 0)));
        return [<tr key={`h${k}`} style={{ fontWeight: 700, background: "rgba(250,204,21,0.15)" }}><td style={td} colSpan={2}>{k} <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>({l.length})</span></td><td style={td}></td><td style={td}>{dT(fra)}</td><td style={td}>{dT(til)}</td><td style={tdH}>{pr}</td><td style={tdH}>{tall(tm)}</td>{kostSynlig && <td style={tdH}>{kr(ko)}</td>}</tr>,
          ...l.map((i) => { const a = d.aktiviteter[i]; const b = ber[i]; return <tr key={`${k}-${a.uid}`} onClick={() => velg(i)} style={{ cursor: "pointer" }}><td style={td}>{b.nr}</td><td style={td}>{a.navn}</td><td style={tdH}>{b.milepael ? "◆" : `${a.varighet}d`}</td><td style={td}>{dT(b.start)}</td><td style={td}>{dT(b.slutt)}</td><td style={tdH}>{a.ferdig || 0}</td><td style={tdH}>{b.timer ? tall(b.timer) : ""}</td>{kostSynlig && <td style={tdH}>{b.kostnad ? kr(b.kostnad) : ""}</td>}</tr>; })]; })}</tbody></table></div>
  </div>;
}

// ---------- Rapporter ----------
export const MSP_RAPPORTER: [string, string][] = [["opptjent", "📈 Opptjent verdi"], ["budsjett", "💼 Budsjett"], ["burndown", "📉 Burndown"], ["arbeid", "👷 Arbeidsoversikt"], ["kontant", "💵 Kontantstrøm"], ["sammenlign", "🔀 Sammenlign versjoner"]];
export const MSP_KOST = new Set(["opptjent", "budsjett", "kontant"]);
type Rev = { id: string; nr: number; laget: string; kommentar: string | null };
export function MspRapport({ type, d, ber, kal, basis0, revisjoner, kan, endre }: { type: string; d: PlanData; ber: Beregnet[]; kal: Kal; basis0: BasisVerdi | null; revisjoner: Rev[]; kan: boolean; endre: (f: (d: PlanData) => PlanData) => void }) {
  return <div className="card" style={kort}>
    {type === "opptjent" && <OpptjentVerdi d={d} ber={ber} kal={kal} basis0={basis0} />}
    {type === "budsjett" && <BudsjettRapport d={d} ber={ber} kan={kan} endre={endre} />}
    {type === "burndown" && <Burndown d={d} ber={ber} kal={kal} basis0={basis0} />}
    {type === "arbeid" && <Arbeidsoversikt d={d} ber={ber} kal={kal} />}
    {type === "kontant" && <Kontantstrom d={d} ber={ber} kal={kal} />}
    {type === "sammenlign" && <Sammenlign d={d} revisjoner={revisjoner} />}
  </div>;
}
// Andel av basisplanen som skulle vært ferdig på en dato (lineært over arbeidsdagene)
function andelPlan(kal: Kal, s: string, e: string, dato: string) { if (dato < s) return 0; if (dato >= e) return 1; const tot = Math.max(1, kal.mellom(s, e)); return Math.min(1, Math.max(0, kal.mellom(s, dato) / tot)); }
function OpptjentVerdi({ d, ber, kal, basis0 }: { d: PlanData; ber: Beregnet[]; kal: Kal; basis0: BasisVerdi | null }) {
  const [nr, setNr] = useState(() => { const k = Object.keys(d.basiser ?? {}).map(Number).sort((a, b) => a - b); return k.length ? k[0] : 0; });
  const status = d.statusdato || iso(new Date()); const b = basisNr(d, basis0, nr) ?? (d.basiser ? Object.values(d.basiser)[0]?.v : null) ?? basis0;
  if (!b) return <><b>📈 Opptjent verdi</b><span style={{ fontSize: 13 }}>Lagre en basisplan først (Prosjekt → 📌 Basisplaner). Opptjent verdi sammenligner fremdriften mot basisplanen.</span></>;
  const rader = d.aktiviteter.map((a, i) => { const r = ber[i]; if (r.sammendrag || a.inaktiv) return null; const y = b[a.uid]; if (!y) return null;
    const BAC = y.k ?? r.kostnad; const PV = BAC * andelPlan(kal, y.s, y.e, status); const EV = BAC * (a.ferdig || 0) / 100; const AC = r.kostnad * (a.ferdig || 0) / 100; return { a, r, BAC, PV, EV, AC }; }).filter(Boolean) as { a: PlanAkt; r: Beregnet; BAC: number; PV: number; EV: number; AC: number }[];
  const S = rader.reduce((s, x) => ({ BAC: s.BAC + x.BAC, PV: s.PV + x.PV, EV: s.EV + x.EV, AC: s.AC + x.AC }), { BAC: 0, PV: 0, EV: 0, AC: 0 });
  const SPI = S.PV > 0 ? S.EV / S.PV : null, CPI = S.AC > 0 ? S.EV / S.AC : null; const EAC = CPI ? S.BAC / CPI : null;
  const bs = Object.values(b).map((x) => x.s).sort()[0], be = Object.values(b).map((x) => x.e).sort().reverse()[0];
  const prognose = SPI && bs && be ? kal.dato(kal.til(bs) + Math.round(Math.max(1, kal.mellom(bs, be)) / SPI) - 1) : null;
  const ind = (v: number | null) => (v == null ? "–" : <span style={{ color: v >= 1 ? "#16a34a" : v >= 0.9 ? "#b45309" : "#dc2626", fontWeight: 700 }}>{tall(v, 2)}</span>);
  return <>
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><b>📈 Opptjent verdi</b><BasisVelger d={d} basis0={basis0} nr={nr} sett={setNr} /><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Målt på statusdato {dT(status)}. Faktisk kostnad er planlagt kostnad × % fullført (planen fører ikke faktiske timer).</span></div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
      {([["Budsjett ved fullføring (BAC)", kr(S.BAC)], ["Planlagt verdi (PV)", kr(S.PV)], ["Opptjent verdi (EV)", kr(S.EV)], ["Faktisk kostnad (AC)", kr(S.AC)], ["Tidsavvik (SV)", kr(S.EV - S.PV)], ["Kostnadsavvik (CV)", kr(S.EV - S.AC)]] as [string, string][]).map(([n, v]) => <div key={n} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>{n}</div><div style={{ fontWeight: 700 }}>{v}</div></div>)}
      <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Tidsindeks (SPI)</div><div>{ind(SPI)}</div></div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Kostnadsindeks (CPI)</div><div>{ind(CPI)}</div></div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Prognose sluttkostnad (EAC)</div><div style={{ fontWeight: 700 }}>{EAC ? kr(EAC) : "–"}</div></div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Prognose sluttdato</div><div style={{ fontWeight: 700 }}>{prognose ? dT(prognose) : "–"}</div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>basis {dT(be)}</div></div>
    </div>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr>{["Aktivitet", "%", "BAC", "PV", "EV", "AC", "SV", "CV", "SPI", "CPI"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
      <tbody>{rader.map((x) => <tr key={x.a.uid}><td style={td}>{x.r.wbs} {x.a.navn}</td><td style={tdH}>{x.a.ferdig || 0}</td><td style={tdH}>{kr(x.BAC)}</td><td style={tdH}>{kr(x.PV)}</td><td style={tdH}>{kr(x.EV)}</td><td style={tdH}>{kr(x.AC)}</td>
        <td style={{ ...tdH, color: x.EV - x.PV < 0 ? "#dc2626" : undefined }}>{kr(x.EV - x.PV)}</td><td style={{ ...tdH, color: x.EV - x.AC < 0 ? "#dc2626" : undefined }}>{kr(x.EV - x.AC)}</td><td style={tdH}>{x.PV > 0 ? tall(x.EV / x.PV, 2) : "–"}</td><td style={tdH}>{x.AC > 0 ? tall(x.EV / x.AC, 2) : "–"}</td></tr>)}</tbody></table></div>
  </>;
}
function BudsjettRapport({ d, ber, kan, endre }: { d: PlanData; ber: Beregnet[]; kan: boolean; endre: (f: (d: PlanData) => PlanData) => void }) {
  // Budsjett på et sammendrag uten eget budsjett = summen av underaktivitetene
  const bud = d.aktiviteter.map((a, i) => { if (a.budsjett) return a.budsjett; if (!ber[i].sammendrag) return 0; return barnAv(d.aktiviteter, i).filter((k) => !ber[k].sammendrag).reduce((s, k) => s + (d.aktiviteter[k].budsjett || 0), 0); });
  const toppSum = d.aktiviteter.reduce((s, a, i) => s + (a.niva === 0 ? bud[i] : 0), 0); const planlagt = d.aktiviteter.reduce((s, a, i) => s + (a.niva === 0 ? ber[i].kostnad : 0), 0);
  const prosjekt = d.budsjett || toppSum;
  return <>
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><b>💼 Budsjett</b>
      <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>Prosjektets budsjett<input type="number" min={0} disabled={!kan} value={d.budsjett ?? ""} placeholder={toppSum ? String(Math.round(toppSum)) : ""} onChange={(e) => { const v = Number(e.target.value) || null; endre((x) => ({ ...x, budsjett: v })); }} style={{ width: 140 }} />kr</label>
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Budsjett per aktivitet legges inn under ℹ Detaljer. Sammendrag uten eget budsjett summerer underaktivitetene.</span></div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{([["Budsjett", kr(prosjekt)], ["Planlagt kostnad", kr(planlagt)], ["Avvik", kr(prosjekt - planlagt)]] as [string, string][]).map(([n, v], k) => <div key={n} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 8, minWidth: 150 }}><div style={{ fontSize: 11, color: "var(--text-muted)" }}>{n}</div><div style={{ fontWeight: 700, color: k === 2 && prosjekt - planlagt < 0 ? "#dc2626" : undefined }}>{v}</div></div>)}</div>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr>{["Nr", "Aktivitet", "Budsjett", "Planlagt kostnad", "Avvik", "Brukt %"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
      <tbody>{d.aktiviteter.map((a, i) => { const r = ber[i]; if (!bud[i] && !r.kostnad) return null; const av = bud[i] - r.kostnad;
        return <tr key={a.uid} style={{ fontWeight: r.sammendrag ? 700 : 400 }}><td style={td}>{r.nr}</td><td style={{ ...td, paddingLeft: 6 + a.niva * 12 }}>{a.navn}</td><td style={tdH}>{bud[i] ? kr(bud[i]) : ""}</td><td style={tdH}>{r.kostnad ? kr(r.kostnad) : ""}</td>
          <td style={{ ...tdH, color: bud[i] && av < 0 ? "#dc2626" : undefined }}>{bud[i] ? kr(av) : ""}</td><td style={tdH}>{bud[i] ? `${Math.round((r.kostnad / bud[i]) * 100)} %` : ""}</td></tr>; })}</tbody></table></div>
  </>;
}
// Enkel linjegraf / søylegraf i SVG
function Graf({ x, serier, soyler, hoyde = 240, enhet }: { x: string[]; serier: { navn: string; farge: string; v: (number | null)[]; strek?: boolean }[]; soyler?: { navn: string; farge: string; v: number[] }[]; hoyde?: number; enhet: string }) {
  const W = Math.max(600, x.length * 26), H = hoyde, L = 70, B = 40, T = 10;
  const stablet = soyler ? x.map((_, k) => soyler.reduce((s, q) => s + (q.v[k] || 0), 0)) : [];
  const maks = Math.max(1, ...serier.flatMap((s) => s.v.filter((v): v is number => v != null)), ...stablet);
  const sx = (k: number) => L + (k + 0.5) * ((W - L - 10) / Math.max(1, x.length)); const sy = (v: number) => T + (H - T - B) * (1 - v / maks); const bw = Math.max(4, ((W - L - 10) / Math.max(1, x.length)) * 0.7);
  const hver = Math.max(1, Math.ceil(x.length / 20));
  return <div style={{ overflowX: "auto" }}><svg width={W} height={H} style={{ fontSize: 10, fontFamily: "inherit" }}>
    {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={L} x2={W - 10} y1={sy(maks * f)} y2={sy(maks * f)} stroke="rgba(148,163,184,0.35)" /><text x={L - 6} y={sy(maks * f) + 3} textAnchor="end" fill="currentColor">{Math.round(maks * f).toLocaleString("nb-NO")}</text></g>)}
    {soyler && x.map((_, k) => { let y0 = 0; return <g key={k}>{soyler.map((q) => { const v = q.v[k] || 0; const y1 = y0 + v; const el = v > 0 ? <rect key={q.navn} x={sx(k) - bw / 2} y={sy(y1)} width={bw} height={sy(y0) - sy(y1)} fill={q.farge}><title>{`${q.navn}: ${Math.round(v).toLocaleString("nb-NO")} ${enhet}`}</title></rect> : null; y0 = y1; return el; })}</g>; })}
    {serier.map((s) => <polyline key={s.navn} fill="none" stroke={s.farge} strokeWidth={2} strokeDasharray={s.strek ? "5 4" : undefined} points={s.v.map((v, k) => (v == null ? null : `${sx(k)},${sy(v)}`)).filter(Boolean).join(" ")} />)}
    {x.map((t, k) => (k % hver === 0 ? <text key={k} x={sx(k)} y={H - B + 14} textAnchor="middle" fill="currentColor">{t}</text> : null))}
  </svg>
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12 }}>{[...serier.map((s) => ({ navn: s.navn, farge: s.farge })), ...(soyler ?? [])].map((s) => <span key={s.navn} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><span style={{ width: 12, height: 12, background: s.farge, borderRadius: 2 }} />{s.navn}</span>)}</div></div>;
}
function Burndown({ d, ber, kal, basis0 }: { d: PlanData; ber: Beregnet[]; kal: Kal; basis0: BasisVerdi | null }) {
  const tf = useMemo(() => timefordeling(d, ber, kal), [d, ber, kal]); const status = d.statusdato || iso(new Date());
  if (!tf.length) return <><b>📉 Burndown</b><span style={{ fontSize: 13 }}>Ingen arbeid er tildelt ennå.</span></>;
  const totalt = tf.reduce((s, x) => s + x.timer, 0); const uker = [...new Set(tf.map((x) => periodeAv(kal.dato(x.dag), "uke")))].sort();
  const ukeSlutt = (u: string) => { const l = tf.filter((x) => periodeAv(kal.dato(x.dag), "uke") === u).map((x) => kal.dato(x.dag)).sort(); return l[l.length - 1]; };
  const planlagt = uker.map((u) => totalt - tf.filter((x) => periodeAv(kal.dato(x.dag), "uke") <= u).reduce((s, x) => s + x.timer, 0));
  const ferdigTimer = d.aktiviteter.reduce((s, a, i) => s + (ber[i].sammendrag ? 0 : ber[i].timer * (a.ferdig || 0) / 100), 0);
  const faktisk: (number | null)[] = uker.map(() => null); const kStatus = uker.findIndex((u) => periodeAv(status, "uke") === u); if (kStatus >= 0) faktisk[kStatus] = totalt - ferdigTimer;
  const b = basis0 ?? (d.basiser ? Object.values(d.basiser)[0]?.v : null);
  const basis = b ? uker.map((u) => { const e = ukeSlutt(u); return totalt - d.aktiviteter.reduce((s, a, i) => { const y = b[a.uid]; if (!y || ber[i].sammendrag) return s; return s + ber[i].timer * andelPlan(kal, y.s, y.e, e); }, 0); }) : null;
  return <><div style={{ display: "flex", gap: 10, alignItems: "baseline" }}><b>📉 Burndown</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Gjenstående arbeid (timer) per uke. Totalt {tall(totalt, 0)} t, gjenstår nå {tall(totalt - ferdigTimer, 0)} t (statusdato {dT(status)}).</span></div>
    <Graf x={uker.map((u) => `U${Number(u.slice(6))}`)} enhet="t" serier={[{ navn: "Planlagt gjenstående", farge: "#3b82f6", v: planlagt }, ...(basis ? [{ navn: "Basisplan", farge: "#94a3b8", v: basis, strek: true }] : []), ...(kStatus >= 0 ? [{ navn: "Gjenstår nå", farge: "#dc2626", v: faktisk }] : [])]} />
    {kStatus >= 0 && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Rødt punkt: gjenstående arbeid på statusdatoen ut fra % fullført.</span>}</>;
}
function Arbeidsoversikt({ d, ber, kal }: { d: PlanData; ber: Beregnet[]; kal: Kal }) {
  const tf = useMemo(() => timefordeling(d, ber, kal), [d, ber, kal]); const ress = new Map((d.ressurser ?? []).map((r) => [r.uid, r]));
  if (!tf.length) return <><b>👷 Arbeidsoversikt</b><span style={{ fontSize: 13 }}>Ingen arbeid er tildelt ennå.</span></>;
  const uker = [...new Set(tf.map((x) => periodeAv(kal.dato(x.dag), "uke")))].sort(); const per = [...new Set(tf.map((x) => x.ressurs))];
  const sum = new Map(per.map((r) => [r, tf.filter((x) => x.ressurs === r).reduce((s, x) => s + x.timer, 0)])); const topp = [...per].sort((a, b) => sum.get(b)! - sum.get(a)!); const vis = topp.slice(0, 8); const rest = topp.slice(8);
  const farger = ["#3b82f6", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#f97316", "#14b8a6", "#ef4444", "#94a3b8"];
  const soyler = [...vis.map((r, k) => ({ navn: ress.get(r)?.navn ?? "?", farge: farger[k], v: uker.map((u) => tf.filter((x) => x.ressurs === r && periodeAv(kal.dato(x.dag), "uke") === u).reduce((s, x) => s + x.timer, 0)) })),
    ...(rest.length ? [{ navn: `Andre (${rest.length})`, farge: farger[8], v: uker.map((u) => tf.filter((x) => rest.includes(x.ressurs) && periodeAv(kal.dato(x.dag), "uke") === u).reduce((s, x) => s + x.timer, 0)) }] : [])];
  return <><b>👷 Arbeidsoversikt</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Timer per uke per ressurs.</span>
    <Graf x={uker.map((u) => `U${Number(u.slice(6))}`)} enhet="t" serier={[]} soyler={soyler} />
    <table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr><th style={th}>Ressurs</th><th style={th}>Timer</th><th style={th}>Kostnad</th></tr></thead><tbody>{topp.map((r) => <tr key={r}><td style={td}>{ress.get(r)?.navn}</td><td style={tdH}>{tall(sum.get(r)!, 0)}</td><td style={tdH}>{kr(tf.filter((x) => x.ressurs === r).reduce((s, x) => s + x.kost, 0))}</td></tr>)}</tbody></table></>;
}
function Kontantstrom({ d, ber, kal }: { d: PlanData; ber: Beregnet[]; kal: Kal }) {
  const tf = useMemo(() => timefordeling(d, ber, kal), [d, ber, kal]);
  // Kostnaden til hver aktivitet fordeles på dagene etter timene (uten arbeid: jevnt over aktiviteten)
  const per = new Map<string, number>();
  d.aktiviteter.forEach((a, i) => { const r = ber[i]; if (r.sammendrag || a.inaktiv || !r.kostnad) return; const egne = tf.filter((x) => x.i === i); const t = egne.reduce((s, x) => s + x.timer, 0);
    if (t > 0) for (const x of egne) { const k = periodeAv(kal.dato(x.dag), "mnd"); per.set(k, (per.get(k) ?? 0) + r.kostnad * x.timer / t); }
    else { const sl = Math.max(r.es, r.ef); const n = sl - r.es + 1; for (let k = r.es; k <= sl; k++) { const m = periodeAv(kal.dato(k), "mnd"); per.set(m, (per.get(m) ?? 0) + r.kostnad / n); } } });
  const mnd = [...per.keys()].sort(); if (!mnd.length) return <><b>💵 Kontantstrøm</b><span style={{ fontSize: 13 }}>Planen har ingen kostnader ennå.</span></>;
  let akk = 0; const kum = mnd.map((m) => (akk += per.get(m)!));
  return <><b>💵 Kontantstrøm</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Kostnad per måned (søyler) og samlet over tid (linje).</span>
    <Graf x={mnd.map((m) => periodeTekst(m, "mnd"))} enhet="kr" soyler={[{ navn: "Per måned", farge: "#60a5fa", v: mnd.map((m) => per.get(m)!) }]} serier={[{ navn: "Samlet", farge: "#0f172a", v: kum }]} />
    <table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr><th style={th}>Måned</th><th style={th}>Kostnad</th><th style={th}>Samlet</th></tr></thead><tbody>{mnd.map((m, k) => <tr key={m}><td style={td}>{periodeTekst(m, "mnd")}</td><td style={tdH}>{kr(per.get(m)!)}</td><td style={tdH}>{kr(kum[k])}</td></tr>)}</tbody></table></>;
}
// Sammenlign to versjoner: nå mot en revisjon (eller to revisjoner) – lagt til, fjernet og endret
function Sammenlign({ d, revisjoner }: { d: PlanData; revisjoner: Rev[] }) {
  const [a, setA] = useState(revisjoner[0]?.id ?? ""); const [b, setB] = useState("na"); const [data, setData] = useState<Record<string, PlanData>>({ na: d }); const [laster, setLaster] = useState(false);
  useEffect(() => { setData((x) => ({ ...x, na: d })); }, [d]);
  useEffect(() => { for (const id of [a, b]) if (id && id !== "na" && !data[id]) { setLaster(true); api(`/prosjekt-plan/revisjon/${id}`).then(j).then((x) => { if (x?.data) setData((y) => ({ ...y, [id]: { prosjektStart: iso(new Date()), fridager: [], aktiviteter: [], nesteUid: 1, ...x.data } })); }).finally(() => setLaster(false)); } }, [a, b]);
  const navn = (id: string) => (id === "na" ? "Planen nå" : `Rev. ${revisjoner.find((r) => r.id === id)?.nr ?? "?"}`);
  const velger = (v: string, sett: (s: string) => void) => <select value={v} onChange={(e) => sett(e.target.value)}><option value="na">Planen nå</option>{revisjoner.map((r) => <option key={r.id} value={r.id}>Rev. {r.nr} – {dT(r.laget.slice(0, 10))}{r.kommentar ? ` – ${r.kommentar}` : ""}</option>)}</select>;
  const A = data[a], B = data[b];
  const resultat = useMemo(() => { if (!A || !B) return null; const ra = beregn(A).r, rb = beregn(B).r; const ma = new Map(A.aktiviteter.map((x, i) => [x.uid, i])), mb = new Map(B.aktiviteter.map((x, i) => [x.uid, i]));
    const ut: { type: "ny" | "borte" | "endret"; navn: string; endr: string[] }[] = [];
    B.aktiviteter.forEach((x, i) => { const k = ma.get(x.uid); if (k === undefined) { ut.push({ type: "ny", navn: x.navn, endr: [`${dT(rb[i].start)} – ${dT(rb[i].slutt)}`] }); return; }
      const y = A.aktiviteter[k]; const e: string[] = []; if (y.navn !== x.navn) e.push(`navn: «${y.navn}» → «${x.navn}»`); if (ra[k].start !== rb[i].start) e.push(`start ${dT(ra[k].start)} → ${dT(rb[i].start)}`); if (ra[k].slutt !== rb[i].slutt) e.push(`slutt ${dT(ra[k].slutt)} → ${dT(rb[i].slutt)}`);
      if ((y.varighet || 0) !== (x.varighet || 0)) e.push(`varighet ${y.varighet}d → ${x.varighet}d`); if ((y.ferdig || 0) !== (x.ferdig || 0)) e.push(`fremdrift ${y.ferdig || 0} % → ${x.ferdig || 0} %`);
      if (Math.round(ra[k].kostnad) !== Math.round(rb[i].kostnad)) e.push(`kostnad ${kr(ra[k].kostnad)} → ${kr(rb[i].kostnad)}`); if (lenker(y) !== lenker(x)) e.push("forgjengere endret");
      if (e.length) ut.push({ type: "endret", navn: x.navn, endr: e }); });
    A.aktiviteter.forEach((x) => { if (!mb.has(x.uid)) ut.push({ type: "borte", navn: x.navn, endr: [] }); });
    const sa = ra.length ? ra.map((x) => x.slutt).sort().reverse()[0] : null, sb = rb.length ? rb.map((x) => x.slutt).sort().reverse()[0] : null;
    return { ut, sa, sb }; }, [A, B]);
  return <>
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>🔀 Sammenlign versjoner</b>{velger(a, setA)}<span>mot</span>{velger(b, setB)}{laster && <span style={{ fontSize: 12 }}>Laster …</span>}</div>
    {!revisjoner.length && <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Planen har ingen revisjoner ennå. Lagre en revisjon (Fil → Revisjon) for å kunne sammenligne.</span>}
    {resultat && <>
      <span style={{ fontSize: 13 }}>Sluttdato: {navn(a)} {dT(resultat.sa)} → {navn(b)} {dT(resultat.sb)}. {resultat.ut.filter((x) => x.type === "ny").length} nye, {resultat.ut.filter((x) => x.type === "borte").length} fjernet, {resultat.ut.filter((x) => x.type === "endret").length} endret.</span>
      {!resultat.ut.length ? <span style={{ fontSize: 13, color: "#16a34a" }}>✓ Ingen forskjeller.</span> :
      <table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr><th style={th}></th><th style={th}>Aktivitet</th><th style={th}>Endring</th></tr></thead>
        <tbody>{resultat.ut.map((x, k) => <tr key={k}><td style={{ ...td, color: x.type === "ny" ? "#16a34a" : x.type === "borte" ? "#dc2626" : "#b45309", fontWeight: 700 }}>{x.type === "ny" ? "＋ Ny" : x.type === "borte" ? "－ Fjernet" : "± Endret"}</td><td style={td}>{x.navn}</td><td style={{ ...td, whiteSpace: "normal" }}>{x.endr.join(" · ")}</td></tr>)}</tbody></table>}
    </>}
  </>;
}
const lenker = (a: PlanAkt) => (a.forgjengere ?? []).map((f) => `${f.uid}${f.type}${f.lag}`).sort().join(",");

// Pausene i en delt aktivitet som perioder i Gantt (dagnummer fra Gantt-start), så stolpen tegnes med hull
export function pausePerioder(b: Beregnet, startT: Date): { a: number; b: number; navn: string }[] {
  return (b.pauser ?? []).map((p) => ({ a: Math.round((fraIso(p.fra).getTime() - startT.getTime()) / DAG), b: Math.round((fraIso(p.til).getTime() - startT.getTime()) / DAG), navn: "Pause" }));
}
