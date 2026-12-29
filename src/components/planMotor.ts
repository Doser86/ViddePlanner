// Planleggingsmotor for prosjektplanleggeren (som MS Project): norsk arbeidskalender (helg, helligdager, egne fridager),
// automatisk planlegging fra avhengigheter (FS/SS/FF/SF med forsinkelse), begrensninger og frister, sammendragsaktiviteter,
// kritisk linje og slakk, ressurser med arbeid og kostnad, ressursbruk med overbelastning, og MS Project XML (MSPDI).
// All regning skjer i «arbeidsdag-nummer», så varighet og forsinkelse alltid er arbeidsdager.
import { beregnTid, datoAv, fraTid, tilTid, TidKalender, type KalenderDef, type Intervall } from "./planTid";
export type LenkeType = "FS" | "SS" | "FF" | "SF";
export type Lenke = { uid: number; type: LenkeType; lag: number; lagMin?: number; lagKalender?: boolean }; // lagMin: forsinkelse i arbeidsminutter (importert fra MS Project)
export type Begrensning = "ASAP" | "SNET" | "MSO" | "FNET" | "SNLT" | "FNLT" | "MFO";
// kontur: hvordan arbeidet fordeles over aktiviteten (som «Arbeidskontur» i MS Project). Uten = jevnt (flat).
export type Kontur = "flat" | "bak" | "foran" | "dobbel" | "tidlig" | "sen" | "klokke" | "skilpadde";
export type Tildeling = { ressurs: number; enheter: number; kontur?: Kontur | null };
// Delt aktivitet (som «Del aktivitet» i MS Project): etter «etter» arbeidsdager kommer en pause på «pause» arbeidsdager
export type Del = { etter: number; pause: number };
// Oppgavetype (som MS Project): «enheter» (fast enheter), «varighet» (fast varighet) eller «arbeid» (fast arbeid). Uten = som før (arbeidet følger varigheten)
export type Oppgavetype = "enheter" | "varighet" | "arbeid";
export type PlanAkt = { uid: number; navn: string; niva: number; varighet: number; start?: string | null; begrensning?: Begrensning; begrensningDato?: string | null; frist?: string | null;
  forgjengere: Lenke[]; ferdig: number; faktiskStart?: string | null; faktiskSlutt?: string | null; firma?: string | null; notat?: string | null; tildelinger?: Tildeling[]; fastKostnad?: number | null; inaktiv?: boolean; egne?: Record<string, string>;
  oppgavetype?: Oppgavetype | null; innsats?: boolean; deler?: Del[] | null; budsjett?: number | null; delprosjekt?: { planId: string; navn: string; hentet: string } | null;
  // Planlegging i timer (som MS Project): varighet i arbeidsminutter, klokkeslett, manuelt planlagt, egen kalender og utjevningsforsinkelse
  kalkyle?: { kalkyleId: string; postId: string; timer: number; kostnad: number | null } | null; // fra kalkylen: timene ligger fast – mannskapet følger varigheten
  varighetMin?: number | null; begrensningTid?: string | null; faktiskStartTid?: string | null; faktiskSluttTid?: string | null; manuell?: boolean; manuellStart?: string | null; manuellSlutt?: string | null; kalender?: number | null; utjevning?: number | null };
export type Ressurs = { uid: number; navn: string; type: "arbeid" | "materiale" | "kostnad"; maks: number; sats: number; gruppe?: string | null; kalender?: number | null; satser?: { fra: string; sats: number }[] | null; // satser: ny timesats fra en dato (som kostnadssatser i MS Project)
  kontaktId?: string | null; tilgj?: { stilling: number; turnus: { pa: number; av: number; start: string } | null; fravaer: { fra: string; til: string; type: string }[] } | null }; // kontaktId = ansatt (tilgjengelighet fra Ansatte), ellers egen tilgj
export type PlanData = { prosjektStart: string; fridager: string[]; aktiviteter: PlanAkt[]; nesteUid: number; ressurser?: Ressurs[]; nesteRessurs?: number; timerPerDag?: number; felter?: { key: string; navn: string }[];
  kalenderTid?: KalenderDef | null; kalendere?: KalenderDef[]; dagMin?: number; prosjektStartTid?: string | null;
  kostnader?: "av" | "ledelse" | "alle"; statusdato?: string | null; // statusdato: datoen fremdriften måles mot (fremdriftslinjen i Gantt)
  unntak?: PlanUnntak[]; arbeidsuke?: Record<number, Intervall[]> | null;
  // Basisplan 1–10 (basisplan 0 lagres på planen på serveren) og prosjektets budsjett
  basiser?: Record<string, Basis> | null; budsjett?: number | null };
export type Basis = { navn: string; dato: string; v: Record<string, { s: string; e: string; k?: number; t?: number }> }; // som «Endre arbeidstid» i MS Project: navngitte unntak (fri eller arbeid) og arbeidstid per ukedag (0 = søndag) // hvem som ser kostnadene i planen (standard: prosjektledelsen) // kalenderTid: arbeidstid i timer – da regnes planen i minutter
// Unntak i arbeidskalenderen (fellesferie, romjul, en lørdag med arbeid …). Uten tider = fri, med tider = arbeidsdag(er) med den arbeidstiden
export type PlanUnntak = { navn: string; fra: string; til: string; tider?: Intervall[] | null };
export type Beregnet = { vedDagslutt?: boolean; es: number; ef: number; start: string; slutt: string; sammendrag: boolean; milepael: boolean; slakk: number; kritisk: boolean; nr: number; wbs: string;
  timer: number; kostnad: number; konflikt: string | null; startTid?: string; sluttTid?: string; friSlakk?: number; mannskap?: number; pauser?: { fra: string; til: string }[] };
// Sats for en ressurs på en dato (siste sats med fra-dato på eller før datoen, ellers grunnsatsen)
export function satsPaa(r: Ressurs, dato: string): number { let s = r.sats || 0; let f = ""; for (const x of r.satser ?? []) if (x.fra <= dato && x.fra >= f) { f = x.fra; s = x.sats; } return s; }
// Vekt per arbeidsdag for en arbeidskontur (snittet er 1, så det samlede arbeidet ikke endres). t = 0…1 gjennom aktiviteten.
export const KONTURER: [Kontur, string][] = [["flat", "Jevn"], ["bak", "Mest på slutten"], ["foran", "Mest i starten"], ["dobbel", "To topper"], ["tidlig", "Tidlig topp"], ["sen", "Sen topp"], ["klokke", "Klokke"], ["skilpadde", "Skilpadde"]];
function konturForm(k: Kontur | null | undefined, t: number): number {
  switch (k) { case "bak": return 0.2 + 1.6 * t; case "foran": return 1.8 - 1.6 * t; case "dobbel": return 0.4 + Math.abs(Math.sin(t * Math.PI * 2)) * 1.2; case "tidlig": return t < 0.3 ? 0.5 + t * 5 : 2 - (t - 0.3) * 2.2;
    case "sen": return t > 0.7 ? 0.5 + (1 - t) * 5 : 0.46 + t * 2.2; case "klokke": return 0.15 + Math.sin(t * Math.PI) * 1.4; case "skilpadde": return 0.6 + Math.sin(t * Math.PI) * 0.7; default: return 1; }
}
export function konturVekter(k: Kontur | null | undefined, n: number): number[] {
  if (n <= 0) return []; if (!k || k === "flat") return new Array(n).fill(1);
  const v = Array.from({ length: n }, (_, i) => Math.max(0.05, konturForm(k, (i + 0.5) / n))); const snitt = v.reduce((a, b) => a + b, 0) / n; return v.map((x) => x / snitt);
}
// Pausene i en delt aktivitet som arbeidsdag-nummer (relativt til starten): [fra, til] inklusive. Sum = antall pausedager.
export function pauseDager(a: PlanAkt): { fra: number; til: number }[] {
  const ut: { fra: number; til: number }[] = []; let flytt = 0; const v = Math.max(0, Math.round(a.varighet || 0));
  for (const d of [...(a.deler ?? [])].filter((x) => x && x.pause > 0 && x.etter > 0 && x.etter < v).sort((x, y) => x.etter - y.etter)) { const f = d.etter + flytt; ut.push({ fra: f, til: f + Math.round(d.pause) - 1 }); flytt += Math.round(d.pause); }
  return ut;
}
export const pauseSum = (a: PlanAkt) => pauseDager(a).reduce((s, p) => s + p.til - p.fra + 1, 0);
export const BEGRENSNINGER: [Begrensning, string][] = [["ASAP", "Så snart som mulig"], ["SNET", "Start ikke tidligere enn"], ["MSO", "Må starte på"], ["FNET", "Slutt ikke tidligere enn"], ["SNLT", "Start ikke senere enn"], ["FNLT", "Slutt ikke senere enn"], ["MFO", "Må slutte på"]];

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fraIso = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const leggTil = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function paske(y: number) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451); const mnd = Math.floor((h + l - 7 * m + 114) / 31), dag = ((h + l - 7 * m + 114) % 31) + 1; return new Date(y, mnd - 1, dag); }
export function helligdager(y: number): Map<string, string> {
  const p = paske(y); const m = new Map<string, string>(); const s = (d: Date, n: string) => m.set(iso(d), n);
  s(new Date(y, 0, 1), "Nyttårsdag"); s(leggTil(p, -3), "Skjærtorsdag"); s(leggTil(p, -2), "Langfredag"); s(p, "1. påskedag"); s(leggTil(p, 1), "2. påskedag");
  s(new Date(y, 4, 1), "1. mai"); s(new Date(y, 4, 17), "17. mai"); s(leggTil(p, 39), "Kristi himmelfart"); s(leggTil(p, 49), "1. pinsedag"); s(leggTil(p, 50), "2. pinsedag");
  s(new Date(y, 11, 25), "1. juledag"); s(new Date(y, 11, 26), "2. juledag"); return m;
}
export const datoerI = (fra: string, til: string, maks = 3700): string[] => { const ut: string[] = []; for (let d = fraIso(fra); iso(d) <= (til || fra) && ut.length < maks; d = leggTil(d, 1)) ut.push(iso(d)); return ut; };
// Arbeidstid per ukedag: fra 07:00, med en halv times pause kl. 11:00 når dagen er over 6 timer (7,5 t gir 07:00–15:00, 8 t gir 07:00–15:30)
export function standardUke(timerPerDag = 8): Record<number, Intervall[]> {
  const m = Math.round(Math.max(1, Math.min(16, timerPerDag)) * 60); const dag: Intervall[] = m <= 360 ? [[420, 420 + m]] : [[420, 660], [690, 690 + m - 240]];
  const u: Record<number, Intervall[]> = { 0: [], 6: [] }; for (let d = 1; d <= 5; d++) u[d] = dag; return u;
}
export const arbeidsukeAv = (d: PlanData): Record<number, Intervall[]> => d.arbeidsuke ?? d.kalenderTid?.uker ?? standardUke(d.timerPerDag || 8);
// Planens egne unntak. Eldre planer har bare «fridager» (og importerte planer arbeidsdager i timekalenderen) – de gjøres om til navngitte rader; norske helligdager er alltid med av seg selv
export function unntakAv(d: PlanData): PlanUnntak[] {
  if (d.unntak) return d.unntak;
  const hd = new Set<string>(); const aar = new Set((d.fridager ?? []).map((f) => Number(f.slice(0, 4)))); for (const y of aar) for (const k of helligdager(y).keys()) hd.add(k);
  const ut: PlanUnntak[] = []; const l = [...new Set(d.fridager ?? [])].filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f) && !hd.has(f)).sort();
  for (const f of l) { const s2 = ut[ut.length - 1]; if (s2 && iso(leggTil(fraIso(s2.til), 1)) === f) s2.til = f; else ut.push({ navn: "Fridag", fra: f, til: f }); }
  for (const u of d.kalenderTid?.unntak ?? []) if (u.tider.length) ut.push({ navn: "Arbeidsdag", fra: u.fra, til: u.til, tider: u.tider });
  return ut.sort((a, b) => a.fra.localeCompare(b.fra));
}
// Unntakene til timekalenderen: egne rader først (de vinner), så norske helligdager i årene planen dekker
export function tidUnntak(d: PlanData, fraAar: number, tilAar: number): KalenderDef["unntak"] {
  const egne = unntakAv(d); const arbeid = new Set(egne.filter((u) => u.tider?.length).flatMap((u) => datoerI(u.fra, u.til)));
  const ut: KalenderDef["unntak"] = egne.map((u) => ({ fra: u.fra, til: u.til || u.fra, tider: u.tider?.length ? u.tider : [], navn: u.navn }));
  for (let y = fraAar; y <= tilAar; y++) for (const [k, v] of helligdager(y)) if (!arbeid.has(k)) ut.push({ fra: k, til: k, tider: [], navn: v });
  return ut;
}
const hdCache = new Map<number, Map<string, string>>();
export const helligdagNavn = (k: string) => { const y = Number(k.slice(0, 4)); let m = hdCache.get(y); if (!m) hdCache.set(y, (m = helligdager(y))); return m.get(k) ?? null; };
export const kalenderAv = (d: PlanData) => new Kalender(d.prosjektStart, d.fridager ?? [], { uke: arbeidsukeAv(d), unntak: unntakAv(d) });
export class Kalender {
  dager: string[] = []; nr = new Map<string, number>(); fri = new Map<string, string>(); arbeid = new Map<string, string>(); base: Date;
  constructor(start: string, fridager: string[], o?: { uke?: Record<number, Intervall[]> | null; unntak?: PlanUnntak[] | null }) {
    this.base = leggTil(fraIso(start), -800); const slutt = leggTil(fraIso(start), 365 * 12);
    for (let y = this.base.getFullYear(); y <= slutt.getFullYear(); y++) for (const [k, v] of helligdager(y)) this.fri.set(k, v);
    for (const f of fridager) if (/^\d{4}-\d{2}-\d{2}$/.test(f)) this.fri.set(f, this.fri.get(f) ?? "Fridag");
    for (const u of o?.unntak ?? []) { if (!/^\d{4}-\d{2}-\d{2}$/.test(u.fra)) continue; for (const k of datoerI(u.fra, u.til || u.fra)) { if (u.tider?.length) this.arbeid.set(k, u.navn || "Arbeidsdag"); else this.fri.set(k, this.fri.get(k) && helligdagNavn(k) ? this.fri.get(k)! : u.navn || "Fridag"); } }
    for (const k of this.arbeid.keys()) this.fri.delete(k);
    const uke = o?.uke; const ukeArb = (u: number) => (uke && [0, 1, 2, 3, 4, 5, 6].some((x) => (uke[x] ?? []).length) ? (uke[u] ?? []).length > 0 : u !== 0 && u !== 6);
    for (let d = new Date(this.base); d <= slutt; d = leggTil(d, 1)) { const k = iso(d); if (this.arbeid.has(k) || (ukeArb(d.getDay()) && !this.fri.has(k))) { this.nr.set(k, this.dager.length); this.dager.push(k); } }
  }
  erArbeidsdag(s: string) { return this.nr.has(s); }
  til(s: string): number { let d = fraIso(s); for (let i = 0; i < 60; i++) { const n = this.nr.get(iso(d)); if (n !== undefined) return n; d = leggTil(d, 1); } return 0; }
  tilBakover(s: string): number { let d = fraIso(s); for (let i = 0; i < 60; i++) { const n = this.nr.get(iso(d)); if (n !== undefined) return n; d = leggTil(d, -1); } return 0; }
  dato(n: number): string { return this.dager[Math.max(0, Math.min(this.dager.length - 1, n))]; }
  mellom(a: string, b: string): number { return this.til(b) - this.til(a) + (this.erArbeidsdag(b) ? 1 : 0); }
}
export function barnAv(l: PlanAkt[], i: number): number[] { const ut: number[] = []; for (let j = i + 1; j < l.length && l[j].niva > l[i].niva; j++) ut.push(j); return ut; }
export function erSammendrag(l: PlanAkt[], i: number) { return i + 1 < l.length && l[i + 1].niva > l[i].niva; }
export function begrensningAv(a: PlanAkt): { type: Begrensning; dato: string | null } {
  if (a.begrensning && a.begrensning !== "ASAP") return { type: a.begrensning, dato: a.begrensningDato ?? a.start ?? null };
  return a.start ? { type: "SNET", dato: a.start } : { type: "ASAP", dato: null };
}

// Aktiviteter fra kalkylen: timer og kostnad fra kalkylen, og mannskapet som trengs = timer ÷ (arbeidstimer i varigheten); sammendrag summerer
function medKalkyle(l: PlanAkt[], r: Beregnet[], timerIVarighet: (i: number) => number): Beregnet[] {
  if (!l.some((a) => a.kalkyle)) return r;
  const ut = r.map((x, i) => { const k = l[i].kalkyle; if (!k || x.sammendrag || l[i].inaktiv) return x; const t = timerIVarighet(i);
    return { ...x, timer: k.timer, kostnad: k.kostnad ?? x.kostnad, mannskap: t > 0 ? Math.round((k.timer / t) * 10) / 10 : undefined }; });
  for (let i = l.length - 1; i >= 0; i--) if (ut[i].sammendrag) { let tm = 0, ko = 0; for (let j = i + 1; j < l.length && l[j].niva > l[i].niva; j++) if (!ut[j].sammendrag && !l[j].inaktiv) { tm += ut[j].timer; ko += ut[j].kostnad; } ut[i] = { ...ut[i], timer: tm, kostnad: ko }; }
  return ut;
}
export function beregn(d: PlanData): { r: Beregnet[]; kal: Kalender; feil: string | null; sluttNr: number } {
  const kal = kalenderAv(d); const l = d.aktiviteter; const n = l.length; const tpd = d.timerPerDag || 8;
  const pos = new Map(l.map((a, i) => [a.uid, i])); const sum = l.map((_, i) => erSammendrag(l, i));
  const forfedre: number[][] = l.map(() => []); { const st: number[] = []; for (let i = 0; i < n; i++) { while (st.length && l[st[st.length - 1]].niva >= l[i].niva) st.pop(); forfedre[i] = [...st]; st.push(i); } }
  const p0 = kal.til(d.prosjektStart);
  const arb = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : Math.max(0, Math.round(a.varighet || 0)))); // arbeidsdager i aktiviteten
  const dur = l.map((a, i) => (arb[i] > 0 ? arb[i] + pauseSum(a) : arb[i])); // tidsrommet den bruker (med pausene i en delt aktivitet)
  const ES = new Array(n).fill(p0), EF = new Array(n).fill(p0);
  const lenkeKrav = (i: number): number => { let k = -1e9; const di = Math.max(dur[i], 1);
    for (const f of l[i].forgjengere ?? []) { const j = pos.get(f.uid); if (j === undefined || j === i || l[j].inaktiv) continue; const lag = Math.round(f.lag || 0);
      if (f.type === "SS") k = Math.max(k, ES[j] + lag); else if (f.type === "FF") k = Math.max(k, EF[j] + lag - (dur[i] === 0 ? 0 : di) + 1); else if (f.type === "SF") k = Math.max(k, ES[j] + lag - di + 1); else k = Math.max(k, EF[j] + 1 + lag); }
    return k; };
  const egetKrav = (i: number): number => { const b = begrensningAv(l[i]); const di = Math.max(dur[i], 1); let k = lenkeKrav(i);
    if (b.dato && (b.type === "SNET" || b.type === "MSO")) k = Math.max(k, kal.til(b.dato));
    if (b.dato && (b.type === "FNET" || b.type === "MFO")) k = Math.max(k, kal.tilBakover(b.dato) - di + 1);
    return k; };
  let stabil = false;
  for (let runde = 0; runde < 300 && !stabil; runde++) {
    stabil = true;
    for (let i = 0; i < n; i++) {
      if (sum[i]) continue; const a = l[i]; const b = begrensningAv(a);
      let es = Math.max(p0, egetKrav(i), ...forfedre[i].map(egetKrav));
      if (b.dato && b.type === "MSO") es = kal.til(b.dato); if (b.dato && b.type === "MFO") es = kal.tilBakover(b.dato) - Math.max(dur[i], 1) + 1;
      if (a.manuell && (a.manuellStart || a.start)) es = kal.til(String(a.manuellStart || a.start).slice(0, 10)); // manuelt planlagt: starten står fast
      if (a.faktiskStart) es = kal.til(a.faktiskStart);
      let ef = dur[i] === 0 ? es - 1 : es + dur[i] - 1; if (a.manuell && a.manuellSlutt && !a.faktiskSlutt) ef = Math.max(es, kal.tilBakover(String(a.manuellSlutt).slice(0, 10))); if (a.faktiskSlutt) ef = Math.max(es - (dur[i] === 0 ? 1 : 0), kal.tilBakover(a.faktiskSlutt));
      if (es !== ES[i] || ef !== EF[i]) { ES[i] = es; EF[i] = ef; stabil = false; }
    }
    for (let i = n - 1; i >= 0; i--) if (sum[i]) { const b = barnAv(l, i).filter((j) => !l[j].inaktiv); if (!b.length) continue; const es = Math.min(...b.map((j) => ES[j])), ef = Math.max(...b.map((j) => EF[j])); if (es !== ES[i] || ef !== EF[i]) { ES[i] = es; EF[i] = ef; stabil = false; } }
  }
  const feil = stabil ? null : "Planen har en sirkulær avhengighet (en aktivitet venter på seg selv). Sjekk forgjengerne.";
  // Milepæl rett etter en avslutning (AS/FS eller AA/FF) ligger ved slutten av forgjengerens siste dag, som i MS Project – ikke ved starten av neste arbeidsdag
  const vedSlutt = l.map((a, i) => { if (sum[i] || dur[i] !== 0 || a.inaktiv || a.faktiskStart || a.manuell || ES[i] - 1 < p0) return false; const bg = begrensningAv(a); if (bg.dato && (bg.type === "MSO" || bg.type === "MFO")) return false;
    return (a.forgjengere ?? []).some((f) => { const j = pos.get(f.uid); if (j === undefined || j === i || l[j].inaktiv || f.type === "SS" || f.type === "SF") return false; return EF[j] + 1 + Math.round(f.lag || 0) === ES[i]; }); });
  const aktive = l.map((a, i) => !sum[i] && !a.inaktiv);
  const slutt = n ? Math.max(p0, ...EF.filter((_, i) => aktive[i])) : p0;
  const LF = new Array(n).fill(slutt); const LSav = () => LF.map((x, i) => x - Math.max(dur[i], 0) + 1);
  for (let r = 0; r < 300; r++) {
    let endret = false; const ls = LSav();
    for (let i = n - 1; i >= 0; i--) if (sum[i]) { const b = barnAv(l, i); if (b.length) { ls[i] = Math.min(...b.map((j) => ls[j])); LF[i] = Math.max(...b.map((j) => LF[j])); } }
    for (let s = 0; s < n; s++) { if (l[s].inaktiv) continue; for (const f of l[s].forgjengere ?? []) {
      const p = pos.get(f.uid); if (p === undefined || p === s || l[p].inaktiv) continue; const lag = Math.round(f.lag || 0); const dp = Math.max(dur[p], 1);
      const grense = f.type === "SS" ? ls[s] - lag + dp - 1 : f.type === "FF" ? LF[s] - lag : f.type === "SF" ? LF[s] - lag + dp - 1 : ls[s] - 1 - lag;
      const mal = sum[p] ? barnAv(l, p).filter((j) => aktive[j] && EF[j] === EF[p]) : [p];
      for (const j of mal) if (grense < LF[j]) { LF[j] = grense; endret = true; } } }
    if (!endret) break;
  }
  const ls = LSav();
  // WBS-kode (1, 1.1, 1.2 …)
  const wbs: string[] = []; { const teller: number[] = []; for (let i = 0; i < n; i++) { const nv = l[i].niva; teller.length = nv + 1; teller[nv] = (teller[nv] ?? 0) + 1; for (let k = 0; k < nv; k++) teller[k] = teller[k] ?? 1; wbs.push(teller.slice(0, nv + 1).join(".")); } }
  // Ressurser: timer og kostnad
  const ress = new Map((d.ressurser ?? []).map((r) => [r.uid, r]));
  const timer = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : (a.tildelinger ?? []).reduce((t, x) => { const r = ress.get(x.ressurs); return r && r.type === "arbeid" ? t + arb[i] * tpd * (x.enheter || 0) / 100 : t; }, 0)));
  // Kostnad per arbeidsdag: arbeidskonturen fordeler timene, og satsen som gjelder den dagen brukes (satser fra en dato)
  const kostArbeid = (i: number, x: Tildeling, r: Ressurs) => { const dg = arbeidsdagerI(l[i], ES[i], arb[i]); if (!r.satser?.length && (!x.kontur || x.kontur === "flat")) return arb[i] * tpd * (x.enheter || 0) / 100 * (r.sats || 0);
    const v = konturVekter(x.kontur, dg.length); return dg.reduce((t, k, q) => t + tpd * (x.enheter || 0) / 100 * v[q] * satsPaa(r, kal.dato(k)), 0); };
  const kost = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : (a.fastKostnad || 0) + (a.tildelinger ?? []).reduce((t, x) => { const r = ress.get(x.ressurs); if (!r) return t; return r.type === "arbeid" ? t + kostArbeid(i, x, r) : t + (x.enheter || 0) * satsPaa(r, kal.dato(ES[i])); }, 0)));
  const r: Beregnet[] = l.map((a, i) => {
    const mil = !sum[i] && dur[i] === 0; const b = sum[i] ? barnAv(l, i).filter((j) => aktive[j]) : [];
    const slakk = sum[i] ? (b.length ? Math.min(...b.map((j) => ls[j] - ES[j])) : 9999) : ls[i] - ES[i];
    const md = mil && vedSlutt[i] ? ES[i] - 1 : ES[i]; const st = kal.dato(md), sl = kal.dato(mil ? md : EF[i]);
    const bg = begrensningAv(a); let konflikt: string | null = null;
    if (!sum[i] && bg.dato) { if (bg.type === "SNLT" && st > bg.dato) konflikt = "Starter senere enn begrensningen"; if (bg.type === "FNLT" && sl > bg.dato) konflikt = "Slutter senere enn begrensningen"; if (bg.type === "MSO" && lenkeKrav(i) > ES[i]) konflikt = "Avhengighetene vil ha en senere start enn «Må starte på»"; if (bg.type === "MFO" && EF[i] < lenkeKrav(i) + Math.max(dur[i], 1) - 1) konflikt = "Avhengighetene vil ha en senere slutt enn «Må slutte på»"; }
    if (a.frist && sl > a.frist) konflikt = konflikt ?? "Slutter etter fristen";
    const pz = !sum[i] && !mil ? pauseDager(a).map((p) => ({ fra: kal.dato(ES[i] + p.fra), til: kal.dato(ES[i] + p.til) })) : [];
    return { vedDagslutt: mil && vedSlutt[i], es: md, ef: mil ? md : EF[i], start: st, slutt: sl, sammendrag: sum[i], milepael: mil, slakk, kritisk: aktive[i] && slakk <= 0, nr: i + 1, wbs: wbs[i],
      timer: sum[i] ? b.reduce((t, j) => t + timer[j], 0) : timer[i], kostnad: sum[i] ? b.reduce((t, j) => t + kost[j], 0) : kost[i], konflikt, ...(pz.length ? { pauser: pz } : {}) };
  });
  // Planer med arbeidskalender i timer (importert fra MS Project): datoer, klokkeslett, slakk og kritisk linje regnes i minutter langs kalenderen
  if (d.kalenderTid) {
    const dm = d.dagMin || tpd * 60; const ps = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : pauseSum(a)));
    // Delt aktivitet: pausene regnes med i tidsrommet (ikke i arbeidet)
    const lt = ps.some((x) => x > 0) ? l.map((a, i) => (ps[i] ? { ...a, varighet: (a.varighet || 0) + ps[i], varighetMin: a.varighetMin != null ? a.varighetMin + ps[i] * dm : null } : a)) : l;
    const t = beregnTid({ prosjektStart: d.prosjektStart, prosjektStartTid: d.prosjektStartTid, dagMin: dm, kalender: d.kalenderTid, kalendere: d.kalendere, ressurser: d.ressurser, aktiviteter: lt as any });
    const arbMin = (i: number) => Math.max(0, t.r[i].varighetMin - ps[i] * dm);
    const tm = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : (a.tildelinger ?? []).reduce((s2, x) => { const q = ress.get(x.ressurs); return q && q.type === "arbeid" ? s2 + (arbMin(i) / 60) * (x.enheter || 0) / 100 : s2; }, 0)));
    const ko = l.map((a, i) => (sum[i] || a.inaktiv ? 0 : (a.fastKostnad || 0) + (a.tildelinger ?? []).reduce((s2, x) => { const q = ress.get(x.ressurs); if (!q) return s2; const sd = datoAv(t.r[i].start); return q.type === "arbeid" ? s2 + (arbMin(i) / 60) * (x.enheter || 0) / 100 * satsPaa(q, sd) : s2 + (x.enheter || 0) * satsPaa(q, sd); }, 0)));
    const r2 = r.map((x, i) => { const y = t.r[i]; const st = datoAv(y.start), sl = datoAv(y.slutt); const b = x.sammendrag ? barnAv(l, i).filter((j) => aktive[j]) : [];
      const pz = ps[i] && !x.sammendrag ? pauseDager(l[i]).map((p) => ({ fra: kal.dato(kal.til(st) + p.fra), til: kal.dato(kal.til(st) + p.til) })) : undefined;
      return { ...x, pauser: pz, vedDagslutt: false, start: st, slutt: sl, es: kal.til(st), ef: y.milepael ? kal.til(st) : kal.tilBakover(sl), slakk: Math.round((y.slakkMin / dm) * 10) / 10, friSlakk: Math.round((y.friSlakkMin / dm) * 10) / 10, kritisk: y.kritisk,
        startTid: fraTid(y.start), sluttTid: fraTid(y.slutt), timer: x.sammendrag ? b.reduce((s2, j) => s2 + tm[j], 0) : tm[i], kostnad: x.sammendrag ? b.reduce((s2, j) => s2 + ko[j], 0) : ko[i] }; });
    return { r: medKalkyle(l, r2, (i) => arbMin(i) / 60), kal, feil: t.feil ?? feil, sluttNr: kal.tilBakover(datoAv(t.slutt)) };
  }
  return { r: medKalkyle(l, r, (i) => (r[i].milepael ? 0 : (r[i].ef - r[i].es + 1) * tpd)), kal, feil, sluttNr: slutt };
}

// Ressursbruk per arbeidsdag: belastning i % per ressurs, overbelastet når den passerer maks
export function ressursbruk(d: PlanData, r: Beregnet[]): Map<number, Map<number, number>> {
  const ut = new Map<number, Map<number, number>>();
  d.aktiviteter.forEach((a, i) => { if (r[i].sammendrag || r[i].milepael || a.inaktiv) return; for (const t of a.tildelinger ?? []) { let m = ut.get(t.ressurs); if (!m) ut.set(t.ressurs, (m = new Map()));
    const enh = a.kalkyle && r[i].mannskap != null && (a.tildelinger ?? []).length === 1 ? Math.round(r[i].mannskap! * 100) : t.enheter || 0;
    const dg = arbeidsdagerI(a, r[i].es, Math.max(0, Math.round(a.varighet || 0)), r[i].ef); const v = konturVekter(t.kontur, dg.length);
    dg.forEach((k, q) => m!.set(k, (m!.get(k) ?? 0) + enh * v[q])); } });
  return ut;
}
// Arbeidsdagene i en aktivitet (dagnummer), uten pausene i en delt aktivitet. maks: siste dag (fra beregningen) når den er kjent.
export function arbeidsdagerI(a: PlanAkt, es: number, arbDager: number, maks?: number): number[] {
  const p = pauseDager(a); const ut: number[] = []; const slutt = maks ?? es + arbDager + pauseSum(a) - 1;
  for (let k = es; k <= slutt; k++) { const rel = k - es; if (p.some((x) => rel >= x.fra && rel <= x.til)) continue; ut.push(k); }
  return ut;
}
// Timer per arbeidsdag per aktivitet og ressurs (til Oppgavebruk, Ressursbruk, Teamplanlegger og rapportene)
export function timefordeling(d: PlanData, r: Beregnet[], kal?: { dato: (n: number) => string }): { i: number; ressurs: number; dag: number; timer: number; kost: number }[] {
  const tpd = d.timerPerDag || 8; const ress = new Map((d.ressurser ?? []).map((x) => [x.uid, x])); const ut: { i: number; ressurs: number; dag: number; timer: number; kost: number }[] = [];
  d.aktiviteter.forEach((a, i) => { const b = r[i]; if (!b || b.sammendrag || b.milepael || a.inaktiv) return;
    const dg = arbeidsdagerI(a, b.es, Math.max(0, Math.round(a.varighet || 0)), b.ef); if (!dg.length) return;
    const totT = b.timer; const sumEnh = (a.tildelinger ?? []).reduce((s, t) => { const q = ress.get(t.ressurs); return q?.type === "arbeid" ? s + (t.enheter || 0) : s; }, 0);
    for (const t of a.tildelinger ?? []) { const q = ress.get(t.ressurs); if (!q || q.type !== "arbeid") continue; const v = konturVekter(t.kontur, dg.length);
      const timerTot = sumEnh > 0 && totT > 0 ? totT * (t.enheter || 0) / sumEnh : dg.length * tpd * (t.enheter || 0) / 100;
      dg.forEach((k, n) => { const tm = (timerTot / dg.length) * v[n]; ut.push({ i, ressurs: t.ressurs, dag: k, timer: tm, kost: tm * satsPaa(q, kal ? kal.dato(k) : b.start) }); }); }
  });
  return ut;
}

// Forgjengere som i MS Project (norsk og engelsk): radnummer, type og forsinkelse med enhet.
//  Typer: AS/FS (slutt–start, standard), SS (start–start), AA/FF (slutt–slutt), SA/SF (start–slutt).
//  Forsinkelse: +5, +5d (dager), +3t/+3h (timer), +30min, +2u/+2w (uker), +1mnd/+1mo (måneder), +7ed (kalenderdager), +50% (av forgjengerens varighet). Negativ = overlapp.
//  Både «25SS+5d» (som MS Project) og «SS25+5d» godtas; vises alltid som MS Project på norsk: 25SS+5d, 7AA-1d, 3AS+4t.
const TYPE: Record<string, LenkeType> = { FS: "FS", AS: "FS", SS: "SS", FF: "FF", AA: "FF", SF: "SF", SA: "SF" };
const VIS: Record<LenkeType, string> = { FS: "AS", SS: "SS", FF: "AA", SF: "SA" };
export function lenkerTekst(a: PlanAkt, nrAv: Map<number, number>) {
  return (a.forgjengere ?? []).map((f) => { const nr = nrAv.get(f.uid); if (!nr) return null;
    const pm = (v: number) => (v > 0 ? `+${String(v).replace(".", ",")}` : String(v).replace(".", ","));
    const lag = f.lagMin ? (f.lagMin % 60 === 0 ? `${pm(f.lagMin / 60)}t` : `${pm(f.lagMin)}min`) : f.lag ? (f.lagKalender ? `${pm(Math.round((f.lag * 7) / 5))}ed` : `${pm(f.lag)}d`) : "";
    return `${nr}${f.type !== "FS" || lag ? VIS[f.type] : ""}${lag}`; }).filter(Boolean).join(", ");
}
export function tolkLenker(t: string, uidAv: Map<number, number>, egen: number, varAv?: Map<number, number>, timerPerDag = 8): Lenke[] | string {
  const ut: Lenke[] = [];
  for (const del of t.split(/[,;]/).map((x) => x.trim().toUpperCase().replace(/\s+/g, "")).filter(Boolean)) {
    const m = /^(?:(FS|AS|SS|FF|AA|SF|SA))?(\d+)(FS|AS|SS|FF|AA|SF|SA)?(?:([+-])(\d+(?:[.,]\d+)?)(%|[A-ZÆØÅ]+)?)?$/.exec(del);
    if (!m) return `Forstår ikke «${del}». Skriv som i MS Project: 3, 5SS+2d, 7AA-1d, 8SA, 4AS+3t eller 6AS+50%`;
    const uid = uidAv.get(Number(m[2])); if (!uid) return `Det finnes ingen rad ${m[2]}`; if (uid === egen) return "En aktivitet kan ikke vente på seg selv";
    const type = TYPE[m[3] ?? m[1] ?? "FS"] ?? "FS"; const fortegn = m[4] === "-" ? -1 : 1; const n = m[5] ? Number(m[5].replace(",", ".")) : 0; const enhet = m[6] ?? "D";
    let lag = 0; let lagMin: number | undefined; let lagKalender: boolean | undefined; const tpd = timerPerDag > 0 ? timerPerDag : 8;
    if (!m[5]) lag = 0;
    else if (enhet === "%") lag = Math.round(((varAv?.get(uid) ?? 0) * n) / 100);
    else if (["D", "DAG", "DAGER", "DAY", "DAYS", "DG"].includes(enhet)) lag = n;
    else if (["T", "TIME", "TIMER", "H", "HR", "HRS", "HOUR", "HOURS"].includes(enhet)) { lagMin = Math.round(n * 60); lag = n / tpd; }
    else if (["MIN", "M", "MINUTT", "MINUTTER", "MINS", "MINUTE", "MINUTES"].includes(enhet)) { lagMin = Math.round(n); lag = n / 60 / tpd; }
    else if (["U", "UKE", "UKER", "W", "WK", "WKS", "WEEK", "WEEKS"].includes(enhet)) lag = n * 5;
    else if (["MND", "MO", "MON", "MÅNED", "MÅNEDER", "MONTH", "MONTHS"].includes(enhet)) lag = n * 20;
    else if (["ED", "EDAG", "EDAGER", "EDAY", "EDAYS"].includes(enhet)) { lag = n * 5 / 7; lagKalender = true; }
    else if (["EU", "EW", "EUKE", "EWK"].includes(enhet)) lag = n * 5;
    else return `Ukjent enhet «${m[6]}» i «${del}». Bruk d, t, min, u, mnd, ed eller %`;
    const l: Lenke = { uid, type, lag: fortegn * Math.round(lag * 100) / 100 }; if (lagMin != null) l.lagMin = fortegn * lagMin; if (lagKalender) l.lagKalender = true; ut.push(l);
  }
  return ut;
}
const PALETT = ["#93c5fd", "#fcd34d", "#86efac", "#f9a8d4", "#c4b5fd", "#fdba74", "#5eead4", "#fca5a5", "#a5b4fc", "#bef264", "#f0abfc", "#7dd3fc"];
export function firmaFarge(f?: string | null) { if (!f) return "#94a3b8"; let h = 0; for (const c of f.trim().toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETT[h % PALETT.length]; }

// MS Project XML (MSPDI): aktiviteter, avhengigheter, begrensninger, frister, ressurser, tildelinger, kalender og basisplan.
// MS Project åpner fila direkte og kan lagre den som .mpp. Elementene står i den rekkefølgen MS Projects XML-skjema krever (xsd:sequence),
// og kalenderen har arbeidstid per ukedag og navngitte unntak som aldri overlapper (én rad per sammenhengende periode).
export function mspdi(d: PlanData, r: Beregnet[], navn: string, basis?: Record<string, { s: string; e: string }> | null): string {
  const x = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const tpd = d.timerPerDag || 8; const dm = d.kalenderTid ? d.dagMin || Math.round(tpd * 60) : Math.round(tpd * 60);
  const ltype = { FF: 0, FS: 1, SF: 2, SS: 3 } as const; const ctype: Record<Begrensning, number> = { ASAP: 0, MSO: 2, MFO: 3, SNET: 4, SNLT: 5, FNET: 6, FNLT: 7 };
  const varig = (min: number) => { const m = Math.max(0, Math.round(min)); return `PT${Math.floor(m / 60)}H${m % 60}M0S`; };
  const kl = (m: number) => { const v = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}:00`; };
  const uke = arbeidsukeAv(d); const ukeOk = [0, 1, 2, 3, 4, 5, 6].some((u) => (uke[u] ?? []).length) ? uke : standardUke(tpd);
  const vanlig = [1, 2, 3, 4, 5, 6, 0].map((u) => ukeOk[u] ?? []).find((l) => l.length) ?? [[420, 900] as Intervall];
  const dagStart = kl(vanlig[0][0]), dagSlutt = kl(vanlig[vanlig.length - 1][1]);
  const tider = (l: Intervall[]) => l.length ? `<DayWorking>1</DayWorking><WorkingTimes>${l.map(([a, b]) => `<WorkingTime><FromTime>${kl(a)}</FromTime><ToTime>${kl(b)}</ToTime></WorkingTime>`).join("")}</WorkingTimes>` : "<DayWorking>0</DayWorking>";
  const ukedager = [1, 2, 3, 4, 5, 6, 7].map((dt) => `<WeekDay><DayType>${dt}</DayType>${tider(ukeOk[dt - 1] ?? [])}</WeekDay>`).join("");
  // Én verdi per dato (egne unntak vinner over fridager, arbeid vinner over helligdag), så slås like nabodager sammen til én periode
  const sisteDato = r.reduce((m, b) => (b.slutt && b.slutt > m ? b.slutt : m), d.prosjektStart); const y0 = fraIso(d.prosjektStart).getFullYear() - 1, y1 = Math.max(y0 + 7, fraIso(sisteDato).getFullYear() + 2);
  const dag = new Map<string, { navn: string; tid: Intervall[] }>();
  for (let y = y0; y <= y1; y++) for (const [k, v] of helligdager(y)) dag.set(k, { navn: v, tid: [] });
  const egne = unntakAv(d);
  if (!d.unntak) for (const f of d.fridager ?? []) if (/^\d{4}-\d{2}-\d{2}$/.test(f) && !dag.has(f)) dag.set(f, { navn: "Fridag", tid: [] });
  for (const u of egne) for (const k of datoerI(u.fra, u.til || u.fra)) { if (u.tider?.length) dag.set(k, { navn: u.navn || "Arbeidsdag", tid: u.tider }); else if (!helligdagNavn(k) || dag.get(k)?.tid.length) dag.set(k, { navn: helligdagNavn(k) ?? (u.navn || "Fridag"), tid: [] }); }
  const perioder: { fra: string; til: string; navn: string; tid: Intervall[] }[] = [];
  for (const k of [...dag.keys()].sort()) { const v = dag.get(k)!; const s2 = perioder[perioder.length - 1];
    if (s2 && s2.navn === v.navn && JSON.stringify(s2.tid) === JSON.stringify(v.tid) && iso(leggTil(fraIso(s2.til), 1)) === k) s2.til = k; else perioder.push({ fra: k, til: k, navn: v.navn, tid: v.tid }); }
  const unntak = perioder.map((p) => `<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>${p.fra}T00:00:00</FromDate><ToDate>${p.til}T23:59:00</ToDate></TimePeriod><Occurrences>1</Occurrences><Name>${x(p.navn)}</Name><Type>1</Type>${tider(p.tid)}</Exception>`).join("");
  const kalender = `<Calendars><Calendar><UID>1</UID><Name>${x(d.kalenderTid?.navn || "Norsk arbeidskalender")}</Name><IsBaseCalendar>1</IsBaseCalendar><BaseCalendarUID>-1</BaseCalendarUID><WeekDays>${ukedager}</WeekDays><Exceptions>${unntak}</Exceptions></Calendar></Calendars>`;
  const samme = (t: string | null | undefined, dato: string) => (t && t.slice(0, 10) === dato && /T\d{2}:\d{2}/.test(t) ? `${t.slice(0, 16)}:00` : null);
  // Varighet i minutter og fremdrift (% ferdig) per aktivitet. MS Project regner % ferdig ut fra faktisk varighet og faktisk arbeid (også på tildelingene),
  // så de skrives med – ellers settes fremdriften til 0 når fila åpnes
  const minAv = (i: number) => { const a = d.aktiviteter[i], b = r[i]; return b.milepael ? 0 : d.kalenderTid && a.varighetMin != null && !b.sammendrag ? a.varighetMin : Math.max(0, b.ef - b.es + 1) * dm; };
  const pstAv = (i: number) => (r[i].sammendrag ? 0 : Math.max(0, Math.min(100, Math.round(d.aktiviteter[i].ferdig || 0))));
  const erArbeid = (uid: number) => (d.ressurser ?? []).find((q) => q.uid === uid)?.type === "arbeid";
  const tildAv = (i: number) => (d.aktiviteter[i].tildelinger ?? []).filter((t) => (d.ressurser ?? []).some((q) => q.uid === t.ressurs));
  const startAv = (i: number) => r[i].startTid ?? `${r[i].start}T${r[i].vedDagslutt ? dagSlutt : dagStart}`; const sluttAv = (i: number) => (r[i].milepael ? startAv(i) : r[i].sluttTid ?? `${r[i].slutt}T${dagSlutt}`);
  const faktiskStart = (i: number) => { const a = d.aktiviteter[i]; return a.faktiskStart ? samme(a.faktiskStartTid, a.faktiskStart) ?? `${a.faktiskStart}T${dagStart}` : pstAv(i) > 0 ? startAv(i) : null; };
  const faktiskSlutt = (i: number) => { const a = d.aktiviteter[i]; return a.faktiskSlutt ? samme(a.faktiskSluttTid, a.faktiskSlutt) ?? `${a.faktiskSlutt}T${dagSlutt}` : pstAv(i) >= 100 ? sluttAv(i) : null; };
  // «Stop»/«Resume» = der det utførte arbeidet slutter (start + faktisk varighet langs arbeidstiden) – MS Project skriver dem på aktiviteter og tildelinger med fremdrift
  const tk = new TidKalender(d.kalenderTid ?? { uid: 1, navn: "", uker: ukeOk, unntak: tidUnntak(d, fraIso(d.prosjektStart).getFullYear() - 1, fraIso(d.prosjektStart).getFullYear() + 12) });
  const stoppAv = (i: number): string | null => { const p = pstAv(i); if (p <= 0 || r[i].sammendrag) return null; if (p >= 100) return faktiskSlutt(i); const fs = faktiskStart(i); if (!fs) return null; const t = tk.pluss(tilTid(fs), Math.round((minAv(i) * p) / 100)); return Number.isFinite(t) ? fraTid(t) : null; };
  const tasks = d.aktiviteter.map((a, i) => { const b = r[i]; const bg = begrensningAv(a); const bs = basis?.[a.uid]; const stopp = stoppAv(i);
    const min = minAv(i); const st = startAv(i); const sl = sluttAv(i); const p = pstAv(i); const fs = faktiskStart(i), ff = faktiskSlutt(i);
    const arb = b.sammendrag ? 0 : tildAv(i).filter((t) => erArbeid(t.ressurs)).reduce((n, t) => n + (min * (t.enheter || 0)) / 100, 0); const fMin = Math.round((min * p) / 100), fArb = Math.round((arb * p) / 100);
    const lenke = (f: Lenke) => { const lag = f.lagMin != null ? f.lagMin * 10 : f.lagKalender ? Math.round((f.lag * 7) / 5) * 14400 : Math.round((f.lag || 0) * dm * 10);
      return `<PredecessorLink><PredecessorUID>${f.uid}</PredecessorUID><Type>${ltype[f.type]}</Type><CrossProject>0</CrossProject><LinkLag>${lag}</LinkLag><LagFormat>${f.lagMin != null ? 5 : f.lagKalender ? 8 : 7}</LagFormat></PredecessorLink>`; };
    return `<Task><UID>${a.uid}</UID><ID>${i + 1}</ID><Name>${x(a.navn)}</Name><Active>${a.inaktiv ? 0 : 1}</Active><Manual>${a.manuell && !b.sammendrag ? 1 : 0}</Manual><Type>0</Type><WBS>${x(b.wbs)}</WBS><OutlineNumber>${x(b.wbs)}</OutlineNumber><OutlineLevel>${a.niva + 1}</OutlineLevel>`
      + `<Start>${st}</Start><Finish>${sl}</Finish><Duration>${varig(min)}</Duration><DurationFormat>7</DurationFormat>${arb > 0 ? `<Work>${varig(arb)}</Work>` : ""}${stopp ? `<Stop>${stopp}</Stop><Resume>${stopp}</Resume>` : ""}<Milestone>${b.milepael ? 1 : 0}</Milestone><Summary>${b.sammendrag ? 1 : 0}</Summary><Critical>${b.kritisk ? 1 : 0}</Critical>`
      + `<FixedCost>${Math.round((a.fastKostnad || 0) * 100)}</FixedCost><PercentComplete>${p}</PercentComplete>${b.sammendrag ? "" : `<PercentWorkComplete>${p}</PercentWorkComplete>`}`
      + `${fs ? `<ActualStart>${fs}</ActualStart>` : ""}${ff ? `<ActualFinish>${ff}</ActualFinish>` : ""}`
      + `${b.sammendrag ? "" : `<ActualDuration>${varig(fMin)}</ActualDuration>${arb > 0 ? `<ActualWork>${varig(fArb)}</ActualWork>` : ""}<RemainingDuration>${varig(min - fMin)}</RemainingDuration>${arb > 0 ? `<RemainingWork>${varig(arb - fArb)}</RemainingWork>` : ""}`}`
      + `<ConstraintType>${ctype[bg.type]}</ConstraintType>${bg.dato && bg.type !== "ASAP" ? `<ConstraintDate>${samme(a.begrensningTid, bg.dato) ?? `${bg.dato}T${bg.type === "FNET" || bg.type === "FNLT" || bg.type === "MFO" ? dagSlutt : dagStart}`}</ConstraintDate>` : ""}${a.frist ? `<Deadline>${a.frist}T${dagSlutt}</Deadline>` : ""}`
      + `${a.notat ? `<Notes>${x(a.notat)}</Notes>` : ""}${(a.forgjengere ?? []).filter((f) => d.aktiviteter.some((y) => y.uid === f.uid)).map(lenke).join("")}`
      + `${a.firma ? `<ExtendedAttribute><FieldID>188743731</FieldID><Value>${x(a.firma)}</Value></ExtendedAttribute>` : ""}${bs ? `<Baseline><Number>0</Number><Start>${bs.s}T${dagStart}</Start><Finish>${bs.e}T${dagSlutt}</Finish></Baseline>` : ""}</Task>`; }).join("\n");
  const ressurser = (d.ressurser ?? []).map((q) => `<Resource><UID>${q.uid}</UID><ID>${q.uid}</ID><Name>${x(q.navn)}</Name><Type>${q.type === "arbeid" ? 1 : q.type === "materiale" ? 0 : 2}</Type>${q.gruppe ? `<Group>${x(q.gruppe)}</Group>` : ""}${q.type === "kostnad" ? "" : `<MaxUnits>${(q.maks || 100) / 100}</MaxUnits><StandardRate>${q.sats || 0}</StandardRate><StandardRateFormat>2</StandardRateFormat>`}</Resource>`).join("");
  let au = 1; const tildelinger = d.aktiviteter.flatMap((a, i) => tildAv(i).map((t) => { const p = pstAv(i); const w = erArbeid(t.ressurs) ? Math.round((minAv(i) * (t.enheter || 0)) / 100) : 0; const fw = Math.round((w * p) / 100); const fs = faktiskStart(i), ff = faktiskSlutt(i);
    return `<Assignment><UID>${au++}</UID><TaskUID>${a.uid}</TaskUID><ResourceUID>${t.ressurs}</ResourceUID><PercentWorkComplete>${p}</PercentWorkComplete>${ff ? `<ActualFinish>${ff}</ActualFinish>` : ""}${fs ? `<ActualStart>${fs}</ActualStart>` : ""}`
      + `${w > 0 ? `<ActualWork>${varig(fw)}</ActualWork><RegularWork>${varig(w)}</RegularWork><RemainingWork>${varig(w - fw)}</RemainingWork>` : ""}${stoppAv(i) ? `<Stop>${stoppAv(i)}</Stop><Resume>${stoppAv(i)}</Resume>` : ""}<Units>${(t.enheter || 0) / 100}</Units>${w > 0 ? `<Work>${varig(w)}</Work>` : ""}</Assignment>`; })).join("");
  const arbDager = [0, 1, 2, 3, 4, 5, 6].filter((u) => (ukeOk[u] ?? []).length).length || 5;
  // Prosjektets sammendragsaktivitet (UID 0) som MS Project selv alltid skriver, og prosjektstart = tidligste start i planen (ellers flyttes aktiviteter som starter før)
  const tider0 = d.aktiviteter.map((_, i) => r[i]).filter((b) => b && b.start); const forsteStart = tider0.reduce((m, b) => { const t = b.startTid ?? `${b.start}T${dagStart}`; return t < m ? t : m; }, `${d.prosjektStart}T${dagStart}`);
  const sisteSlutt = tider0.reduce((m, b) => { const t = b.milepael ? b.startTid ?? `${b.start}T${b.vedDagslutt ? dagSlutt : dagStart}` : b.sluttTid ?? `${b.slutt}T${dagSlutt}`; return t > m ? t : m; }, forsteStart);
  const oppgave0 = `<Task><UID>0</UID><ID>0</ID><Name>${x(navn)}</Name><Active>1</Active><Manual>0</Manual><Type>1</Type><WBS>0</WBS><OutlineNumber>0</OutlineNumber><OutlineLevel>0</OutlineLevel><Start>${forsteStart}</Start><Finish>${sisteSlutt}</Finish><DurationFormat>7</DurationFormat><Milestone>0</Milestone><Summary>1</Summary><Critical>0</Critical><ConstraintType>0</ConstraintType></Task>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Project xmlns="http://schemas.microsoft.com/project"><SaveVersion>14</SaveVersion><Name>${x(navn)}</Name><Title>${x(navn)}</Title><ScheduleFromStart>1</ScheduleFromStart><StartDate>${forsteStart}</StartDate><CurrencySymbol>kr</CurrencySymbol><CurrencyCode>NOK</CurrencyCode><CalendarUID>1</CalendarUID><DefaultStartTime>${dagStart}</DefaultStartTime><DefaultFinishTime>${dagSlutt}</DefaultFinishTime><MinutesPerDay>${dm}</MinutesPerDay><MinutesPerWeek>${dm * arbDager}</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth><DefaultTaskType>0</DefaultTaskType><DurationFormat>7</DurationFormat><WorkFormat>2</WorkFormat><HonorConstraints>1</HonorConstraints><NewTasksEstimated>1</NewTasksEstimated><SplitsInProgressTasks>1</SplitsInProgressTasks><TaskUpdatesResource>1</TaskUpdatesResource><WeekStartDay>1</WeekStartDay><AutoAddNewResourcesAndTasks>1</AutoAddNewResourcesAndTasks><Autolink>1</Autolink><NewTasksAreManual>0</NewTasksAreManual>
<ExtendedAttributes><ExtendedAttribute><FieldID>188743731</FieldID><FieldName>Text1</FieldName><Alias>Fag/firma</Alias></ExtendedAttribute></ExtendedAttributes>
${kalender}\n<Tasks>\n${oppgave0}\n${tasks}\n</Tasks><Resources>${ressurser}</Resources><Assignments>${tildelinger}</Assignments></Project>`;
}

