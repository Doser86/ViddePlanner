// Verktøy til planleggeren som i MS Project: kopier/klipp ut/lim inn aktiviteter, gjentakende aktiviteter, oppdater fremdriften til statusdato,
// fremdriftslinje, sortering og eksport til Excel. Rene funksjoner – planleggeren (ProsjektPlanlegger) står for visning og angre.
import { barnAv, fraIso, iso, type Beregnet, type PlanAkt, type PlanData } from "./planMotor";

// ---------- Utklippstavle ----------
// Kopien tar med underaktivitetene og koblingene mellom aktivitetene som kopieres. Den ligger også i localStorage, så den kan limes inn i en annen plan.
export type Utklipp = { aktiviteter: PlanAkt[]; laget: number };
const UTKLIPP = "mtn_plan_utklipp";
export function kopierBlokker(d: PlanData, valgte: number[]): Utklipp {
  const l = d.aktiviteter; const med = new Set<number>();
  for (const i of [...valgte].sort((a, b) => a - b)) { if (med.has(i)) continue; med.add(i); for (const k of barnAv(l, i)) med.add(k); }
  const rader = [...med].sort((a, b) => a - b).map((k) => l[k]); const uids = new Set(rader.map((a) => a.uid));
  const min = Math.min(...rader.map((a) => a.niva));
  return { aktiviteter: rader.map((a) => ({ ...a, niva: a.niva - min, forgjengere: a.forgjengere.filter((f) => uids.has(f.uid)) })), laget: Date.now() };
}
export function lagreUtklipp(u: Utklipp) { try { localStorage.setItem(UTKLIPP, JSON.stringify(u)); } catch { /* bare i minnet */ } }
export function hentUtklipp(): Utklipp | null { try { const x = JSON.parse(localStorage.getItem(UTKLIPP) || "null"); return x && Array.isArray(x.aktiviteter) && x.aktiviteter.length ? x : null; } catch { return null; } }
// Lim inn etter rad «etter» (med underaktivitetene), på samme nivå. Nye uid-er; fremdrift og faktiske datoer nullstilles, koblingene inne i kopien beholdes.
export function limInn(d: PlanData, u: Utklipp, etter: number | null): { d: PlanData; forste: number; antall: number } {
  const l = [...d.aktiviteter]; const ref = etter != null && etter >= 0 && etter < l.length ? etter : l.length - 1;
  const niva = ref >= 0 ? l[ref].niva : 0; const plass = ref >= 0 ? ref + 1 + barnAv(l, ref).length : 0;
  let neste = d.nesteUid; const ny = new Map<number, number>(); for (const a of u.aktiviteter) ny.set(a.uid, neste++);
  const kopi = u.aktiviteter.map((a) => ({ ...a, uid: ny.get(a.uid)!, niva: a.niva + niva, ferdig: 0, faktiskStart: null, faktiskSlutt: null, faktiskStartTid: null, faktiskSluttTid: null, kalkyle: null,
    forgjengere: a.forgjengere.filter((f) => ny.has(f.uid)).map((f) => ({ ...f, uid: ny.get(f.uid)! })) }));
  l.splice(plass, 0, ...kopi);
  return { d: { ...d, aktiviteter: l, nesteUid: neste }, forste: plass, antall: kopi.length };
}
// Fjerner valgte rader (med underaktiviteter) og koblinger til dem
export function fjernRader(d: PlanData, valgte: number[]): PlanData {
  const borte = new Set<number>(); for (const i of valgte) { borte.add(d.aktiviteter[i].uid); for (const k of barnAv(d.aktiviteter, i)) borte.add(d.aktiviteter[k].uid); }
  return { ...d, aktiviteter: d.aktiviteter.filter((x) => !borte.has(x.uid)).map((x) => ({ ...x, forgjengere: x.forgjengere.filter((f) => !borte.has(f.uid)) })) };
}

// ---------- Gjentakende aktivitet (byggemøte hver uke …) ----------
// Et sammendrag med én aktivitet per gang, hver låst til sin dato med «Start ikke tidligere enn» – som «Gjentakende aktivitet» i MS Project.
export type Gjentak = { navn: string; varighet: number; hver: "dag" | "uke" | "2uker" | "maned"; ukedag: number; fra: string; til: string; antall: number | null };
export function gjentakDatoer(g: Gjentak, erArbeidsdag: (s: string) => boolean, maks = 400): string[] {
  const ut: string[] = []; const start = fraIso(g.fra); const slutt = g.til ? fraIso(g.til) : null; const n = g.antall && g.antall > 0 ? Math.min(maks, g.antall) : maks;
  if (g.hver === "dag") { for (const d = new Date(start); ut.length < n && (!slutt || d <= slutt); d.setDate(d.getDate() + 1)) { const k = iso(d); if (erArbeidsdag(k)) ut.push(k); if (!slutt && !g.antall) break; } return ut; }
  if (g.hver === "maned") { for (let m = 0; ut.length < n && m < 240; m++) { const d = new Date(start.getFullYear(), start.getMonth() + m, Math.min(start.getDate(), 28)); if (slutt && d > slutt) break; if (d < start) continue; let k = iso(d); for (let s = 0; s < 7 && !erArbeidsdag(k); s++) { d.setDate(d.getDate() + 1); k = iso(d); } ut.push(k); } return ut; }
  const steg = g.hver === "2uker" ? 14 : 7; const d = new Date(start); while (d.getDay() !== g.ukedag) d.setDate(d.getDate() + 1);
  for (; ut.length < n && (!slutt || d <= slutt); d.setDate(d.getDate() + steg)) { let k = iso(d); const x = new Date(d); for (let s = 0; s < 7 && !erArbeidsdag(k); s++) { x.setDate(x.getDate() + 1); k = iso(x); } ut.push(k); if (!slutt && !g.antall && ut.length >= 52) break; }
  return ut;
}
export function settInnGjentak(d: PlanData, g: Gjentak, datoer: string[], etter: number | null): { d: PlanData; forste: number } {
  const l = [...d.aktiviteter]; const ref = etter != null && etter >= 0 && etter < l.length ? etter : l.length - 1;
  const niva = ref >= 0 ? l[ref].niva : 0; const plass = ref >= 0 ? ref + 1 + barnAv(l, ref).length : 0; let u = d.nesteUid;
  const sum: PlanAkt = { uid: u++, navn: g.navn, niva, varighet: 0, forgjengere: [], ferdig: 0, notat: `Gjentakende: ${({ dag: "hver arbeidsdag", uke: "hver uke", "2uker": "annenhver uke", maned: "hver måned" } as Record<string, string>)[g.hver]}, ${datoer.length} ganger` };
  const barn: PlanAkt[] = datoer.map((k, n) => ({ uid: u++, navn: `${g.navn} ${n + 1}`, niva: niva + 1, varighet: Math.max(0, g.varighet), forgjengere: [], ferdig: 0, begrensning: "SNET", begrensningDato: k }));
  l.splice(plass, 0, sum, ...barn);
  return { d: { ...d, aktiviteter: l, nesteUid: u }, forste: plass };
}

// ---------- Oppdater prosjekt til statusdato (som «Oppdater prosjekt» i MS Project) ----------
// Aktiviteter som etter planen skulle vært ferdige før statusdatoen, settes til 100 %; de som er i gang, får % etter hvor mye av varigheten som er gått.
// «Bare øke» rører ikke aktiviteter som allerede er lenger kommet enn planen.
export function oppdaterTilStatus(d: PlanData, ber: Beregnet[], status: string, arbeidsdagerMellom: (fra: string, til: string) => number, bareOke = true): { d: PlanData; endret: number } {
  let n = 0;
  const l = d.aktiviteter.map((a, i) => {
    const b = ber[i]; if (!b || b.sammendrag || a.inaktiv) return a;
    let pst: number;
    if (b.slutt < status) pst = 100; else if (b.start > status) pst = 0;
    else { const tot = Math.max(1, b.ef - b.es + 1); const gaatt = Math.max(0, Math.min(tot, arbeidsdagerMellom(b.start, status))); pst = b.milepael ? (b.start <= status ? 100 : 0) : Math.round((gaatt / tot) * 100); }
    if (bareOke && pst <= (a.ferdig || 0)) return a;
    if (pst === (a.ferdig || 0)) return a;
    n++; return { ...a, ferdig: pst, faktiskStart: pst > 0 ? a.faktiskStart ?? b.start : null, faktiskSlutt: pst >= 100 ? a.faktiskSlutt ?? (b.slutt < status ? b.slutt : status) : null };
  });
  return { d: { ...d, aktiviteter: l, statusdato: status }, endret: n };
}
// Fremdriftslinjen: punktet på stolpen der aktiviteten faktisk er (start + % av varigheten). Aktiviteter som ligger etter, trekker linjen til venstre.
export function fremdriftsPunkt(b: Beregnet, ferdig: number, status: string): "status" | number {
  if (b.sammendrag || b.milepael) return "status";
  if (ferdig >= 100 && b.slutt <= status) return "status";
  if (b.start > status && ferdig <= 0) return "status";
  return Math.max(0, Math.min(1, ferdig / 100));
}

// ---------- Sortering (som «Sorter» i MS Project: uten oversikt, bare aktivitetene) ----------
export type SortNokkel = "ingen" | "start" | "slutt" | "varighet" | "navn" | "firma" | "slakk" | "ferdig";
export const SORTERINGER: [SortNokkel, string][] = [["ingen", "Ingen sortering (som planen)"], ["start", "Start"], ["slutt", "Slutt"], ["varighet", "Varighet"], ["navn", "Navn"], ["firma", "Fag/firma"], ["slakk", "Slakk"], ["ferdig", "% fullført"]];
export function sorter(idx: number[], l: PlanAkt[], ber: Beregnet[], k: SortNokkel, synkende: boolean): number[] {
  if (k === "ingen") return idx;
  const v = (i: number): string | number => { const a = l[i], b = ber[i]; switch (k) { case "start": return b.start + (b.startTid ?? ""); case "slutt": return b.slutt + (b.sluttTid ?? ""); case "varighet": return b.ef - b.es; case "navn": return a.navn.toLowerCase(); case "firma": return (a.firma ?? "").toLowerCase(); case "slakk": return b.slakk; case "ferdig": return a.ferdig || 0; } return 0; };
  const ut = idx.filter((i) => !ber[i].sammendrag).sort((x, y) => { const a = v(x), b = v(y); const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "nb", { numeric: true }); return (synkende ? -c : c) || x - y; });
  return ut;
}

// ---------- Eksport til Excel (CSV med semikolon og BOM – åpnes rett i norsk Excel) ----------
export function tilCsv(kolonner: string[], rader: (string | number | null | undefined)[][]): string {
  const c = (v: unknown) => { const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "\uFEFF" + [kolonner, ...rader].map((r) => r.map(c).join(";")).join("\r\n");
}
