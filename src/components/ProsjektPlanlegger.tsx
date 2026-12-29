// Prosjektplanlegger under Fremdrift: full fremdriftsplan i portalen (tabell + Gantt). Bare prosjektledelsen redigerer.
// Automatisk planlegging fra avhengigheter (planMotor), hierarki, milepæler, kritisk linje, fremdrift, basisplan,
// revisjoner, angre/gjør om, dra stolper, begrensninger og frister, ressurser og kostnad, visningene Gantt/Tidslinje/Kalender/Ressurser,
// filtre og kolonnevalg, import av prosjektfiler (.mpp/.xml/.xer) og innleste planer, eksport til MS Project (XML) og utskrift A3.
import { useAdresse } from "../adresseTilstand";
import { hentLogoData, logoHtml } from "../firmaLogo";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import PlanArbeidstid from "./PlanArbeidstid";
import { createPortal } from "react-dom";
import { api, API_URL, hentToken } from "../api";
import Hoyremeny, { type MenyValg } from "./Hoyremeny";
import { useMeny } from "../meny";
const apiUrl = () => API_URL; const token = () => hentToken();
import { timefordeling, datoerI, standardUke, tidUnntak, beregn, barnAv, firmaFarge, fraIso, iso, lenkerTekst, mspdi, tolkLenker, ressursbruk, begrensningAv, BEGRENSNINGER, type PlanAkt, type PlanData, type Beregnet, type Ressurs, type Begrensning } from "./planMotor";
import { utjevn } from "./planTid";
import PlanNettverk from "./PlanNettverk";
import { GjentakVindu, EndreFlereVindu, StatusVindu, type FlereEndring } from "./PlanDialoger";
import { kopierBlokker, lagreUtklipp, hentUtklipp, limInn, fjernRader, gjentakDatoer, settInnGjentak, oppdaterTilStatus, fremdriftsPunkt, sorter, SORTERINGER, tilCsv, type SortNokkel } from "./planVerktoy";
import { tilgjengelig, TilgjSkjema, tomTilgj, type Tilgj } from "./Tilgjengelighet";
import { medOppgavetyper, MspDetaljFelter, mspFeltFra, mspFeltTil, KonturVelger, SatserDialog, DelprosjektDialog, BasisDialog, SporingGantt, Teamplan, Bruk, Gruppert, MspRapport, MSP_RAPPORTER, MSP_KOST, pausePerioder, type MspFelt } from "./PlanMsp";

type PlanInfo = { id: string; navn: string; revisjon: number; endret: string; antall: number };
type Plan = { id: string; kildeSti?: string | null; kildeEndret?: string | null; navn: string; data: PlanData; basis: Record<string, { s: string; e: string }> | null; revisjon: number; endret: string; endretAv: string | null; styrer: boolean };
const FREMDRIFT = "/prosjekt-fremdrift";
const RAD = 28; const DAG = 864e5;
const j = (r: Response) => r.json().catch(() => ({}));
const dTekst = (s: string | null | undefined) => (s ? fraIso(s).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
const tomPlan = (): PlanData => ({ prosjektStart: iso(new Date()), fridager: [], aktiviteter: [], nesteUid: 1 });
const ZOOM: [string, number][] = [["Dag", 26], ["Uke", 9], ["Måned", 3]];

export default function ProsjektPlanlegger({ prosjektId, forprosjekt }: { prosjektId: string; forprosjekt?: boolean }) {
  // Forprosjektering: planen kan kopieres inn i et prosjekt (planen i forprosjekteringen blir stående)
  const [kopier, setKopier] = useState<{ l: { id: string; navn: string; nummer: string | null }[]; valgt: string; navn: string } | null>(null);
  const [liste, setListe] = useState<{ styrer: boolean; prosjekt: { nummer: string | null; navn: string }; planer: PlanInfo[] } | null>(null);
  const [valgt, setValgt] = useState<string | null>(null); const [plan, setPlan] = useState<Plan | null>(null); const [data, setData] = useState<PlanData>(tomPlan());
  const [feil, setFeil] = useState(""); const [status, setStatus] = useState(""); const [endret, setEndret] = useState(false);
  const [merket, setMerket] = useState<number | null>(null); const [zoom, setZoom] = useState(1); const [visKritisk, setVisKritisk] = useState(true); const [visBasis, setVisBasis] = useState(true);
  const [ny, setNy] = useState<null | { navn: string; kilde: string; medRessurser?: boolean }>(null); const [kilder, setKilder] = useState<{ id: string; navn: string; sti: string | null }[]>([]);
  const [revisjoner, setRevisjoner] = useState<{ id: string; nr: number; laget: string; lagetAv: string | null; kommentar: string | null }[]>([]); const [visRev, setVisRev] = useState<{ nr: number; data: PlanData; tekst?: string } | null>(null);
  const [kildeVer, setKildeVer] = useState<{ id: string; opprettet: string; versjon: number | null; lastetOppAv: string | null; endring: string | null }[]>([]); const [fvValgt, setFvValgt] = useState("");
  useEffect(() => { setKildeVer([]); setFvValgt(""); if (!plan?.id || !plan.kildeSti) return; api(`/prosjekt-plan/${plan.id}/kildeversjoner`).then((r) => (r.ok ? r.json() : [])).then((l) => setKildeVer(Array.isArray(l) ? l : [])).catch(() => {}); }, [plan?.id, plan?.kildeSti, plan?.endret]); // eslint-disable-line react-hooks/exhaustive-deps
  async function velgFilVersjon(id: string) { if (!plan) return; const v = kildeVer.find((x) => x.id === id); const r = await api(`/prosjekt-plan/${plan.id}/kildeversjon/${id}`); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke vise versjonen"); return; }
    setVisRev({ nr: -2, data: { ...tomPlan(), ...x.data }, tekst: `${v?.versjon ? `v${v.versjon}` : "eldre versjon"} av fila fra ${v ? new Date(v.opprettet).toLocaleString("nb-NO") : ""}` }); setFvValgt(`fv:${id}`); }
  const [lenkeFeil, setLenkeFeil] = useState<Record<number, string>>({}); const [innstillinger, setInnstillinger] = useState(false);
  const [visning, setVisning] = useAdresse<"gantt" | "tidslinje" | "kalender" | "ressurser" | "rapport" | "samtidighet" | "nettverk" | "sporing" | "team" | "oppgavebruk" | "ressursbruk" | "gruppert">("planvis", "gantt"); const [filter, setFilter] = useState("alle");
  /* uthev: filteret uthever i stedet for å skjule (som MS Project) */ const [uthev, setUthev] = useState(false); const [basisApen, setBasisApen] = useState(false); const [delApen, setDelApen] = useState(false); const [sok, setSok] = useState("");
  const [kol, setKol] = useState<Record<string, boolean>>(() => { try { return { varighet: true, start: true, slutt: true, forgjengere: true, ferdig: true, firma: true, ...JSON.parse(localStorage.getItem("mtn_plan_kolonner") || "{}") }; } catch { return { varighet: true, start: true, slutt: true, forgjengere: true, ferdig: true, firma: true }; } });
  const [resVelg, setResVelg] = useState<{ i: number; x: number; y: number } | null>(null); // velg ressurser fra liste (klikk i Ressurser-cella)
  const [visKol, setVisKol] = useState(false); const [detalj, setDetalj] = useState<number | null>(null); const [fil, setFil] = useState<File | null>(null); const [laster, setLaster] = useState(false);
  const [fane, setFane] = useState<"fil" | "oppgave" | "ressurs" | "rapport" | "prosjekt" | "visning" | "format">("oppgave");
  const [utvalg, setUtvalg] = useState<number[]>([]); const [visPiler, setVisPiler] = useState(true); const [stolpeTekst, setStolpeTekst] = useState<"firma" | "navn" | "ingen">("firma"); const [visSlakk, setVisSlakk] = useState(false);
  const [rapport, setRapport] = useState("oversikt"); const [prosjektInfo, setProsjektInfo] = useState(false);
  // Som i MS Project: sortering av tabellen (bare visningen), gjentakende aktivitet, endre flere valgte, statusdato og utklippstavle
  const [sortering, setSortering] = useState<{ k: SortNokkel; synk: boolean }>({ k: "ingen", synk: false });
  const [gjentakApen, setGjentakApen] = useState(false); const [flereApen, setFlereApen] = useState(false); const [statusApen, setStatusApen] = useState(false); const [harUtklipp, setHarUtklipp] = useState(() => !!hentUtklipp());
  const tastRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => { const t = (e: KeyboardEvent) => tastRef.current(e); window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t); }, []);
  const [okt, setOkt] = useState<{ hid: string; tid: string } | null>(null); const [uavsluttet, setUavsluttet] = useState(false); const [avslutt, setAvslutt] = useState(false); const [somRevisjon, setSomRevisjon] = useState(false);
  const [valgDialog, setValgDialog] = useState<null | { modus: "ny" | "hent"; sti: string; felter: { key: string; navn: string }[] }>(null);
  const rulle = useRef<HTMLDivElement>(null); const [kolMeny, setKolMeny] = useState<{ x: number; y: number; k: string } | null>(null); // høyreklikk på en kolonneoverskrift
  // Tabell og Gantt rulles sideveis hver for seg med egne rullefelt nederst; Gantt zoomes med ＋/－, Ctrl + musehjul, eller musehjul over tidsaksen
  const [pxEgen, setPxEgen] = useState<number | null>(null); const [tabX, setTabX] = useState(0); const [ganttX, setGanttX] = useState(0); const [tabInnB, setTabInnB] = useState(0);
  const [tabW, setTabW] = useState<number>(() => { const n = Number(localStorage.getItem("mtn_plan_tabellbredde")); return n >= 200 ? n : 640; });
  const tabInn = useRef<HTMLDivElement>(null); const ganttRamme = useRef<HTMLDivElement>(null); const tabRamme = useRef<HTMLDivElement>(null); const rullTab = useRef<HTMLDivElement>(null); const rullGantt = useRef<HTMLDivElement>(null);
  const pxRef = useRef(9); const ganttXRef = useRef(0); const nyRull = useRef<number | null>(null); ganttXRef.current = ganttX; const [ganttVis, setGanttVis] = useState(0); const maksRef = useRef({ g: 0, t: 0 });
  const settGanttX = (x: number) => setGanttX(Math.max(0, Math.min(maksRef.current.g, Math.round(x)))); const settTabX = (x: number) => setTabX(Math.max(0, Math.min(maksRef.current.t, Math.round(x))));
  const zoomTil = (ny: number, anker?: number) => { const gam = pxRef.current; const n = Math.max(0.4, Math.min(80, ny)); const a = anker ?? (ganttRamme.current?.clientWidth ?? 600) / 2;
    nyRull.current = Math.max(0, ((ganttXRef.current + a) / gam) * n - a); setPxEgen(n); };
  useEffect(() => { if (nyRull.current != null) { settGanttX(nyRull.current); nyRull.current = null; } });
  useEffect(() => { const w = tabInn.current?.scrollWidth ?? 0; if (w && Math.abs(w - tabInnB) > 1) setTabInnB(w); const gv = ganttRamme.current?.clientWidth ?? 0; if (gv && gv !== ganttVis) setGanttVis(gv); });
  useEffect(() => { const g = ganttRamme.current, t = tabRamme.current; if (!g) return;
    const hjulG = (e: WheelEvent) => { const top = rulle.current?.getBoundingClientRect().top ?? 0; const overAkse = e.clientY - top < 46;
      if (e.ctrlKey || e.metaKey || overAkse) { e.preventDefault(); const rect = g.getBoundingClientRect(); zoomTil(pxRef.current * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - rect.left); return; }
      const dx = e.shiftKey ? e.deltaY : e.deltaX; if (dx) { e.preventDefault(); settGanttX(ganttXRef.current + dx); } };
    const hjulT = (e: WheelEvent) => { const dx = e.shiftKey ? e.deltaY : e.deltaX; if (dx) { e.preventDefault(); setTabX((x) => Math.max(0, Math.min(maksRef.current.t, Math.round(x + dx)))); } };
    g.addEventListener("wheel", hjulG, { passive: false }); t?.addEventListener("wheel", hjulT, { passive: false });
    return () => { g.removeEventListener("wheel", hjulG); t?.removeEventListener("wheel", hjulT); }; }); // eslint-disable-line react-hooks/exhaustive-deps
  const startDelerDra = (e: React.MouseEvent) => { e.preventDefault(); const x0 = e.clientX, w0 = tabW; let siste = w0;
    const flytt = (ev: MouseEvent) => { siste = Math.max(200, Math.min((rulle.current?.clientWidth ?? 1600) - 200, w0 + ev.clientX - x0)); setTabW(siste); };
    const slipp = () => { window.removeEventListener("mousemove", flytt); window.removeEventListener("mouseup", slipp); try { localStorage.setItem("mtn_plan_tabellbredde", String(siste)); } catch { /* ikke lagret */ } };
    window.addEventListener("mousemove", flytt); window.addEventListener("mouseup", slipp); };
  const [kolW, setKolW] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem("mtn_plan_kolbredde") || "{}"); } catch { return {}; } });
  const lagreKolW = (w: Record<string, number>) => { setKolW(w); try { localStorage.setItem("mtn_plan_kolbredde", JSON.stringify(w)); } catch { /* ikke lagret */ } };
  function startKolDra(e: React.MouseEvent, k: string) { e.preventDefault(); e.stopPropagation(); const celle = (e.currentTarget as HTMLElement).parentElement!; const w0 = celle.getBoundingClientRect().width; const x0 = e.clientX; let siste = w0;
    const flytt = (ev: MouseEvent) => { siste = Math.max(30, Math.round(w0 + ev.clientX - x0)); setKolW((w) => ({ ...w, [k]: siste })); };
    const slipp = () => { window.removeEventListener("mousemove", flytt); window.removeEventListener("mouseup", slipp); setKolW((w) => { const n = { ...w, [k]: siste }; try { localStorage.setItem("mtn_plan_kolbredde", JSON.stringify(n)); } catch { /* ikke lagret */ } return n; }); };
    window.addEventListener("mousemove", flytt); window.addEventListener("mouseup", slipp); }
  // Høyden på tabellen/Gantt følger vinduet, så rullefeltet sideveis alltid synes nederst
  const [rammeH, setRammeH] = useState<number | null>(null);
  useEffect(() => { const mal = () => { const el = rulle.current; if (!el) return; const t = el.getBoundingClientRect().top; setRammeH(Math.max(320, Math.round(window.innerHeight - Math.max(0, t) - 14))); };
    mal(); const id = window.setTimeout(mal, 300); window.addEventListener("resize", mal); return () => { window.clearTimeout(id); window.removeEventListener("resize", mal); }; }, [plan?.id, visning, !!liste]);
  const [logg, setLogg] = useState<{ id: string; laget: string; lagetAv: string | null; type: string; antall: number }[] | null>(null);
  const [kalMnd, setKalMnd] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const angre = useRef<PlanData[]>([]); const gjorOm = useRef<PlanData[]>([]); const sist = useRef(0); const [, tving] = useState(0);
  const hentListe = () => api(`/prosjekt-plan/prosjekt/${prosjektId}`).then(async (r) => { const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke hente planene"); return; } setListe(x); const fraFil = localStorage.getItem("mtn_plan_fra_fil"); if (fraFil) { localStorage.removeItem("mtn_plan_fra_fil"); apneFraFil(fraFil); } const onsket = localStorage.getItem("mtn_plan_apne"); if (onsket && x.planer?.some((p: PlanInfo) => p.id === onsket)) { localStorage.removeItem("mtn_plan_apne"); setValgt(onsket); } else if (!valgt && x.planer?.length) setValgt(x.planer[x.planer.length - 1].id); });
  useEffect(() => { hentListe(); }, [prosjektId]);
  useEffect(() => { if (!valgt) return; setVisRev(null); api(`/prosjekt-plan/${valgt}`).then(async (r) => { const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke åpne planen"); return; } setPlan(x); setData({ ...tomPlan(), ...x.data }); if (x.autoHentet) setStatus("Oppdatert fra ny versjon av fila"); setEndret(false); angre.current = []; gjorOm.current = []; tving((v) => v + 1); setUtvalg([]); try { const o = JSON.parse(localStorage.getItem(`mtn_plan_okt_${x.id}`) || "null"); setOkt(o?.hid ? o : null); setUavsluttet(!!o?.hid); } catch { setOkt(null); setUavsluttet(false); } });
    api(`/prosjekt-plan/${valgt}/revisjoner`).then((r) => (r.ok ? r.json() : [])).then((x) => setRevisjoner(Array.isArray(x) ? x : [])); }, [valgt]);
  const kan = !!plan?.styrer && !visRev && !!okt; const vist = visRev?.data ?? data;
  const { r: ber, kal, feil: planFeil } = useMemo(() => beregn(vist), [vist]);
  const nrAv = useMemo(() => new Map(vist.aktiviteter.map((a, i) => [a.uid, i + 1])), [vist]); const uidAv = useMemo(() => new Map(vist.aktiviteter.map((a, i) => [i + 1, a.uid])), [vist]);

  // Endringer: angre/gjør om (tette endringer blir ett steg), autolagring
  function endre(f: (d: PlanData) => PlanData) {
    if (!kan) return; setData((d) => { const nyD = medOppgavetyper(d, f(d)); if (nyD === d) return d; if (Date.now() - sist.current > 700) { angre.current.push(d); if (angre.current.length > 150) angre.current.shift(); } sist.current = Date.now(); gjorOm.current = []; tving((v) => v + 1); return nyD; }); setEndret(true);
  }
  function angreSteg() { const x = angre.current.pop(); if (!x) return; setData((d) => { gjorOm.current.push(d); return x; }); sist.current = 0; setEndret(true); tving((v) => v + 1); }
  function gjorOmSteg() { const x = gjorOm.current.pop(); if (!x) return; setData((d) => { angre.current.push(d); return x; }); sist.current = 0; setEndret(true); tving((v) => v + 1); }
  useEffect(() => { const t = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return; const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) { e.preventDefault(); angreSteg(); } else if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); gjorOmSteg(); } };
    window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t); }, [kan]);
  useEffect(() => { if (!endret || !plan || !kan) return; setStatus("Ikke lagret …"); const t = setTimeout(async () => {
    const r = await api(`/prosjekt-plan/${plan.id}`, { method: "PUT", body: JSON.stringify({ data, navn: plan.navn }) }); if (r.ok) { setEndret(false); setStatus(`Lagret ${new Date().toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}`); } else setStatus("⚠ Kunne ikke lagre"); }, 1500); return () => clearTimeout(t); }, [data, endret]);

  // Radoperasjoner
  const sett = (i: number, del: Partial<PlanAkt>) => endre((d) => ({ ...d, aktiviteter: d.aktiviteter.map((a, k) => (k === i ? { ...a, ...del } : a)) }));
  function nyRad(milepael = false) { endre((d) => { const i = merket ?? d.aktiviteter.length - 1; const niva = i >= 0 ? d.aktiviteter[i].niva : 0; const slutt = i >= 0 ? i + 1 + barnAv(d.aktiviteter, i).length : 0;
    const a: PlanAkt = { uid: d.nesteUid, navn: milepael ? "Ny milepæl" : "Ny aktivitet", niva, varighet: milepael ? 0 : 5, forgjengere: [], ferdig: 0 }; const l = [...d.aktiviteter]; l.splice(slutt, 0, a); setMerket(slutt); return { ...d, aktiviteter: l, nesteUid: d.nesteUid + 1 }; }); }
  function nyOver(milepael = false) { endre((d) => { const i = merket ?? 0; const niva = d.aktiviteter[i]?.niva ?? 0;
    const a: PlanAkt = { uid: d.nesteUid, navn: milepael ? "Ny milepæl" : "Ny aktivitet", niva, varighet: milepael ? 0 : 5, forgjengere: [], ferdig: 0 }; const l = [...d.aktiviteter]; l.splice(Math.max(0, i), 0, a); setMerket(Math.max(0, i)); setUtvalg([Math.max(0, i)]); return { ...d, aktiviteter: l, nesteUid: d.nesteUid + 1 }; }); }
  function slett() { if (merket === null) return; const a = data.aktiviteter[merket]; const b = barnAv(data.aktiviteter, merket); if (!confirm(`Slette «${a.navn}»${b.length ? ` og ${b.length} aktiviteter under` : ""}?`)) return;
    endre((d) => { const borte = new Set([merket, ...b].map((k) => d.aktiviteter[k].uid)); return { ...d, aktiviteter: d.aktiviteter.filter((x) => !borte.has(x.uid)).map((x) => ({ ...x, forgjengere: x.forgjengere.filter((f) => !borte.has(f.uid)) })) }; }); setMerket(null); }
  function innrykk(retning: 1 | -1) { if (merket === null) return; endre((d) => { const l = d.aktiviteter; const i = merket; const ny = l[i].niva + retning; if (ny < 0 || (retning === 1 && (i === 0 || ny > l[i - 1].niva + 1))) return d;
    const b = barnAv(l, i); return { ...d, aktiviteter: l.map((x, k) => (k === i || b.includes(k) ? { ...x, niva: Math.max(0, x.niva + retning) } : x)) }; }); }
  function flytt(retning: 1 | -1) { if (merket === null) return; endre((d) => { const l = [...d.aktiviteter]; const i = merket; const blokk = [i, ...barnAv(l, i)]; const ut = l.splice(i, blokk.length);
    let mal = i; if (retning === -1) { let k = i - 1; while (k > 0 && l[k].niva > ut[0].niva) k--; if (k < 0) return d; mal = k; } else { if (i >= l.length) return d; mal = i + 1 + barnAv(l, i).length; }
    l.splice(mal, 0, ...ut); setMerket(mal); return { ...d, aktiviteter: l }; }); }
  function dupliser() { if (merket === null) return; endre((d) => { const l = d.aktiviteter; const blokk = [merket, ...barnAv(l, merket)]; let u = d.nesteUid; const nyUid = new Map<number, number>(); blokk.forEach((k) => nyUid.set(l[k].uid, u++));
    const kopi = blokk.map((k) => ({ ...l[k], uid: nyUid.get(l[k].uid)!, navn: k === merket ? `${l[k].navn} (kopi)` : l[k].navn, forgjengere: l[k].forgjengere.map((f) => ({ ...f, uid: nyUid.get(f.uid) ?? f.uid })), ferdig: 0, faktiskStart: null, faktiskSlutt: null }));
    const ut = [...l]; ut.splice(merket + blokk.length, 0, ...kopi); setMerket(merket + blokk.length); return { ...d, aktiviteter: ut, nesteUid: u }; }); }
  function kobleForrige() { if (merket === null || merket === 0) return; const p = data.aktiviteter[merket - 1]; const a = data.aktiviteter[merket]; if (a.forgjengere.some((f) => f.uid === p.uid)) return; sett(merket, { forgjengere: [...a.forgjengere, { uid: p.uid, type: "FS", lag: 0 }] }); }
  function settLenker(i: number, t: string) { const x = tolkLenker(t, uidAv, data.aktiviteter[i].uid, new Map(data.aktiviteter.map((a) => [a.uid, a.varighet])), data.timerPerDag || 8); if (typeof x === "string") { setLenkeFeil((v) => ({ ...v, [i]: x })); return; } setLenkeFeil((v) => { const n = { ...v }; delete n[i]; return n; }); sett(i, { forgjengere: x }); }
  function settSlutt(i: number, s: string) { if (!s) return; const b = ber[i]; const v = kal.mellom(b.start, s); if (v >= 1) sett(i, { varighet: v }); }

  // Planer: ny (fra bunnen eller import), revisjon, basisplan, slett
  async function apneNy() { setNy({ navn: "Fremdriftsplan", kilde: "" }); const r = await api(`${FREMDRIFT}/prosjekt/${prosjektId}`).catch(() => null); const x = r?.ok ? await j(r) : []; const l = Array.isArray(x) ? x : Array.isArray(x?.planer) ? x.planer : []; setKilder(l.map((p: any) => ({ id: p.id, navn: p.navn || p.sti || "Plan", sti: typeof p.sti === "string" ? p.sti : null }))); }
  async function lagNy() {
    if (!ny) return; let d = tomPlan();
    if (ny.kilde === "fil") { if (!fil) { setFeil("Velg en prosjektfil"); return; } setLaster(true); setFeil("");
      try { const r = await fetch(`${apiUrl()}/prosjekt-plan/prosjekt/${prosjektId}/import?navn=${encodeURIComponent(ny.navn)}&filnavn=${encodeURIComponent(fil.name)}`, { method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/octet-stream" }, body: fil });
        const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke lese fila"); return; } setNy(null); setFil(null); setValgt(x.id); hentListe(); setStatus(`Importert: ${x.antall} aktiviteter${x.ressurser ? `, ${x.ressurser} ressurser` : ""}${x.basis ? ", med basisplan" : ""}`); } finally { setLaster(false); } return; }
    // Innlest plan med fil: fila leses på nytt med alt (fag/firma, ressurser, forsinkelser, låste aktiviteter, kalender)
    const kildeFil = ny.kilde ? kilder.find((q) => q.id === ny.kilde)?.sti ?? null : null;
    if (kildeFil) { setLaster(true); setFeil("");
      try { const r = await api(`/prosjekt-plan/prosjekt/${prosjektId}/fra-fil`, { method: "POST", body: JSON.stringify({ sti: kildeFil, navn: ny.navn }) }); const x = await j(r);
        if (!r.ok) { setFeil(x.feil || "Kunne ikke lese planen"); return; } setNy(null); setValgt(x.id); hentListe(); setStatus(x.fantes ? "Planen fra denne fila fantes allerede – den er åpnet" : `Importert: ${x.antall} aktiviteter`); } finally { setLaster(false); } return; }
    if (ny.kilde) { const r = await api(`${FREMDRIFT}/${ny.kilde}`); const x = await j(r); const akt: any[] = x?.data?.aktiviteter ?? x?.aktiviteter ?? []; if (!r.ok || !akt.length) { setFeil("Fant ingen aktiviteter i planen"); return; } d = importer(akt, x?.data?.start ?? x?.start ?? null); }
    if (ny.medRessurser !== false && !(d.ressurser ?? []).length) { const rb = await api("/prosjekt-plan/bibliotek/ressurser").catch(() => null); const xb = rb?.ok ? await j(rb) : null; const lb: any[] = Array.isArray(xb?.ressurser) ? xb.ressurser : []; if (lb.length) d = { ...d, ressurser: lb.map((q, k) => ({ ...q, uid: k + 1 })), nesteRessurs: lb.length + 1 }; }
    const r = await api(`/prosjekt-plan/prosjekt/${prosjektId}`, { method: "POST", body: JSON.stringify({ navn: ny.navn, data: d }) }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke lage planen"); return; }
    setNy(null); setValgt(x.id); hentListe();
  }
  async function revisjon() { if (!plan) return; const k = prompt(`Lagre som Rev. ${plan.revisjon + 1}. Kommentar (valgfritt):`); if (k === null) return; if (endret) await api(`/prosjekt-plan/${plan.id}`, { method: "PUT", body: JSON.stringify({ data, navn: plan.navn }) }); const r = await api(`/prosjekt-plan/${plan.id}/revisjon`, { method: "POST", body: JSON.stringify({ kommentar: k }) }); if (r.ok) { const x = await j(r); setPlan({ ...plan, revisjon: x.nr }); setEndret(false); api(`/prosjekt-plan/${plan.id}/revisjoner`).then((q) => q.json()).then(setRevisjoner); } }
  async function settBasis() { if (!plan) return; if (plan.basis && !confirm("Erstatte basisplanen med planen slik den er nå?")) return; const b: Record<string, { s: string; e: string }> = {}; data.aktiviteter.forEach((a, i) => { b[a.uid] = { s: ber[i].start, e: ber[i].slutt }; }); const r = await api(`/prosjekt-plan/${plan.id}/basis`, { method: "POST", body: JSON.stringify({ basis: b }) }); if (r.ok) setPlan({ ...plan, basis: b }); }
  // Redigeringsøkt: planen slik den var ved start tas vare på (for «Forkast endringene»)
  async function startOkt() { if (!plan) return; const r = await api(`/prosjekt-plan/${plan.id}/okt`, { method: "POST" }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke starte redigering"); return; }
    const o = { hid: x.hid, tid: new Date().toISOString() }; localStorage.setItem(`mtn_plan_okt_${plan.id}`, JSON.stringify(o)); setOkt(o); setUavsluttet(false); angre.current = []; gjorOm.current = []; tving((v) => v + 1); }
  function sluttOkt() { if (plan) localStorage.removeItem(`mtn_plan_okt_${plan.id}`); setOkt(null); setAvslutt(false); setUavsluttet(false); setSomRevisjon(false); }
  async function avsluttLagre() { if (!plan) return; if (endret) { const r = await api(`/prosjekt-plan/${plan.id}`, { method: "PUT", body: JSON.stringify({ data, navn: plan.navn }) }); if (!r.ok) { setFeil("Kunne ikke lagre – prøv igjen"); return; } setEndret(false); }
    if (somRevisjon) { const r = await api(`/prosjekt-plan/${plan.id}/revisjon`, { method: "POST", body: JSON.stringify({ kommentar: "" }) }); if (r.ok) { const x = await j(r); setPlan({ ...plan, revisjon: x.nr }); api(`/prosjekt-plan/${plan.id}/revisjoner`).then((q) => q.json()).then(setRevisjoner); } }
    setStatus("Endringene er lagret"); sluttOkt(); }
  async function avsluttForkast() { if (!plan || !okt) return; if (!confirm("Forkaste alle endringene siden du startet redigeringen? Planen settes tilbake slik den var.")) return;
    const r = await api(`/prosjekt-plan/historikk/${okt.hid}/gjenopprett`, { method: "POST" }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke forkaste"); return; }
    setData({ ...tomPlan(), ...x.data }); setEndret(false); setStatus("Endringene er forkastet"); sluttOkt(); }
  useEffect(() => { if (!okt) return; const t = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; }; window.addEventListener("beforeunload", t); return () => window.removeEventListener("beforeunload", t); }, [okt]);
  // Hente fra fil med valg
  async function apneFraFil(sti: string) { const r = await api(`/prosjekt-plan/prosjekt/${prosjektId}/fra-fil/valg?sti=${encodeURIComponent(sti)}`); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke åpne fila"); return; }
    if (x.finnes) { setValgt(x.finnes); return; } setValgDialog({ modus: "ny", sti, felter: x.felter ?? [] }); }
  async function hentPaNytt(sti: string | null | undefined = plan?.kildeSti) { if (!sti) return; const r = await api(`/prosjekt-plan/prosjekt/${prosjektId}/fra-fil/valg?sti=${encodeURIComponent(sti)}`); const x = await j(r); setValgDialog({ modus: "hent", sti, felter: x.felter ?? [] }); }
  // «Ny versjon fra fil»: velg den nye fila i Prosjektfiler – samme plan oppdateres (den som vises som hovedfremdrift), og fila blir planens kilde
  const [versjonsFiler, setVersjonsFiler] = useState<{ sti: string; endret: string }[] | null>(null);
  async function nyVersjon() { const r = await api(`${FREMDRIFT}/prosjekt/${prosjektId}`); const x = await j(r); setVersjonsFiler(((x?.filer ?? []) as { sti: string; endret: string }[]).slice().sort((a, b) => String(b.endret).localeCompare(String(a.endret)))); }
  async function utforValg(v: Record<string, unknown>) { if (!valgDialog) return; setLaster(true); setFeil("");
    try { if (valgDialog.modus === "ny") { const r = await api(`/prosjekt-plan/prosjekt/${prosjektId}/fra-fil`, { method: "POST", body: JSON.stringify({ sti: valgDialog.sti, valg: v }) }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke lese fila"); return; } setValgDialog(null); setValgt(x.id); hentListe(); }
      else if (plan) { if (!confirm("Hente planen fra fila på nytt? Planen slik den er nå lagres først i versjonsloggen.")) return; const r = await api(`/prosjekt-plan/${plan.id}/hent-fra-fil`, { method: "POST", body: JSON.stringify({ valg: v, sti: valgDialog.sti }) }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke lese fila"); return; }
        setValgDialog(null); angre.current.push(data); setData({ ...tomPlan(), ...x.data }); setPlan({ ...plan, basis: x.basis, kildeSti: x.kildeSti ?? plan.kildeSti }); setEndret(false); setStatus(`Hentet ${x.antall} aktiviteter fra ${x.kildeSti ?? "fila"}`); tving((q) => q + 1); } } finally { setLaster(false); } }
  // Utvalg (Ctrl/Shift-klikk) og kommandoer på utvalget
  function velgRad(e: React.MouseEvent, i: number) { if (e.shiftKey && merket !== null) { const a = Math.min(merket, i), b = Math.max(merket, i); setUtvalg(synlige.filter((k) => k >= a && k <= b)); } else if (e.ctrlKey || e.metaKey) { setUtvalg((u) => (u.includes(i) ? u.filter((x) => x !== i) : [...u, i])); setMerket(i); } else { setMerket(i); setUtvalg([i]); } }
  const valgte = () => (utvalg.length ? [...utvalg].sort((a, b) => a - b) : merket !== null ? [merket] : []);
  const [hMeny, setHMeny] = useState<{ x: number; y: number } | null>(null);
  const hoyre = (e: React.MouseEvent, i: number) => { e.preventDefault(); e.stopPropagation(); if (!(utvalg.includes(i) && utvalg.length > 1)) { setMerket(i); setUtvalg([i]); } setHMeny({ x: e.clientX, y: e.clientY }); };
  const settValgte = (f: (a: PlanAkt) => Partial<PlanAkt>) => { const v = new Set(valgte()); if (!v.size) return; endre((d) => ({ ...d, aktiviteter: d.aktiviteter.map((a, k) => (v.has(k) && !erSum(d, k) ? { ...a, ...f(a) } : a)) })); };
  const erSum = (d: PlanData, k: number) => k + 1 < d.aktiviteter.length && d.aktiviteter[k + 1].niva > d.aktiviteter[k].niva;
  function merkProsent(v: number) { const idag = iso(new Date()); settValgte((a) => ({ ferdig: v, faktiskStart: v > 0 ? a.faktiskStart ?? idag : null, faktiskSlutt: v >= 100 ? a.faktiskSlutt ?? idag : null })); }
  function kobleValgte() { const v = valgte(); if (v.length < 2) { kobleForrige(); return; } endre((d) => ({ ...d, aktiviteter: d.aktiviteter.map((a, k) => { const p = v.indexOf(k); if (p <= 0) return a; const f = d.aktiviteter[v[p - 1]].uid; return a.forgjengere.some((x) => x.uid === f) ? a : { ...a, forgjengere: [...a.forgjengere, { uid: f, type: "FS", lag: 0 }] }; }) })); }
  function fjernKobling() { const v = valgte(); const uids = new Set(v.map((k) => data.aktiviteter[k].uid)); endre((d) => ({ ...d, aktiviteter: d.aktiviteter.map((a, k) => (v.length > 1 ? (uids.has(a.uid) ? { ...a, forgjengere: a.forgjengere.filter((f) => !uids.has(f.uid)) } : a) : v.includes(k) ? { ...a, forgjengere: [] } : a)) })); }
  function settInnSammendrag() { if (merket === null) return; const v = valgte(); const forste = v[0]; endre((d) => { const l = [...d.aktiviteter]; const niva = l[forste].niva; const sist = v[v.length - 1]; const slutt = sist + 1 + barnAv(l, sist).length;
    const ny: PlanAkt = { uid: d.nesteUid, navn: "Nytt sammendrag", niva, varighet: 0, forgjengere: [], ferdig: 0 }; for (let k = forste; k < slutt; k++) l[k] = { ...l[k], niva: l[k].niva + 1 }; l.splice(forste, 0, ny); setMerket(forste); setUtvalg([forste]); return { ...d, aktiviteter: l, nesteUid: d.nesteUid + 1 }; }); }
  // Kopier / klipp ut / lim inn (Ctrl+C / Ctrl+X / Ctrl+V) – med underaktivitetene og koblingene mellom dem, også mellom planer
  function kopierValgte(klipp = false) { const v = valgte(); if (!v.length) return; const u = kopierBlokker(vist, v); lagreUtklipp(u); setHarUtklipp(true);
    if (klipp && kan) { endre((d) => fjernRader(d, v)); setMerket(null); setUtvalg([]); setStatus(`✂ ${u.aktiviteter.length} aktiviteter klippet ut`); } else setStatus(`⧉ ${u.aktiviteter.length} aktiviteter kopiert`); }
  function limInnHer() { const u = hentUtklipp(); if (!u || !kan) return; let f = 0, n = 0; endre((d) => { const x = limInn(d, u, merket); f = x.forste; n = x.antall; return x.d; }); setTimeout(() => { setMerket(f); setUtvalg(Array.from({ length: n }, (_, k) => f + k)); }, 0); }
  function slettValgte() { const v = valgte(); if (!v.length) return; if (v.length === 1) { slett(); return; }
    if (!confirm(`Slette de ${v.length} valgte aktivitetene (med det som ligger under dem)?`)) return; endre((d) => fjernRader(d, v)); setMerket(null); setUtvalg([]); }
  function endreFlere(e: FlereEndring) { settValgte(() => ({ ...e, ...(e.manuell === true ? {} : e.manuell === false ? { manuellStart: null, manuellSlutt: null } : {}) }));
    if (e.manuell) settModusFor(valgte(), true); setFlereApen(false); }
  function infoValgte() { if (valgte().length > 1 && kan) setFlereApen(true); else setDetalj(merket); }
  // Statusdato: i dag hvis den ikke er satt. «Oppdater prosjekt» setter % fullført etter planen fram til statusdatoen.
  const statusdato = vist.statusdato ?? null;
  function brukStatus(st: string, oppdater: boolean, bareOke: boolean) { setStatusApen(false);
    if (!oppdater) { endre((d) => ({ ...d, statusdato: st })); return; }
    let n = 0; endre((d) => { const x = oppdaterTilStatus(d, ber, st, (fra, til) => kal.mellom(fra, til), bareOke); n = x.endret; return x.d; }); setTimeout(() => setStatus(`📍 Statusdato ${dTekst(st)} – ${n} aktiviteter oppdatert`), 0); }
  function eksporterExcel() {
    const k = ["Nr", "WBS", "Aktivitet", "Varighet (d)", "Start", "Slutt", "Forgjengere", "% fullført", "Fag/firma", "Ressurser", "Timer", ...(kostSynlig ? ["Kostnad"] : []), "Slakk (d)", "Kritisk", "Frist", "Faktisk start", "Faktisk slutt", "Notat"];
    const rader = synlige.map((i) => { const a = vist.aktiviteter[i], b = ber[i]; return [i + 1, b.wbs, `${"  ".repeat(a.niva)}${a.navn}`, b.milepael ? 0 : b.ef - b.es + 1, dTekst(b.start), dTekst(b.slutt), lenkerTekst(a, nrAv), a.ferdig || 0, a.firma ?? "", resTekst(a), Math.round(b.timer * 10) / 10,
      ...(kostSynlig ? [Math.round(b.kostnad)] : []), b.slakk < 9999 ? b.slakk : "", b.kritisk ? "Ja" : "", a.frist ? dTekst(a.frist) : "", a.faktiskStart ? dTekst(a.faktiskStart) : "", a.faktiskSlutt ? dTekst(a.faktiskSlutt) : "", a.notat ?? ""]; });
    lastNed(`${filnavn()}.csv`, tilCsv(k, rader), "text/csv;charset=utf-8"); setStatus("⬇ Lastet ned – åpnes i Excel"); }
  // Tastatur som i MS Project (ikke mens en skriver i et felt)
  tastRef.current = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
    if (visning !== "gantt" && visning !== "nettverk") return; const k = e.key; const ctrl = e.ctrlKey || e.metaKey;
    const gjor = (f: () => void) => { e.preventDefault(); f(); };
    if (ctrl && !e.shiftKey && k.toLowerCase() === "c") gjor(() => kopierValgte(false));
    else if (ctrl && !e.shiftKey && k.toLowerCase() === "x" && kan) gjor(() => kopierValgte(true));
    else if (ctrl && !e.shiftKey && k.toLowerCase() === "v" && kan) gjor(limInnHer);
    else if (k === "Insert" && kan) gjor(() => nyOver(false));
    else if (k === "Delete" && kan && merket !== null) gjor(slettValgte);
    else if (e.altKey && e.shiftKey && k === "ArrowRight" && kan) gjor(() => innrykk(1));
    else if (e.altKey && e.shiftKey && k === "ArrowLeft" && kan) gjor(() => innrykk(-1));
    else if (e.altKey && e.shiftKey && k === "ArrowUp" && kan) gjor(() => flytt(-1));
    else if (e.altKey && e.shiftKey && k === "ArrowDown" && kan) gjor(() => flytt(1));
    else if (ctrl && k === "F2" && kan) gjor(() => (e.shiftKey ? fjernKobling() : kobleValgte()));
    else if (e.shiftKey && !ctrl && k === "F2" && merket !== null) gjor(infoValgte);
    else if (!ctrl && !e.altKey && (k === "ArrowDown" || k === "ArrowUp") && merket !== null) { const p = synlige.indexOf(merket); const n = synlige[p + (k === "ArrowDown" ? 1 : -1)]; if (n !== undefined) gjor(() => { setMerket(n); setUtvalg([n]); }); } };
  function rullTil(i: number | null) { const el = rulle.current; if (!el || i === null) return; const b = ber[i]; if (!b) return; settGanttX(xAv(b.start) - 120); const rad = radAv.get(i); if (rad !== undefined) el.scrollTop = Math.max(0, rad * RAD - 120); }
  function rullIdag() { settGanttX(xAv(iso(new Date())) - 300); }
  async function apneLogg() { if (!plan) return; if (logg) { setLogg(null); return; } const r = await api(`/prosjekt-plan/${plan.id}/historikk`); setLogg(r.ok ? await r.json() : []); }
  async function visHistorikk(id: string) { const r = await api(`/prosjekt-plan/historikk/${id}`); const x = await j(r); if (r.ok) setVisRev({ nr: -1, data: { ...tomPlan(), ...x.data } }); }
  async function gjenopprett(id: string, tekst: string) { if (!plan || !confirm(`Gjenopprette planen slik den var ${tekst}?\n\nPlanen slik den er nå lagres først i versjonsloggen, så du kan gå tilbake.`)) return;
    const r = await api(`/prosjekt-plan/historikk/${id}/gjenopprett`, { method: "POST" }); const x = await j(r); if (!r.ok) { setFeil(x.feil || "Kunne ikke gjenopprette"); return; }
    setVisRev(null); angre.current.push(data); setData({ ...tomPlan(), ...x.data }); setEndret(false); setLogg(null); setStatus("Gjenopprettet"); tving((v) => v + 1); }
  async function slettPlan() { if (!plan || !confirm(`Slette planen «${plan.navn}» med alle revisjoner? Kan ikke angres.`)) return; await api(`/prosjekt-plan/${plan.id}`, { method: "DELETE" }); setPlan(null); setValgt(null); hentListe(); }
  async function visRevisjon(id: string) { if (!id) { setVisRev(null); return; } const r = await api(`/prosjekt-plan/revisjon/${id}`); const x = await j(r); if (r.ok) setVisRev({ nr: x.nr, data: { ...tomPlan(), ...x.data } }); }
  function lastNed(navn: string, innhold: string, type: string) { const u = URL.createObjectURL(new Blob([innhold], { type })); const a = document.createElement("a"); a.href = u; a.download = navn; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
  const filnavn = () => `${liste?.prosjekt.nummer ? `${liste.prosjekt.nummer} ` : ""}${liste?.prosjekt.navn ?? ""} – ${plan?.navn ?? "Fremdriftsplan"}${plan?.revisjon ? ` Rev ${plan.revisjon}` : ""}`.replace(/[\\/:*?"<>|]/g, "-");

  // Tidslinje
  const startT = useMemo(() => { const s = ber.length ? Math.min(...ber.map((b) => fraIso(b.start).getTime())) : fraIso(vist.prosjektStart).getTime(); const d = new Date(s - 7 * DAG); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }, [ber, vist]);
  const sluttT0 = useMemo(() => { const s = ber.length ? Math.max(...ber.map((b) => fraIso(b.slutt).getTime())) : fraIso(vist.prosjektStart).getTime() + 60 * DAG; return new Date(s + 21 * DAG); }, [ber, vist]);
  const dagerTot0 = Math.ceil((sluttT0.getTime() - startT.getTime()) / DAG) + 1; const px = pxEgen ?? (zoom === 3 ? Math.max(1, Math.floor(Math.max(1150, ganttVis) / dagerTot0)) : ZOOM[zoom][1]);
  // Tidsaksen fyller alltid hele bredden (som MS Project), også når planen er kort
  const dagerTot = Math.max(dagerTot0, Math.ceil(ganttVis / px) + 1); const sluttT = new Date(startT.getTime() + (dagerTot - 1) * DAG); pxRef.current = px; const bredde = Math.round(dagerTot * px); maksRef.current = { g: Math.max(0, bredde - ganttVis), t: Math.max(0, tabInnB - tabW) };
  const xAv = (s: string) => Math.round((fraIso(s).getTime() - startT.getTime()) / DAG) * px;
  // Fridager med navn (helligdager og unntak fra 🗓 Endre arbeidstid) som sammenhengende perioder (dagnummer fra planens første dag), og helgedager utenfor dem.
  // Periodene tegnes grå i bakgrunnen og splitter stolpene, som delte stolper i MS Project; helg splitter ikke.
  const friPerioder: { a: number; b: number; navn: string }[] = []; const helgDager: number[] = [];
  { const dk = (k: number) => iso(new Date(startT.getTime() + k * DAG));
    for (let k = 0; k < dagerTot; k++) { if (kal.erArbeidsdag(dk(k))) continue; let e = k; while (e + 1 < dagerTot && !kal.erArbeidsdag(dk(e + 1))) e++;
      const nv = Array.from({ length: e - k + 1 }, (_, q) => kal.fri.get(dk(k + q))); const a = nv.findIndex(Boolean); const b = a < 0 ? -1 : nv.length - 1 - [...nv].reverse().findIndex(Boolean);
      for (let q = 0; q < nv.length; q++) if (a < 0 || q < a || q > b) helgDager.push(k + q);
      if (a >= 0) friPerioder.push({ a: k + a, b: k + b, navn: [...new Set(nv.slice(a, b + 1).filter(Boolean))].join(", ") });
      k = e; } }
  // Maske som gjør stolpen gjennomsiktig der den går over fridager (x0 og w i samme skala som sk = piksler per dag)
  const splitt = (x0: number, w: number, sk: number, ekstra: { a: number; b: number }[] = []): string | undefined => { const kutt = [...friPerioder, ...ekstra].map((p) => [p.a * sk - x0, (p.b + 1) * sk - x0]).sort((x, y) => x[0] - y[0]).filter(([l, r]) => r > 0.5 && l < w - 0.5);
    if (!kutt.length) return undefined; let g = "linear-gradient(to right"; let pos = 0;
    for (const [l, r] of kutt) { const L = Math.max(0, l), R = Math.min(w, r); g += `, #000 ${pos}px, #000 ${L}px, transparent ${L}px, transparent ${R}px`; pos = R; }
    return `${g}, #000 ${pos}px, #000 ${w}px)`; };
  const dra = useRef<{ i: number; type: "flytt" | "lengde"; x0: number; dx: number } | null>(null); const [draDx, setDraDx] = useState<{ i: number; dx: number; type: string } | null>(null);
  function startDra(e: React.MouseEvent, i: number, type: "flytt" | "lengde") { if (!kan || ber[i].sammendrag) return; e.preventDefault(); e.stopPropagation(); dra.current = { i, type, x0: e.clientX, dx: 0 }; setMerket(i);
    const flytt = (ev: MouseEvent) => { if (!dra.current) return; dra.current.dx = ev.clientX - dra.current.x0; setDraDx({ i, dx: dra.current.dx, type }); };
    const slipp = () => { window.removeEventListener("mousemove", flytt); window.removeEventListener("mouseup", slipp); const d = dra.current; dra.current = null; setDraDx(null); if (!d) return; const dager = Math.round(d.dx / px); if (!dager) return;
      const b = ber[d.i]; if (d.type === "flytt") { const ny = new Date(fraIso(b.start).getTime() + dager * DAG); sett(d.i, { start: kal.dato(kal.til(iso(ny))) }); }
      else { const ny = new Date(fraIso(b.slutt).getTime() + dager * DAG); const v = kal.mellom(b.start, iso(ny)); sett(d.i, { varighet: Math.max(1, v) }); } };
    window.addEventListener("mousemove", flytt); window.addEventListener("mouseup", slipp); }

  async function skrivUt() {
    const { logo } = await hentLogoData(); // firmaets logo øverst til høyre
    const uker: { navn: string; n: number }[] = []; for (let d = new Date(startT); d <= sluttT; d = new Date(d.getTime() + 7 * DAG)) { const t = new Date(d); t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); const f = new Date(t.getFullYear(), 0, 4); const u = 1 + Math.round(((t.getTime() - f.getTime()) / DAG - 3 + ((f.getDay() + 6) % 7)) / 7); uker.push({ navn: `${u}`, n: 7 }); }
    const W = 1100, sk = W / dagerTot; const e = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    const friBak = friPerioder.map((p) => `<div style="position:absolute;left:${p.a * sk}px;width:${Math.max(1, (p.b - p.a + 1) * sk)}px;top:0;bottom:0;background:#e2e8f0"></div>`).join("");
    const rader = vist.aktiviteter.map((a, i) => { const b = ber[i]; const x0 = ((fraIso(b.start).getTime() - startT.getTime()) / DAG) * sk; const w = Math.max(b.milepael ? 0 : sk, ((fraIso(b.slutt).getTime() - fraIso(b.start).getTime()) / DAG + 1) * sk);
      const bar = b.milepael ? `<div style="position:absolute;left:${x0 - 5 + (b.vedDagslutt ? sk : 0)}px;top:5px;width:10px;height:10px;background:#0f172a;transform:rotate(45deg)"></div>` : b.sammendrag ? `<div style="position:absolute;left:${x0}px;top:6px;width:${w}px;height:6px;background:#0f172a"></div>` : `${(() => { const m = splitt(x0, w, sk); return m ? `<div style="position:absolute;left:${x0}px;top:8px;width:${w}px;border-top:2px dotted ${firmaFarge(a.firma)}"></div>` : ""; })()}<div style="position:absolute;left:${x0}px;top:3px;width:${w}px;height:13px;background:${firmaFarge(a.firma)};border:1px solid ${visKritisk && b.kritisk ? "#dc2626" : "#334155"}${(() => { const m = splitt(x0, w, sk); return m ? `;-webkit-mask-image:${m};mask-image:${m}` : ""; })()}"><div style="width:${a.ferdig || 0}%;height:100%;background:rgba(15,23,42,.35)"></div></div>`;
      return `<tr${b.sammendrag ? ' class="s"' : ""}><td>${i + 1}</td><td style="padding-left:${4 + a.niva * 12}px">${e(a.navn)}</td><td>${b.milepael ? "0" : b.ef - b.es + 1}d</td><td>${dTekst(b.start)}</td><td>${dTekst(b.slutt)}</td><td>${e(a.firma ?? "")}</td><td class="g"><div style="position:relative;height:19px;width:${W}px">${friBak}${bar}</div></td></tr>`; }).join("");
    const html = `<!doctype html><html><head><title>${e(filnavn())}</title><style>@page{size:A3 landscape;margin:0} body{font-family:Arial,sans-serif;margin:0;padding:10mm;-webkit-print-color-adjust:exact;print-color-adjust:exact;color:#0f172a}
      h1{font-size:24px;margin:0 0 4px} .i{font-size:13px;margin-bottom:8px} table{border-collapse:collapse;font-size:11px} td,th{border:1px solid #cbd5e1;padding:2px 4px;white-space:nowrap} th{background:#0f172a;color:#fff} tr.s td{font-weight:700;background:#f1f5f9} td.g{padding:0} tr{break-inside:avoid} thead{display:table-header-group}</style></head><body>
      <div style="float:right">${logoHtml(logo, "max-height:48px;max-width:220px")}</div><h1>${e(plan?.navn ?? "Fremdriftsplan")}</h1><div class="i">Prosjekt: <b>${e(`${liste?.prosjekt.nummer ? `${liste.prosjekt.nummer} ` : ""}${liste?.prosjekt.navn ?? ""}`)}</b> · ${visRev ? `Rev. ${visRev.nr}` : plan?.revisjon ? `Rev. ${plan.revisjon}` : "Arbeidsutgave"} · Skrevet ut ${new Date().toLocaleDateString("nb-NO")}</div>
      <table><thead><tr><th>#</th><th>Aktivitet</th><th>Varighet</th><th>Start</th><th>Slutt</th><th>Fag/firma</th><th><div style="display:flex;width:${W}px">${uker.map((u) => `<div style="width:${u.n * sk}px;border-left:1px solid #64748b;font-size:9px">${u.navn}</div>`).join("")}</div></th></tr></thead><tbody>${rader}</tbody></table></body></html>`;
    const f = document.createElement("iframe"); Object.assign(f.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" }); f.srcdoc = html;
    f.onload = () => setTimeout(() => { const g = document.title; document.title = filnavn(); f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => { document.title = g; }, 1500); setTimeout(() => f.remove(), 600_000); }, 300); document.body.appendChild(f);
  }

  async function eksporterMs() {
    if (!plan) return; setStatus("Lager MS Project-fila …"); const r = await api("/prosjekt-plan/mspdi", { method: "POST", headers: { "Content-Type": "application/xml" }, body: mspdi(vist, ber, plan.navn, plan.basis) });
    if (!r.ok) { const x = await j(r); setStatus(""); alert(x.feil || "Kunne ikke lage MS Project-fila"); return; }
    lastNed(`${filnavn()}.xml`, await r.text(), "application/xml"); setStatus("⬇ Lastet ned. I MS Project: Fil → Åpne, velg «Alle filer», og åpne fila som nytt prosjekt.");
  }
  async function lagreNa() {
    if (!plan || !kan || !endret) return; const r = await api(`/prosjekt-plan/${plan.id}`, { method: "PUT", body: JSON.stringify({ data, navn: plan.navn }) });
    if (r.ok) { setEndret(false); setStatus(`Lagret ${new Date().toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}`); } else setStatus("⚠ Kunne ikke lagre");
  }
  useMeny({
    lagre: kan && endret && lagreNa, revisjon: !!plan?.styrer && revisjon, eksporter: !!plan && eksporterMs, skrivUt: !!plan && skrivUt,
    angre: kan && angre.current.length > 0 && angreSteg, gjorOm: kan && gjorOm.current.length > 0 && gjorOmSteg,
  });
  if (!liste) return <div className="card" style={{ margin: 0 }}>{feil || "Henter …"}</div>;
  const knapp: CSSProperties = { fontSize: 12, padding: "4px 8px" };
  const celle: CSSProperties = { height: RAD, boxSizing: "border-box", borderBottom: "1px solid var(--border)", padding: "0 4px", display: "flex", alignItems: "center", fontSize: 12, overflow: "hidden", whiteSpace: "nowrap" };
  const inp: CSSProperties = { width: "100%", fontSize: 12, padding: "2px 4px", border: "1px solid transparent", background: "transparent", minWidth: 0 };
  const ressById = new Map((vist.ressurser ?? []).map((q) => [q.uid, q]));
  const tildeltFolk = (a: PlanAkt) => (a.tildelinger ?? []).filter((t) => ressById.get(t.ressurs)?.type === "arbeid").reduce((n, t) => n + t.enheter / 100, 0); // personer tildelt (100 % = 1)
  const resTekst = (a: PlanAkt) => (a.tildelinger ?? []).map((t) => `${ressById.get(t.ressurs)?.navn ?? "?"}${t.enheter !== 100 ? `[${t.enheter}%]` : ""}`).join(", ");
  const KOL: { k: string; navn: string; w: string }[] = [{ k: "modus", navn: "Modus", w: "48px" }, { k: "wbs", navn: "WBS", w: "54px" }, { k: "varighet", navn: "Varighet", w: "58px" }, { k: "start", navn: "Start", w: "100px" }, { k: "slutt", navn: "Slutt", w: "100px" },
    { k: "forgjengere", navn: "Forgjengere", w: "90px" }, { k: "ferdig", navn: "%", w: "58px" }, { k: "firma", navn: "Fag/firma", w: "110px" }, { k: "ressurser", navn: "Ressurser", w: "120px" }, { k: "timer", navn: "Timer", w: "60px" }, { k: "mannskap", navn: "Mannskap", w: "70px" },
    { k: "kostnad", navn: "Kostnad", w: "84px" }, { k: "slakk", navn: "Slakk", w: "48px" }, { k: "frislakk", navn: "Fri slakk", w: "58px" }, { k: "avvik", navn: "Avvik", w: "52px" }, { k: "frist", navn: "Frist", w: "84px" }, { k: "begrensning", navn: "Begrensning", w: "110px" }, { k: "notat", navn: "Notat", w: "140px" },
    { k: "etterfolgere", navn: "Etterfølgere", w: "90px" }, { k: "basisStart", navn: "Basis start", w: "84px" }, { k: "basisSlutt", navn: "Basis slutt", w: "84px" }, { k: "faktiskStart", navn: "Faktisk start", w: "104px" }, { k: "faktiskSlutt", navn: "Faktisk slutt", w: "104px" },
    { k: "gjenstaende", navn: "Gjenst. varighet", w: "70px" }, { k: "kritisk", navn: "Kritisk", w: "52px" }];
  // Kostnader i planen: «Bare prosjektledelsen» (standard), «Alle» eller «Av» – de andre får ikke kostnadene fra serveren heller
  const kostSynlig = plan?.styrer ? (vist.kostnader ?? "ledelse") !== "av" : vist.kostnader === "alle";
  const harKalkyle = vist.aktiviteter.some((a) => a.kalkyle); // planer fra kalkylen viser mannskap-kolonnen av seg selv
  const KOLALLE = [...KOL.filter((c) => kostSynlig || c.k !== "kostnad"), ...(vist.felter ?? []).map((f) => ({ k: `egne:${f.key}`, navn: f.navn, w: "120px" }))]; const valgteKol = KOLALLE.filter((c) => kol[c.k] ?? (c.k.startsWith("egne:") || c.k === "modus" || (c.k === "mannskap" && harKalkyle))); const kolonner = `${kolW["#"] ? `${kolW["#"]}px` : "34px"} ${kolW.navn ? `${kolW.navn}px` : "minmax(200px,1fr)"} ${valgteKol.map((c) => (kolW[c.k] ? `${kolW[c.k]}px` : c.w)).join(" ")}`;
  const settKol = (k: string, v: boolean) => { const n = { ...kol, [k]: v }; setKol(n); localStorage.setItem("mtn_plan_kolonner", JSON.stringify(n)); };
  // Etterfølgere (som i MS Project): radnumrene som har denne som forgjenger
  const etterfolgere = new Map<number, string[]>(); vist.aktiviteter.forEach((a, j) => { for (const f of a.forgjengere ?? []) { const l = etterfolgere.get(f.uid) ?? []; l.push(`${j + 1}${f.type && f.type !== "FS" ? ({ SS: "SS", FF: "AA", SF: "SA" } as Record<string, string>)[f.type] ?? "" : ""}`); etterfolgere.set(f.uid, l); } });
  const settModusFor = (idx: number[], m: boolean) => { const v = new Set(idx); endre((d) => ({ ...d, aktiviteter: d.aktiviteter.map((a, k) => (v.has(k) && !erSum(d, k) ? { ...a, manuell: m, manuellStart: m ? (ber[k]?.start ?? a.start ?? null) : null, manuellSlutt: null } : a)) })); };
  const avvik = (i: number) => { const bs = plan?.basis?.[vist.aktiviteter[i].uid]; if (!bs) return null; return kal.mellom(bs.e, ber[i].slutt) - 1; };
  const q = sok.trim().toLowerCase();
  const passer = (i: number) => { const a = vist.aktiviteter[i], b = ber[i];
    if (q && ![a.navn, a.firma, a.notat, b.wbs].some((x) => String(x ?? "").toLowerCase().includes(q))) return false;
    if (filter === "kritiske") return b.kritisk; if (filter === "milepaeler") return b.milepael; if (filter === "ikkeferdig") return !b.sammendrag && (a.ferdig || 0) < 100;
    if (filter === "forsinket") { const v = avvik(i); return v !== null && v > 0; } if (filter === "konflikt") return !!b.konflikt; if (filter.startsWith("firma:")) return (a.firma ?? "") === filter.slice(6); return true; };
  const uthevet = new Set(uthev && (filter !== "alle" || q) ? vist.aktiviteter.map((_, i) => i).filter((i) => !ber[i].sammendrag && passer(i)) : []);
  const synlige0 = vist.aktiviteter.map((_, i) => i).filter((i) => { if ((filter === "alle" && !q) || uthev) return true; if (ber[i].sammendrag) return barnAv(vist.aktiviteter, i).some((k) => !ber[k].sammendrag && passer(k)) || passer(i); return passer(i); });
  const synlige = sortering.k === "ingen" ? synlige0 : sorter(synlige0, vist.aktiviteter, ber, sortering.k, sortering.synk);
  const radAv = new Map(synlige.map((i, k) => [i, k]));
  const kr = (n: number) => n ? `${Math.round(n).toLocaleString("nb-NO")} kr` : "";
  const iDag = iso(new Date());
  return <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
    <div className="card" style={{ margin: 0, padding: 0, overflow: "visible" }}>
      {/* Tittel, plan og hurtigverktøylinje */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>
        <b style={{ fontSize: 15 }}>📐 Planlegger</b>
        {liste.planer.length > 0 && <select value={fvValgt || (valgt ?? "")} onChange={(e) => { const v = e.target.value; if (v.startsWith("fv:")) { velgFilVersjon(v.slice(3)); return; } if (v === valgt) { setVisRev(null); setFvValgt(""); return; } if (okt && !confirm("Du er midt i en redigering. Bytte plan likevel? Endringene er lagret, og økten kan avsluttes senere.")) return; setFvValgt(""); setValgt(v); }} style={{ width: "auto" }}>{liste.planer.map((p) => <option key={p.id} value={p.id}>{p.navn}{p.revisjon ? ` (Rev. ${p.revisjon})` : ""}{p.id === valgt && kildeVer.length ? " – siste versjon" : ""}</option>)}
          {plan?.kildeSti && kildeVer.length > 0 && <optgroup label="Eldre versjoner av fila (bare lesing)">{kildeVer.map((v, i) => <option key={v.id} value={`fv:${v.id}`}>{plan.navn} – {v.versjon ? `v${v.versjon}` : `eldre ${i + 1}`} · {new Date(v.opprettet).toLocaleDateString("nb-NO")}{v.endring ? ` · ${v.endring}` : ""}</option>)}</optgroup>}</select>}
        {plan && <span style={{ display: "flex", gap: 6, alignItems: "center", marginLeft: "auto", flexWrap: "wrap" }}>
          {plan.styrer && !visRev && (okt ? <button style={{ ...knapp, background: "#dc2626", borderColor: "#dc2626" }} onClick={() => setAvslutt(true)}>⏏ Avslutt redigering</button> : <button style={knapp} onClick={startOkt}>✏️ Start redigering</button>)}
          {kan && <><button className="secondary" style={knapp} disabled={!angre.current.length} onClick={angreSteg} title="Angre (Ctrl+Z)">↶</button><button className="secondary" style={knapp} disabled={!gjorOm.current.length} onClick={gjorOmSteg} title="Gjør om (Ctrl+Y)">↷</button></>}
          <span style={{ fontSize: 12, color: "var(--text-muted)", minWidth: 80 }}>{okt ? `Redigerer siden ${new Date(okt.tid).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })} · ${status || "lagres automatisk"}` : visRev ? `Viser ${visRev.tekst ? visRev.tekst : visRev.nr === -1 ? "versjon fra loggen" : `Rev. ${visRev.nr}`}` : plan.styrer ? "Bare lesing – trykk «Start redigering»" : "Bare lesing"}</span>
        </span>}
      </div>
      {/* Faner */}
      <div style={{ display: "flex", gap: 2, padding: "0 6px", background: "rgba(15,23,42,0.03)", borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
        {([["fil", "Fil"], ["oppgave", "Oppgave"], ["ressurs", "Ressurs"], ["rapport", "Rapport"], ["prosjekt", "Prosjekt"], ["visning", "Visning"], ["format", "Format"]] as const).map(([k, n]) =>
          <button key={k} onClick={() => setFane(k)} style={{ fontSize: 13, padding: "6px 14px", border: "none", borderBottom: fane === k ? "3px solid #2563eb" : "3px solid transparent", background: "transparent", color: fane === k ? "#2563eb" : "var(--text)", fontWeight: fane === k ? 700 : 500, borderRadius: 0, cursor: "pointer" }}>{n}</button>)}
      </div>
      {/* Kommandoer */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "stretch", padding: "4px 0", minHeight: 58 }}>
        {fane === "fil" && <>
          <Gruppe navn="Ny">{liste.styrer && <button className="secondary" style={knapp} onClick={apneNy}>＋ Ny plan</button>}{plan?.kildeSti && plan.styrer && <button className="secondary" style={knapp} onClick={() => hentPaNytt()} title={plan.kildeSti}>⟳ Hent fra fila på nytt …</button>}{plan?.styrer && <button className="secondary" style={knapp} onClick={nyVersjon} title="Oppdater denne planen fra en ny versjon av fremdriftsfila i Prosjektfiler – planen beholdes som den som vises">⇪ Ny versjon fra fil …</button>}
          {versjonsFiler && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 960, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setVersjonsFiler(null)}>
            <div className="card" style={{ width: "min(560px, 94vw)", maxHeight: "80vh", overflow: "auto", margin: 0, display: "grid", gap: 8 }} onClick={(e) => e.stopPropagation()}>
              <b style={{ fontSize: 16 }}>⇪ Ny versjon fra fil – {plan?.navn}</b>
              <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Velg den nye fremdriftsfila. Planen oppdateres fra den (slik den er nå lagres først i versjonsloggen), og fila blir planens kilde – planen er fortsatt den som vises.</span>
              {!versjonsFiler.length ? <span>Ingen fremdriftsfiler i Prosjektfiler. Last opp den nye versjonen dit først.</span> : versjonsFiler.map((f) => <button key={f.sti} className="secondary" style={{ textAlign: "left", display: "flex", gap: 8, justifyContent: "space-between" }} onClick={() => { setVersjonsFiler(null); hentPaNytt(f.sti); }}>
                <span>{f.sti}{f.sti === plan?.kildeSti ? " (nå)" : ""}</span><span style={{ color: "var(--text-muted)", fontSize: 12 }}>{f.endret ? new Date(f.endret).toLocaleString("nb-NO") : ""}</span></button>)}
              <div><button className="secondary" onClick={() => setVersjonsFiler(null)}>Avbryt</button></div></div></div>}</Gruppe>
          {plan && <Gruppe navn="Lagre">{plan.styrer && <button className="secondary" style={knapp} onClick={revisjon}>📌 Lagre som revisjon</button>}{revisjoner.length > 0 && <select value="" onChange={(e) => visRevisjon(e.target.value)} style={{ width: "auto", fontSize: 12 }}><option value="">{visRev ? "Viser revisjon" : "Revisjoner …"}</option>{visRev && <option value="">← Tilbake til gjeldende</option>}{revisjoner.map((r) => <option key={r.id} value={r.id}>Rev. {r.nr} – {new Date(r.laget).toLocaleDateString("nb-NO")}{r.lagetAv ? ` (${r.lagetAv})` : ""}{r.kommentar ? ` – ${r.kommentar}` : ""}</option>)}</select>}<button className="secondary" style={knapp} onClick={apneLogg}>🕘 Versjonslogg</button></Gruppe>}
          {plan && <Gruppe navn="Eksporter og skriv ut"><button className="secondary" style={knapp} onClick={eksporterMs} title="MS Project XML – i MS Project: Fil → Åpne, velg «Alle filer» og åpne som nytt prosjekt. Kan lagres som .mpp">⬇ MS Project</button><button className="secondary" style={knapp} onClick={eksporterExcel} title="Tabellen slik den vises (filter og sortering) som regneark – åpnes i Excel">⬇ Excel</button><button className="secondary" style={knapp} onClick={skrivUt}>🖨 Skriv ut (A3)</button></Gruppe>}
          {plan && plan.styrer && forprosjekt && <Gruppe navn="Forprosjekt"><button style={knapp} onClick={async () => { const r = await api("/prosjekter"); const l: any[] = r.ok ? await r.json() : [];
            const p = l.filter((x) => !x.erMal && x.status === "aktiv" && x.kanStyre !== false).map((x) => ({ id: x.id, navn: x.navn, nummer: x.nummer ?? null }));
            if (!p.length) { alert("Fant ingen aktive prosjekter du styrer. Opprett prosjektet under Prosjekter først."); return; } setKopier({ l: p, valgt: p[0].id, navn: plan.navn }); }}>📤 Kopier til prosjekt</button></Gruppe>}
          {plan && plan.styrer && <Gruppe navn="Plan"><button className="secondary" style={{ ...knapp, color: "#dc2626" }} onClick={slettPlan}>🗑 Slett plan</button></Gruppe>}
        </>}
        {fane === "oppgave" && plan && <>
          <Gruppe navn="Planlegg">{[0, 25, 50, 75, 100].map((v) => <button key={v} className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => merkProsent(v)} title={`Merk ${v} % fullført`}>{v}%</button>)}
            <button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={kobleValgte} title="Koble valgte aktiviteter (Ctrl/Shift-klikk for flere)">🔗 Koble</button><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={fjernKobling} title="Fjern koblinger">⛓ Fjern kobling</button>
            <button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => innrykk(-1)} title="Utrykk">⇤</button><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => innrykk(1)} title="Innrykk">⇥</button>
            <button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => settValgte((a) => ({ inaktiv: !a.inaktiv }))} title="Inaktiver / aktiver">⊘ Inaktiver</button></Gruppe>
          <Gruppe navn="Utklipp"><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => kopierValgte(true)} title="Klipp ut (Ctrl+X)">✂ Klipp ut</button><button className="secondary" style={knapp} disabled={merket === null} onClick={() => kopierValgte(false)} title="Kopier med underaktiviteter og koblingene mellom dem (Ctrl+C) – kan limes inn i en annen plan">⧉ Kopier</button><button className="secondary" style={knapp} disabled={!kan || !harUtklipp} onClick={limInnHer} title="Lim inn under valgt aktivitet (Ctrl+V)">📋 Lim inn</button></Gruppe>
          <Gruppe navn="Oppgaver"><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => flytt(-1)} title="Flytt opp">↑</button><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={() => flytt(1)} title="Flytt ned">↓</button>
            <button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={dupliser}>⧉ Dupliser</button><button className="secondary" style={{ ...knapp, color: "#dc2626" }} disabled={!kan || merket === null} onClick={slett}>🗑 Slett</button></Gruppe>
          <Gruppe navn="Sett inn"><button style={knapp} disabled={!kan} onClick={() => nyRad(false)}>＋ Aktivitet</button><button className="secondary" style={knapp} disabled={!kan || merket === null} onClick={settInnSammendrag} title="Lag et sammendrag over valgte aktiviteter">▤ Sammendrag</button><button className="secondary" style={knapp} disabled={!kan} onClick={() => nyRad(true)}>◆ Milepæl</button><button className="secondary" style={knapp} disabled={!kan} onClick={() => setGjentakApen(true)} title="Aktivitet som gjentas (byggemøte hver uke …)">🔁 Gjentakende</button></Gruppe>
          <Gruppe navn="Egenskaper"><button className="secondary" style={knapp} disabled={merket === null} onClick={infoValgte} title="Shift+F2">ℹ Informasjon</button>{utvalg.length > 1 && <button className="secondary" style={knapp} disabled={!kan} onClick={() => setFlereApen(true)} title="Endre varighet, fag, %, begrensning, frist … på alle valgte samtidig">{`✎ Endre ${utvalg.length} valgte`}</button>}</Gruppe>
          <Gruppe navn="Redigering"><button className="secondary" style={knapp} disabled={merket === null} onClick={() => rullTil(merket)}>➜ Rull til aktivitet</button></Gruppe>
        </>}
        {fane === "ressurs" && plan && <>
          <Gruppe navn="Visning"><button className={visning === "gantt" ? undefined : "secondary"} style={knapp} title="Tilbake til planleggeren (tabell og Gantt)" onClick={() => setVisning("gantt")}>📊 Gantt</button><button className={visning === "ressurser" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "ressurser" ? "gantt" : "ressurser")}>👷 Ressursark og ressursbruk</button><button className={visning === "samtidighet" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "samtidighet" ? "gantt" : "samtidighet")}>👥 Samtidighet</button><button className={visning === "team" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "team" ? "gantt" : "team")} title="Teamplanlegger: én rad per person – dra aktiviteter mellom folk">🧑‍🤝‍🧑 Teamplanlegger</button><button className={visning === "ressursbruk" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "ressursbruk" ? "gantt" : "ressursbruk")} title="Timer per dag/uke/måned per ressurs">⏱ Ressursbruk</button></Gruppe>
          <Gruppe navn="Utjevning">{(() => { const harUtj = vist.aktiviteter.some((a) => a.utjevning); return <>
            <button className="secondary" style={knapp} disabled={!kan} title={vist.kalenderTid ? "Skyv aktiviteter som overbelaster en ressurs (over maks enheter) etter hverandre – minst slakk først" : "Ressursutjevning regner i timer: slå på «Planlegg i timer» under Prosjekt først"} onClick={() => {
              if (!vist.kalenderTid) { alert("Ressursutjevning regner i timer. Slå på «🕐 Planlegg i timer» under Prosjekt først."); return; }
              const u = utjevn({ prosjektStart: vist.prosjektStart, prosjektStartTid: vist.prosjektStartTid, dagMin: vist.dagMin, kalender: vist.kalenderTid, kalendere: vist.kalendere, ressurser: vist.ressurser, aktiviteter: vist.aktiviteter as any });
              const n = Object.keys(u).length; if (!n) { alert("Ingen ressurser er overbelastet – ingenting å utjevne."); return; }
              endre((x) => ({ ...x, aktiviteter: x.aktiviteter.map((a) => ({ ...a, utjevning: u[a.uid] ?? null })) })); alert(`${n} aktiviteter er skjøvet for å unngå overbelastning. «Fjern utjevning» setter dem tilbake.`); }}>⚖ Utjevn ressurser</button>
            {harUtj && <button className="secondary" style={knapp} disabled={!kan} onClick={() => endre((x) => ({ ...x, aktiviteter: x.aktiviteter.map((a) => ({ ...a, utjevning: null })) }))}>Fjern utjevning</button>}</>; })()}</Gruppe>
          <Gruppe navn="Tildelinger"><button className="secondary" style={knapp} disabled={merket === null} onClick={() => setDetalj(merket)} title="Tildel ressurser til valgt aktivitet">👤 Tildel ressurser</button>
            <button className="secondary" style={knapp} disabled={!kan} onClick={() => { endre((x) => { const u = x.nesteRessurs ?? (Math.max(0, ...(x.ressurser ?? []).map((q) => q.uid)) + 1); return { ...x, ressurser: [...(x.ressurser ?? []), { uid: u, navn: "Ny ressurs", type: "arbeid", maks: 100, sats: 0 }], nesteRessurs: u + 1 }; }); setVisning("ressurser"); }}>＋ Legg til ressurs</button></Gruppe>
        </>}
        {fane === "rapport" && plan && <Gruppe navn="Rapporter">{([["oversikt", "📋 Prosjektoversikt"], ["kommende", "⏭ Kommende aktiviteter"], ["forsinket", "⏰ Forsinkede"], ["kritiske", "🔴 Kritiske"], ["ressurser", "👷 Ressursoversikt"], ["kostnad", "💰 Kostnadsoversikt"], ...MSP_RAPPORTER] as [string, string][]).filter(([k]) => kostSynlig || (k !== "kostnad" && !MSP_KOST.has(k))).map(([k, n]) =>
          <button key={k} className={visning === "rapport" && rapport === k ? undefined : "secondary"} style={knapp} onClick={() => { setRapport(k); setVisning("rapport"); }}>{n}</button>)}</Gruppe>}
        {fane === "prosjekt" && plan && <>
          <Gruppe navn="Egenskaper"><button className="secondary" style={knapp} onClick={() => setProsjektInfo(!prosjektInfo)}>🗂 Prosjektinformasjon</button><button className="secondary" style={knapp} onClick={() => setInnstillinger(!innstillinger)}>🗓 Endre arbeidstid</button>
            {!vist.kalenderTid && <button className="secondary" style={knapp} disabled={!kan} title="Regn planen i timer langs arbeidstiden, med klokkeslett, fri slakk og ressursutjevning" onClick={() => {
              if (!confirm("Planlegge i timer? Varighetene beholdes (én dag = timer per dag i planen), og arbeidstiden og unntakene fra «🗓 Endre arbeidstid» brukes, med norske helligdager.")) return;
              const y = Number(vist.prosjektStart.slice(0, 4)); endre((x) => { const uke = x.arbeidsuke ?? standardUke(x.timerPerDag || 7.5); const f0 = [1, 2, 3, 4, 5, 6, 0].map((k) => uke[k] ?? []).find((l) => l.length)?.[0]?.[0] ?? 420;
                return { ...x, kalenderTid: { uid: 0, navn: "Standard", uker: uke, unntak: tidUnntak(x, y - 1, y + 10) }, kalendere: [], dagMin: Math.round((x.timerPerDag || 7.5) * 60), prosjektStartTid: `${x.prosjektStart}T${String(Math.floor(f0 / 60)).padStart(2, "0")}:${String(f0 % 60).padStart(2, "0")}:00` }; }); }}>🕐 Planlegg i timer</button>}
            {plan.styrer && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }} title="Hvem som ser kostnadene i planen (kolonne, sum og kostnadsrapport). De som ikke skal se dem, får dem heller ikke fra serveren.">💰 Kostnader
              <select value={vist.kostnader ?? "ledelse"} disabled={!kan} onChange={(e) => endre((x) => ({ ...x, kostnader: e.target.value as "av" | "ledelse" | "alle" }))} style={{ width: "auto", padding: "2px 6px", fontSize: 12 }}>
                <option value="ledelse">Bare prosjektledelsen</option><option value="alle">Alle som ser planen</option><option value="av">Av (skjult for alle)</option></select></label>}
            {vist.kalenderTid && <span style={{ fontSize: 12, color: "var(--text-muted)", alignSelf: "center" }} title={`Kalender «${vist.kalenderTid.navn}» · én dag = ${((vist.dagMin ?? 480) / 60).toString().replace(".", ",")} t`}>🕐 Planlegges i timer</span>}
            <button className="secondary" style={knapp} onClick={() => { setFane("format"); setVisKol(true); }}>🏷 Egne felt og kolonner</button></Gruppe>
          <Gruppe navn="Status"><button className="secondary" style={knapp} disabled={!kan} onClick={() => setStatusApen(true)} title="Statusdato, fremdriftslinje og «Oppdater prosjekt» (% fullført etter planen fram til statusdatoen)">{statusdato ? `📍 Statusdato ${dTekst(statusdato)}` : "📍 Statusdato …"}</button>{statusdato && kan && <button className="secondary" style={knapp} onClick={() => endre((d) => ({ ...d, statusdato: null }))} title="Fjern statusdatoen og fremdriftslinjen">✕</button>}</Gruppe>
          <Gruppe navn="MS Project"><button className="secondary" style={knapp} onClick={() => setBasisApen(true)} title="Basisplan 0–10 (som i MS Project)">📌 Basisplaner</button>{kan && <button className="secondary" style={knapp} onClick={() => setDelApen(true)} title="Sett inn en annen plan i prosjektet som egen gren">🧩 Delprosjekter</button>}</Gruppe>
          <Gruppe navn="Planlegg">{plan.styrer && <button className="secondary" style={knapp} onClick={settBasis}>📏 {plan.basis ? "Ny basisplan" : "Sett basisplan"}</button>}{plan.styrer && plan.basis && <button className="secondary" style={knapp} onClick={async () => { if (!confirm("Fjerne basisplanen?")) return; const r = await api(`/prosjekt-plan/${plan.id}/basis`, { method: "POST", body: JSON.stringify({ basis: null }) }); if (r.ok) setPlan({ ...plan, basis: null }); }}>Fjern basisplan</button>}</Gruppe>
        </>}
        {fane === "visning" && plan && <>
          <Gruppe navn="Oppgavevisninger">{([["gantt", "📊 Gantt"], ["sporing", "🛤 Sporings-Gantt"], ["nettverk", "🕸 Nettverksdiagram"], ["tidslinje", "➖ Tidslinje"], ["kalender", "📅 Kalender"], ["oppgavebruk", "📋 Oppgavebruk"], ["gruppert", "🗂 Gruppert"]] as const).map(([k, n]) => <button key={k} className={visning === k ? undefined : "secondary"} style={knapp} onClick={() => setVisning(k)}>{n}</button>)}</Gruppe>
          <Gruppe navn="Ressursvisninger"><button className={visning === "ressurser" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "ressurser" ? "gantt" : "ressurser")}>👷 Ressurser</button><button className={visning === "rapport" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "rapport" ? "gantt" : "rapport")}>📋 Rapport</button><button className={visning === "samtidighet" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "samtidighet" ? "gantt" : "samtidighet")}>👥 Samtidighet</button><button className={visning === "team" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "team" ? "gantt" : "team")} title="Teamplanlegger: én rad per person – dra aktiviteter mellom folk">🧑‍🤝‍🧑 Teamplanlegger</button><button className={visning === "ressursbruk" ? undefined : "secondary"} style={knapp} onClick={() => setVisning(visning === "ressursbruk" ? "gantt" : "ressursbruk")} title="Timer per dag/uke/måned per ressurs">⏱ Ressursbruk</button></Gruppe>
          <Gruppe navn="Sorter"><select value={sortering.k} onChange={(e) => { setSortering({ ...sortering, k: e.target.value as SortNokkel }); setVisning("gantt"); }} style={{ width: "auto", fontSize: 12 }} title="Sorterer bare visningen – rekkefølgen i planen endres ikke. Sammendragene skjules mens det er sortert.">{SORTERINGER.map(([k, t]) => <option key={k} value={k}>{k === "ingen" ? t : `Etter ${t.toLowerCase()}`}</option>)}</select>
            {sortering.k !== "ingen" && <button className="secondary" style={knapp} onClick={() => setSortering({ ...sortering, synk: !sortering.synk })} title="Stigende / synkende">{sortering.synk ? "↓ Synkende" : "↑ Stigende"}</button>}</Gruppe>
          <Gruppe navn="Zoom"><button className="secondary" style={knapp} title="Zoom ut (Ctrl + musehjul, eller musehjul over tidsaksen)" onClick={() => { setVisning("gantt"); zoomTil(px / 1.25); }}>－</button><button className="secondary" style={knapp} title="Zoom inn (Ctrl + musehjul, eller musehjul over tidsaksen)" onClick={() => { setVisning("gantt"); zoomTil(px * 1.25); }}>＋</button>{[...ZOOM.map(([n]) => n), "Hele prosjektet"].map((n, i) => <button key={n} className={zoom === i && pxEgen == null ? undefined : "secondary"} style={knapp} onClick={() => { setZoom(i); setPxEgen(null); setVisning("gantt"); }}>{n}</button>)}<button className="secondary" style={knapp} onClick={() => { setVisning("gantt"); setTimeout(rullIdag, 50); }}>📍 I dag</button></Gruppe>
        </>}
        {fane === "format" && plan && <>
          <Gruppe navn="Kolonner"><span style={{ position: "relative" }}><button className="secondary" style={knapp} onClick={() => setVisKol(!visKol)}>☰ Velg kolonner</button>
            {visKol && <div style={{ position: "absolute", left: 0, top: "110%", zIndex: 30, background: "var(--card-bg, #fff)", border: "1px solid var(--border)", borderRadius: 8, padding: 10, display: "grid", gap: 4, boxShadow: "0 8px 24px rgba(0,0,0,0.15)", minWidth: 200, maxHeight: 360, overflowY: "auto" }}>
              {KOLALLE.map((c) => <label key={c.k} style={{ display: "flex", gap: 6, fontSize: 13, alignItems: "center" }}><input type="checkbox" checked={kol[c.k] ?? (c.k.startsWith("egne:") || (c.k === "mannskap" && harKalkyle))} onChange={(e) => settKol(c.k, e.target.checked)} style={{ width: "auto" }} />{c.k.startsWith("egne:") ? `🏷 ${c.navn}` : c.navn}</label>)}</div>}</span></Gruppe>
          <Gruppe navn="Stolper"><label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={visKritisk} onChange={(e) => setVisKritisk(e.target.checked)} style={{ width: "auto" }} />Kritiske aktiviteter</label>
            <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={visSlakk} onChange={(e) => setVisSlakk(e.target.checked)} style={{ width: "auto" }} />Slakk</label>
            {plan.basis && <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={visBasis} onChange={(e) => setVisBasis(e.target.checked)} style={{ width: "auto" }} />Basisplan</label>}
            <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={visPiler} onChange={(e) => setVisPiler(e.target.checked)} style={{ width: "auto" }} />Piler</label></Gruppe>
          <Gruppe navn="Tekst på stolpene"><select value={stolpeTekst} onChange={(e) => setStolpeTekst(e.target.value as "firma" | "navn" | "ingen")} style={{ width: "auto", fontSize: 12 }}><option value="firma">Fag/firma</option><option value="navn">Aktivitetsnavn</option><option value="ingen">Ingen</option></select></Gruppe>
        </>}
        {!plan && fane !== "fil" && <div style={{ padding: "8px 12px", fontSize: 13, color: "var(--text-muted)" }}>Velg eller lag en plan under «Fil».</div>}
      </div>
    </div>
    {uavsluttet && okt && <div style={{ background: "#fef3c7", color: "#92400e", borderRadius: 8, padding: "8px 12px", fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>Du har en redigering som ikke ble avsluttet (startet {new Date(okt.tid).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}). Endringene er lagret.
      <button style={knapp} onClick={() => setUavsluttet(false)}>Fortsett å redigere</button><button className="secondary" style={knapp} onClick={avsluttLagre}>💾 Behold endringene</button><button className="secondary" style={{ ...knapp, color: "#dc2626" }} onClick={avsluttForkast}>🗑 Forkast endringene</button></div>}
    {avslutt && <div onClick={() => setAvslutt(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(480px, 100%)", display: "grid", gap: 10 }}>
        <b style={{ fontSize: 16 }}>Avslutte redigeringen?</b>
        <span style={{ fontSize: 13 }}>Vil du beholde endringene du har gjort siden {okt ? new Date(okt.tid).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }) : ""}, eller forkaste dem?</span>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={somRevisjon} onChange={(e) => setSomRevisjon(e.target.checked)} style={{ width: "auto" }} /> Lagre også som ny revisjon (Rev. {(plan?.revisjon ?? 0) + 1})</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button onClick={avsluttLagre}>💾 Lagre endringene</button><button className="secondary" style={{ color: "#dc2626" }} onClick={avsluttForkast}>🗑 Forkast endringene</button><button className="secondary" onClick={() => setAvslutt(false)}>Fortsett å redigere</button></div>
      </div></div>}
    {valgDialog && <ValgVindu modus={valgDialog.modus} sti={valgDialog.sti} felter={valgDialog.felter} laster={laster} ok={utforValg} lukk={() => setValgDialog(null)} />}
    {feil && <div style={{ color: "#dc2626", fontSize: 13 }}>{feil}</div>}
    {ny && <div className="card" style={{ margin: 0, display: "grid", gap: 8, maxWidth: 520 }}>
      <b>Ny plan</b>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Navn<input value={ny.navn} onChange={(e) => setNy({ ...ny, navn: e.target.value })} /></label>
      <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Start fra<select value={ny.kilde} onChange={(e) => setNy({ ...ny, kilde: e.target.value })}><option value="">Tom plan (bygg fra bunnen)</option><option value="fil">Last opp prosjektfil (.mpp, .xml, .mpx, .xer)</option>{kilder.map((k) => <option key={k.id} value={k.id}>Importer innlest plan: {k.navn}</option>)}</select></label>
      {ny.kilde === "fil" && <input type="file" accept=".mpp,.mpt,.mpx,.xml,.xer,.pmxml,.pp" onChange={(e) => setFil(e.target.files?.[0] ?? null)} />}
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>En prosjektfil (MS Project .mpp/.xml/.mpx, Primavera .xer) tas inn med aktiviteter, avhengigheter, begrensninger, frister, ressurser, kalender og basisplan. «Innlest plan» bruker en plan som allerede ligger under Fremdriftsplaner (filer).</span>
      {ny.kilde !== "fil" && <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: "auto" }} checked={ny.medRessurser !== false} onChange={(e) => setNy({ ...ny, medRessurser: e.target.checked })} /> Hent firmaets ressursliste (personer og firma) inn i planen</label>}
      <div style={{ display: "flex", gap: 8 }}><button onClick={lagNy} disabled={laster}>{laster ? "Leser fila …" : "Lag plan"}</button><button className="secondary" onClick={() => setNy(null)}>Avbryt</button></div>
    </div>}
    {!plan ? (!ny && <div className="card" style={{ margin: 0 }}>{liste.planer.length ? "Henter …" : liste.styrer ? <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}><span>Ingen plan ennå. Lag en fra bunnen, fra en mal eller ved å importere en MS Project-plan.</span><button onClick={apneNy}>＋ Ny plan</button></div> : "Prosjektledelsen har ikke laget noen plan ennå."}</div>) : <>
      {visRev && <div style={{ background: "#fef3c7", color: "#92400e", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}>Viser {visRev.tekst ?? `Rev. ${visRev.nr}`} (bare lesing). <button className="secondary" style={knapp} onClick={() => { setVisRev(null); setFvValgt(""); }}>Tilbake til gjeldende</button></div>}
      {planFeil && <div style={{ background: "#fee2e2", color: "#b91c1c", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}>⚠ {planFeil}</div>}
      {prosjektInfo && <div className="card" style={{ margin: 0, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <b style={{ width: "100%" }}>🗂 Prosjektinformasjon</b>
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Plannavn<input value={plan.navn} disabled={!kan} onChange={(e) => { setPlan({ ...plan, navn: e.target.value }); setEndret(true); }} /></label>
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Prosjektstart<input type="date" value={vist.prosjektStart} disabled={!kan} onChange={(e) => e.target.value && endre((d) => ({ ...d, prosjektStart: e.target.value }))} /></label>
        <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Arbeidstimer per dag<input type="number" min={1} max={24} value={vist.timerPerDag || 8} disabled={!kan} onChange={(e) => endre((d) => ({ ...d, timerPerDag: Math.min(24, Math.max(1, Number(e.target.value) || 8)) }))} /></label>
        {plan.kildeSti && plan.kildeEndret && new Date(plan.kildeEndret).getTime() > new Date(String((data as any).kildeHentet ?? plan.endret)).getTime() + 1000 && <span style={{ fontSize: 13, background: "rgba(245,158,11,.16)", borderRadius: 8, padding: "4px 10px", display: "inline-flex", gap: 8, alignItems: "center" }}>
          📄 Fila {plan.kildeSti.split("/").pop()} er endret {new Date(plan.kildeEndret).toLocaleString("nb-NO", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })} – nyere enn planen.
          {plan.styrer ? <button style={{ padding: "2px 10px" }} onClick={() => hentPaNytt(plan.kildeSti)}>⟳ Hent den nye versjonen</button> : <span style={{ color: "var(--text-muted)" }}>Den som styrer planen, kan hente den.</span>}</span>}
        <span style={{ fontSize: 13 }}>Slutt: <b>{ber.length ? dTekst(ber.reduce((m, b) => (b.slutt > m ? b.slutt : m), ber[0].slutt)) : "–"}</b> · {vist.aktiviteter.length} aktiviteter{plan.kildeSti ? ` · laget fra ${plan.kildeSti}` : ""}</span>
      </div>}
      {innstillinger && <PlanArbeidstid d={vist} kan={kan} sisteDato={ber.reduce((m, b) => (b.slutt > m ? b.slutt : m), vist.prosjektStart)} lukk={() => setInnstillinger(false)}
        lagre={(u, uke) => { const sist = ber.reduce((m, b) => (b.slutt > m ? b.slutt : m), vist.prosjektStart); endre((x) => {
          const ny: PlanData = { ...x, unntak: u, fridager: [...new Set(u.filter((r) => !r.tider?.length).flatMap((r) => datoerI(r.fra, r.til)))].sort() };
          if (uke) { ny.arbeidsuke = uke; const f = [1, 2, 3, 4, 5, 6, 0].map((k) => uke[k] ?? []).find((l) => l.length); if (!x.kalenderTid && f) ny.timerPerDag = Math.round((f.reduce((n, [a, b]) => n + b - a, 0) / 60) * 100) / 100; }
          if (x.kalenderTid) { const y = Number(x.prosjektStart.slice(0, 4)); ny.kalenderTid = { ...x.kalenderTid, uker: uke ?? x.kalenderTid.uker, unntak: tidUnntak(ny, y - 1, Math.max(y + 10, Number(sist.slice(0, 4)) + 2)) }; }
          return ny; }); setInnstillinger(false); }} />}
      <div className="card" style={{ margin: 0, padding: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input placeholder="🔍 Søk aktivitet, firma, notat, WBS" value={sok} onChange={(e) => setSok(e.target.value)} style={{ flex: "1 1 220px", fontSize: 13 }} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: "auto", fontSize: 13 }}>
          <option value="alle">Alle aktiviteter</option><option value="kritiske">Kritiske</option><option value="milepaeler">Milepæler</option><option value="ikkeferdig">Ikke ferdig</option>
          <option value="forsinket">Forsinket mot basisplan</option><option value="konflikt">Med konflikt/frist</option>
          {[...new Set(vist.aktiviteter.map((a) => a.firma).filter(Boolean))].sort().map((f) => <option key={f!} value={`firma:${f}`}>Fag/firma: {f}</option>)}
        </select>
        <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12 }} title="Uthev treffene i gult i stedet for å skjule resten (som uthevingsfilter i MS Project)"><input type="checkbox" style={{ width: "auto" }} checked={uthev} onChange={(e) => setUthev(e.target.checked)} />Uthev</label>
        {(filter !== "alle" || q) && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{uthev ? `${uthevet.size} uthevet av ${vist.aktiviteter.length}` : `Viser ${synlige.length} av ${vist.aktiviteter.length}`}</span>}
        {utvalg.length > 1 && <span style={{ fontSize: 12, color: "#1d4ed8" }}>{utvalg.length} valgt</span>}
        <span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: "auto" }}>Slutt: <b>{ber.length ? dTekst(ber.reduce((m, b) => (b.slutt > m ? b.slutt : m), ber[0].slutt)) : "–"}</b>{kostSynlig && ber.some((b) => b.kostnad) ? <> · Kostnad: <b>{kr(ber.reduce((t, b, i) => t + (vist.aktiviteter[i].niva === 0 ? b.kostnad : 0), 0))}</b></> : null}</span>
      </div>
      {visning === "rapport" && (MSP_RAPPORTER.some(([k]) => k === rapport) ? <MspRapport type={rapport} d={vist} ber={ber} kal={kal} basis0={plan.basis} revisjoner={revisjoner} kan={kan} endre={endre} /> : <Rapport type={rapport} d={vist} ber={ber} basis={plan.basis} skrivUt={() => window.print()} />)}
      {logg && <div className="card" style={{ margin: 0, display: "grid", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center" }}><b>🕘 Versjonslogg</b><span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: 8 }}>Lagres automatisk mens planen endres (minst hvert 10. minutt), og ved hver revisjon og gjenoppretting.</span><button className="secondary" style={{ ...knapp, marginLeft: "auto" }} onClick={() => setLogg(null)}>Lukk</button></div>
        {!logg.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Ingen versjoner ennå.</span> : <div style={{ maxHeight: 260, overflowY: "auto", display: "grid" }}>{logg.map((v) => { const t = new Date(v.laget).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }); return <div key={v.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, padding: "4px 0", borderTop: "1px solid var(--border)" }}>
          <span style={{ minWidth: 120 }}>{t}</span><span style={{ flex: 1, color: "var(--text-muted)" }}>{v.lagetAv ?? ""} · {v.type === "revisjon" ? "revisjon" : v.type === "gjenoppretting" ? "før gjenoppretting" : "automatisk"} · {v.antall} aktiviteter</span>
          <button className="secondary" style={knapp} onClick={() => visHistorikk(v.id)}>Vis</button>{plan.styrer && <button className="secondary" style={knapp} onClick={() => gjenopprett(v.id, t)}>Gjenopprett</button>}</div>; })}</div>}
      </div>}
      {visning === "gantt" &&       <div ref={rulle} style={{ border: "1px solid var(--border)", borderRadius: 10, overflowX: "hidden", overflowY: "auto", height: rammeH ?? undefined, maxHeight: rammeH ? undefined : "72vh", background: "var(--card-bg, #fff)" }}>
        <div style={{ display: "flex" }}>
          {/* Tabell – egen sideveis rulling */}
          <div ref={tabRamme} style={{ width: tabW, flex: "0 0 auto", overflow: "clip", position: "relative", zIndex: 3, background: "var(--card-bg, #fff)" }}><div ref={tabInn} style={{ width: "max-content", minWidth: "100%", transform: `translateX(${-Math.min(tabX, maksRef.current.t)}px)` }}>
            <div style={{ display: "grid", gridTemplateColumns: kolonner, position: "sticky", top: 0, zIndex: 4, background: "#0f172a", color: "#fff", height: 44, alignItems: "end" }}>
              {[{ k: "#", n: "#" }, { k: "navn", n: "Aktivitet" }, ...valgteKol.map((c) => ({ k: c.k, n: c.navn }))].map(({ k, n }) => <div key={k} onContextMenu={(e) => { e.preventDefault(); setKolMeny({ x: e.clientX, y: e.clientY, k }); }} title="Høyreklikk for å skjule eller sette inn kolonner" style={{ ...celle, borderBottom: "none", fontWeight: 700, fontSize: 11, position: "relative" }}>{n}
                <span onMouseDown={(e) => startKolDra(e, k)} onDoubleClick={() => { const w = { ...kolW }; delete w[k]; lagreKolW(w); }} title="Dra for å endre bredden – dobbeltklikk for standard" style={{ position: "absolute", right: 0, top: 4, bottom: 4, width: 7, cursor: "col-resize", borderRight: "2px solid rgba(255,255,255,0.25)" }} /></div>)}
            </div>
            {!vist.aktiviteter.length && <div style={{ padding: "28px 16px", display: "grid", gap: 10, justifyItems: "start", fontSize: 14 }}>
              <b>Planen er tom</b>
              {kan ? <><button onClick={() => nyRad(false)}>＋ Legg til første aktivitet</button><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Eller trykk Insert-tasten. En plan fra MS Project kan hentes inn under Fil.</span></>
                : plan.styrer && !visRev ? <><button onClick={startOkt}>✏️ Start redigering</button><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Trykk «Start redigering» for å legge inn aktiviteter.</span></> : <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Du kan bare lese denne planen.</span>}
            </div>}
            {synlige.map((i) => { const a = vist.aktiviteter[i]; const b = ber[i]; const m = merket === i || utvalg.includes(i); const bg = begrensningAv(a); return <div key={a.uid} onClick={(e) => velgRad(e, i)} onDoubleClick={() => setDetalj(i)} onContextMenu={(e) => hoyre(e, i)} style={{ display: "grid", gridTemplateColumns: kolonner, background: m ? "rgba(37,99,235,0.08)" : uthevet.has(i) ? "rgba(250,204,21,0.35)" : b.sammendrag ? "rgba(15,23,42,0.04)" : undefined, fontWeight: b.sammendrag ? 700 : 400, opacity: a.inaktiv ? 0.45 : 1 }}>
              <div style={{ ...celle, color: "var(--text-muted)" }} title={b.konflikt ?? undefined}>{b.konflikt ? <span style={{ color: "#dc2626" }}>⚠</span> : i + 1}</div>
              <div style={{ ...celle, paddingLeft: 4 + a.niva * 16 }}>{a.manuell && !(kol.modus ?? true) && <span title="Manuelt planlagt" style={{ marginRight: 4 }}>📌</span>}{b.milepael && <span style={{ marginRight: 4 }}>◆</span>}{kan ? <input style={{ ...inp, fontWeight: "inherit", textDecoration: a.inaktiv ? "line-through" : undefined }} value={a.navn} onChange={(e) => sett(i, { navn: e.target.value })} /> : a.navn}{a.notat && <span title={a.notat} style={{ marginLeft: 4 }}>📝</span>}</div>
              {(kol.modus ?? true) && <div style={{ ...celle, textAlign: "center", cursor: kan && !b.sammendrag ? "pointer" : undefined }} title={b.sammendrag ? "Sammendrag – planlegges fra aktivitetene under" : a.manuell ? `Manuelt planlagt – starten står fast${kan ? " (trykk for automatisk)" : ""}` : `Automatisk planlagt – følger forgjengerne${kan ? " (trykk for manuelt)" : ""}`} onClick={kan && !b.sammendrag ? (e) => { e.stopPropagation(); settModusFor([i], !a.manuell); } : undefined}>{b.sammendrag ? "" : a.manuell ? "📌" : <span style={{ color: "#2563eb" }}>➜</span>}</div>}
              {kol.wbs && <div style={{ ...celle, color: "var(--text-muted)" }}>{b.wbs}</div>}
              {kol.varighet && <div style={celle}>{kan && !b.sammendrag ? <input style={inp} type="number" min={0} value={a.varighet} onChange={(e) => sett(i, { varighet: Math.max(0, Number(e.target.value) || 0) })} /> : `${b.milepael ? 0 : b.ef - b.es + 1}d`}</div>}
              {kol.start && <div style={celle} title={bg.type !== "ASAP" ? `${BEGRENSNINGER.find((x) => x[0] === bg.type)?.[1]}: ${dTekst(bg.dato)}. Tøm feltet for å la avhengighetene bestemme.` : undefined}>{kan && !b.sammendrag ? <><input style={{ ...inp, color: bg.type !== "ASAP" ? "#1d4ed8" : undefined }} type="date" value={b.start} onChange={(e) => sett(i, e.target.value ? { start: e.target.value, begrensning: bg.type === "ASAP" || bg.type === "SNET" ? "SNET" : bg.type, begrensningDato: e.target.value } : { start: null, begrensning: "ASAP", begrensningDato: null })} />{bg.type !== "ASAP" && <span style={{ cursor: "pointer", fontSize: 11 }} onClick={(e) => { e.stopPropagation(); sett(i, { start: null, begrensning: "ASAP", begrensningDato: null }); }} title="Fjern begrensningen">📌</span>}</> : dTekst(b.start)}</div>}
              {kol.slutt && <div style={celle} title={b.sluttTid ? `Slutt ${dTekst(b.slutt)} kl. ${b.sluttTid.slice(11, 16)}${b.startTid ? ` · start kl. ${b.startTid.slice(11, 16)}` : ""}` : undefined}>{kan && !b.sammendrag && !b.milepael ? <input style={inp} type="date" value={b.slutt} onChange={(e) => settSlutt(i, e.target.value)} /> : dTekst(b.slutt)}</div>}
              {kol.forgjengere && <div style={celle} title={lenkeFeil[i] ?? "Som i MS Project: 3, 5SS+2d, 7AA-1d, 8SA, 4AS+3t, 6AS+50% (FS/FF/SF på engelsk virker også)"}>{kan ? <input key={lenkerTekst(a, nrAv)} style={{ ...inp, borderColor: lenkeFeil[i] ? "#dc2626" : "transparent" }} defaultValue={lenkerTekst(a, nrAv)} onBlur={(e) => settLenker(i, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /> : lenkerTekst(a, nrAv)}</div>}
              {kol.ferdig && <div style={celle}>{kan && !b.sammendrag ? <input style={inp} type="number" min={0} max={100} value={a.ferdig} onChange={(e) => { const v = Math.min(100, Math.max(0, Number(e.target.value) || 0)); sett(i, { ferdig: v, faktiskStart: v > 0 ? a.faktiskStart ?? b.start : null, faktiskSlutt: v >= 100 ? a.faktiskSlutt ?? b.slutt : null }); }} /> : b.sammendrag ? "" : `${a.ferdig || 0}`}</div>}
              {kol.firma && <div style={celle}>{kan && !b.sammendrag ? <input list="plan-firma" style={{ ...inp, background: a.firma ? firmaFarge(a.firma) + "55" : "transparent" }} value={a.firma ?? ""} onChange={(e) => sett(i, { firma: e.target.value || null })} /> : a.firma ?? ""}</div>}
              {kol.ressurser && <div style={{ ...celle, cursor: kan && !b.sammendrag ? "pointer" : undefined }} title={kan && !b.sammendrag ? "Klikk for å velge ressurser fra lista" : undefined} onClick={(e) => { if (!kan || b.sammendrag) return; e.stopPropagation(); const rr = (e.currentTarget as HTMLElement).getBoundingClientRect(); setResVelg({ i, x: rr.left, y: rr.bottom }); }}>{resTekst(a) || (kan && !b.sammendrag ? <span style={{ color: "var(--text-muted)" }}>＋ Velg</span> : "")}</div>}
              {kol.timer && <div style={celle}>{b.timer ? Math.round(b.timer) : ""}</div>}
              {(kol.mannskap ?? harKalkyle) && <div style={celle} title={b.mannskap != null ? `${a.kalkyle ? `${Math.round(b.timer)} t fra kalkylen` : ""} ÷ arbeidstimene i varigheten = ${b.mannskap} personer i snitt – skriv inn mannskap, så følger varigheten (timene fra kalkylen ligger fast)` : undefined}>{tildeltFolk(a) > 0 ? <span title="Antall tildelte personer (Ressurser). Varigheten følger timene fra kalkylen.">{String(Math.round(tildeltFolk(a) * 10) / 10).replace(".", ",")} 👷</span> : kan && a.kalkyle && a.kalkyle.timer > 0 && !b.sammendrag ? <input key={`${a.uid}-${b.mannskap}`} style={inp} type="number" min={0.5} step={0.5} defaultValue={b.mannskap ?? ""} onBlur={(e) => { const m = Number(e.target.value.replace(",", ".")); if (!(m > 0) || m === b.mannskap) return; const tpd = vist.kalenderTid ? (vist.dagMin ?? 450) / 60 : vist.timerPerDag || 7.5; const t = a.kalkyle!.timer / m; sett(i, { varighet: Math.max(1, Math.ceil(t / tpd - 1e-6)), varighetMin: vist.kalenderTid ? Math.max(30, Math.round((t * 60) / 30) * 30) : null }); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /> : b.mannskap != null ? b.mannskap.toString().replace(".", ",") : ""}</div>}
              {kol.kostnad && kostSynlig && <div style={celle}>{kr(b.kostnad)}</div>}
              {kol.slakk && <div style={{ ...celle, color: b.kritisk ? "#dc2626" : undefined }}>{b.slakk < 9999 ? `${b.slakk}d` : ""}</div>}
              {kol.frislakk && <div style={celle} title="Hvor mye aktiviteten kan skyves uten å flytte en etterfølger">{b.friSlakk != null ? `${b.friSlakk}d` : b.slakk < 9999 ? "–" : ""}</div>}
              {kol.avvik && <div style={{ ...celle, color: (avvik(i) ?? 0) > 0 ? "#dc2626" : (avvik(i) ?? 0) < 0 ? "#16a34a" : undefined }}>{avvik(i) === null ? "" : `${avvik(i)! > 0 ? "+" : ""}${avvik(i)}d`}</div>}
              {kol.frist && <div style={{ ...celle, color: a.frist && b.slutt > a.frist ? "#dc2626" : undefined }}>{dTekst(a.frist)}</div>}
              {kol.begrensning && <div style={celle}>{bg.type === "ASAP" ? "" : `${bg.type} ${dTekst(bg.dato)}`}</div>}
              {kol.notat && <div style={celle} title={a.notat ?? undefined}>{a.notat ?? ""}</div>}
              {kol.etterfolgere && <div style={celle} title={(etterfolgere.get(a.uid) ?? []).join(", ")}>{(etterfolgere.get(a.uid) ?? []).join(", ")}</div>}
              {kol.basisStart && <div style={{ ...celle, color: "var(--text-muted)" }}>{dTekst(plan?.basis?.[a.uid]?.s ?? null)}</div>}
              {kol.basisSlutt && <div style={{ ...celle, color: "var(--text-muted)" }}>{dTekst(plan?.basis?.[a.uid]?.e ?? null)}</div>}
              {kol.faktiskStart && <div style={celle}>{kan && !b.sammendrag ? <input style={inp} type="date" value={a.faktiskStart ?? ""} onChange={(e) => sett(i, { faktiskStart: e.target.value || null })} /> : dTekst(a.faktiskStart ?? null)}</div>}
              {kol.faktiskSlutt && <div style={celle}>{kan && !b.sammendrag ? <input style={inp} type="date" value={a.faktiskSlutt ?? ""} onChange={(e) => sett(i, { faktiskSlutt: e.target.value || null, ...(e.target.value ? { ferdig: 100 } : {}) })} /> : dTekst(a.faktiskSlutt ?? null)}</div>}
              {kol.gjenstaende && <div style={celle}>{b.sammendrag || b.milepael ? "" : `${Math.max(0, Math.round((b.ef - b.es + 1) * (1 - (a.ferdig || 0) / 100)))}d`}</div>}
              {kol.kritisk && <div style={{ ...celle, color: b.kritisk ? "#dc2626" : "var(--text-muted)" }}>{b.kritisk ? "Ja" : "Nei"}</div>}
              {(vist.felter ?? []).filter((f) => kol[`egne:${f.key}`] ?? true).map((f) => <div key={f.key} style={celle} title={a.egne?.[f.key]}>{kan ? <input style={inp} value={a.egne?.[f.key] ?? ""} onChange={(e) => sett(i, { egne: { ...(a.egne ?? {}), [f.key]: e.target.value } })} /> : a.egne?.[f.key] ?? ""}</div>)}
            </div>; })}
            {resVelg && createPortal(<ResursVelger x={resVelg.x} y={resVelg.y} ressurser={vist.ressurser ?? []} valgt={vist.aktiviteter[resVelg.i]?.tildelinger ?? []} lukk={() => setResVelg(null)}
              sett={(t) => { const i = resVelg.i; endre((x) => ({ ...x, aktiviteter: x.aktiviteter.map((y, k) => { if (k !== i) return y; const folk = t.filter((z) => (x.ressurser ?? []).find((q) => q.uid === z.ressurs)?.type === "arbeid").reduce((n, z) => n + z.enheter / 100, 0);
                return y.kalkyle && y.kalkyle.timer > 0 && folk > 0 ? { ...y, tildelinger: t, varighet: Math.max(1, Math.ceil(y.kalkyle.timer / (folk * (x.timerPerDag || 7.5)))), varighetMin: null } : { ...y, tildelinger: t }; }) })); }}
              ny={(navn) => { let uid = 0; endre((x) => { uid = x.nesteRessurs ?? Math.max(0, ...(x.ressurser ?? []).map((q) => q.uid)) + 1; return { ...x, ressurser: [...(x.ressurser ?? []), { uid, navn, type: "arbeid", maks: 100, sats: 0 }], nesteRessurs: uid + 1 }; }); return uid; }} />, document.body)}
            <datalist id="plan-ressurser">{(vist.ressurser ?? []).map((q) => <option key={q.uid} value={q.navn} />)}</datalist>
            <datalist id="plan-firma">{[...new Set(data.aktiviteter.map((a) => a.firma).filter(Boolean))].map((f) => <option key={f!} value={f!} />)}</datalist>
          </div></div>
          <div onMouseDown={startDelerDra} title="Dra for å endre bredden på tabellen" style={{ width: 6, flex: "0 0 auto", cursor: "col-resize", background: "var(--border)", position: "sticky", top: 0, zIndex: 4 }} />
          {/* Gantt – egen sideveis rulling og zoom */}
          <div ref={ganttRamme} style={{ flex: 1, minWidth: 0, overflow: "clip", position: "relative" }}><div style={{ position: "relative", width: bredde, transform: `translateX(${-Math.min(ganttX, maksRef.current.g)}px)` }}>
            <Tidsakse start={startT} dager={dagerTot} px={px} />
            <div style={{ position: "relative", height: synlige.length * RAD }}>
              {px >= 9 && helgDager.map((k) => <div key={`h${k}`} style={{ position: "absolute", left: k * px, top: 0, bottom: 0, width: px, background: "rgba(100,116,139,0.08)" }} />)}
              {friPerioder.map((p) => { const w = Math.max(2, (p.b - p.a + 1) * px); return <div key={`f${p.a}`} title={p.navn} style={{ position: "absolute", left: p.a * px, top: 0, bottom: 0, width: w, background: "rgba(100,116,139,0.22)" }}>{w >= 40 && <span style={{ position: "absolute", top: 2, left: 3, right: 2, fontSize: 10, fontWeight: 700, color: "var(--text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.navn}</span>}</div>; })}
              {iDag >= iso(startT) && iDag <= iso(sluttT) && <div style={{ position: "absolute", left: xAv(iDag), top: 0, bottom: 0, width: 2, background: "#ef4444", zIndex: 1 }} title="I dag" />}
              {statusdato && <div style={{ position: "absolute", left: xAv(statusdato) + px, top: 0, bottom: 0, width: 2, background: "#2563eb", zIndex: 1 }} title={`Statusdato ${dTekst(statusdato)}`} />}
              {statusdato && (() => { const sx = xAv(statusdato) + px; const pk = synlige.map((i, rad) => { const b = ber[i]; const a = vist.aktiviteter[i]; const f = fremdriftsPunkt(b, a.ferdig || 0, statusdato); const x0 = xAv(b.start), w = Math.max(px, xAv(b.slutt) - x0 + px); return `${f === "status" ? sx : x0 + f * w},${rad * RAD + RAD / 2}`; });
                return <svg width={bredde} height={synlige.length * RAD} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", zIndex: 2 }}><polyline points={pk.join(" ")} fill="none" stroke="#2563eb" strokeWidth={1.6} /></svg>; })()}
              {visPiler && <Piler l={vist.aktiviteter} ber={ber} xAv={xAv} px={px} radAv={radAv} />}
              {synlige.map((i, rad) => { const a = vist.aktiviteter[i]; const b = ber[i]; const dx = draDx?.i === i ? draDx.dx : 0; const x0 = xAv(b.start) + (draDx?.i === i && draDx.type === "flytt" ? dx : 0);
                const w = Math.max(px, xAv(b.slutt) - xAv(b.start) + px + (draDx?.i === i && draDx.type === "lengde" ? dx : 0)); const y = rad * RAD; const bs = plan.basis?.[a.uid];
                return <div key={a.uid} onClick={() => setMerket(i)} onContextMenu={(e) => hoyre(e, i)} style={{ position: "absolute", left: 0, right: 0, top: y, height: RAD, background: merket === i ? "rgba(37,99,235,0.06)" : undefined }}>
                  {visBasis && bs && !b.sammendrag && <div title={`Basisplan: ${dTekst(bs.s)} – ${dTekst(bs.e)}`} style={{ position: "absolute", left: xAv(bs.s), top: 21, height: 4, width: Math.max(4, xAv(bs.e) - xAv(bs.s) + px), background: "#94a3b8", borderRadius: 2 }} />}
                  {b.milepael ? <div title={`${a.navn}: ${dTekst(b.start)}`} onMouseDown={(e) => startDra(e, i, "flytt")} style={{ position: "absolute", left: x0 - 7 + (b.vedDagslutt ? px : 0), top: 7, width: 14, height: 14, background: visKritisk && b.kritisk ? "#dc2626" : "#0f172a", transform: "rotate(45deg)", cursor: kan ? "grab" : "default" }} />
                  : b.sammendrag ? <div title={`${a.navn}: ${dTekst(b.start)} – ${dTekst(b.slutt)}`} style={{ position: "absolute", left: x0, top: 9, width: w, height: 8, background: "#0f172a", borderRadius: 2 }}><div style={{ position: "absolute", left: 0, top: 6, borderLeft: "5px solid #0f172a", borderBottom: "6px solid transparent" }} /><div style={{ position: "absolute", right: 0, top: 6, borderRight: "5px solid #0f172a", borderBottom: "6px solid transparent" }} /></div>
                  : <>{splitt(x0, w, px, pausePerioder(b, startT)) && <div style={{ position: "absolute", left: x0, top: 12, width: w, borderTop: `2px dotted ${firmaFarge(a.firma)}`, pointerEvents: "none" }} />}<div title={`${a.navn}: ${dTekst(b.start)}${b.startTid ? ` kl. ${b.startTid.slice(11, 16)}` : ""} – ${dTekst(b.slutt)}${b.sluttTid ? ` kl. ${b.sluttTid.slice(11, 16)}` : ""} (${b.ef - b.es + 1} arbeidsdager${b.slakk > 0 && b.slakk < 9999 ? `, slakk ${b.slakk}` : ""})`} onMouseDown={(e) => startDra(e, i, "flytt")}
                      style={{ position: "absolute", left: x0, top: 5, width: w, height: 17, background: firmaFarge(a.firma), borderRadius: 4, border: `${visKritisk && b.kritisk ? 2 : 1}px solid ${visKritisk && b.kritisk ? "#dc2626" : "rgba(15,23,42,0.45)"}`, boxSizing: "border-box", cursor: kan ? "grab" : "default", overflow: "hidden", maskImage: splitt(x0, w, px, pausePerioder(b, startT)), WebkitMaskImage: splitt(x0, w, px, pausePerioder(b, startT)) }}>
                      <div style={{ width: `${a.ferdig || 0}%`, height: "100%", background: "rgba(15,23,42,0.3)" }} />
                      {kan && <div onMouseDown={(e) => startDra(e, i, "lengde")} style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 6, cursor: "ew-resize" }} title="Dra for å endre varighet" />}
                    </div></>}
                  {a.frist && <div title={`Frist ${dTekst(a.frist)}`} style={{ position: "absolute", left: xAv(a.frist) + px - 4, top: 2, color: b.slutt > a.frist ? "#dc2626" : "#16a34a", fontSize: 12, pointerEvents: "none" }}>⬇</div>}
                  {visSlakk && !b.sammendrag && b.slakk > 0 && b.slakk < 9999 && <div title={`Slakk ${b.slakk} arbeidsdager`} style={{ position: "absolute", left: x0 + w, top: 13, width: Math.round(b.slakk * px * 7 / 5), height: 2, background: "#22c55e", pointerEvents: "none" }} />}
                  {px >= 9 && !b.sammendrag && stolpeTekst !== "ingen" && <span style={{ position: "absolute", left: x0 + w + 6, top: 6, fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap", pointerEvents: "none" }}>{stolpeTekst === "navn" ? a.navn : a.firma || ""}</span>}
                </div>; })}
            </div>
          </div></div>
        </div>
        {/* Rullefelt sideveis nederst: ett for tabellen og ett for Gantt */}
        <div style={{ position: "sticky", bottom: 0, display: "flex", zIndex: 6, background: "var(--card-bg, #fff)", borderTop: "1px solid var(--border)" }}>
          <div ref={rullTab} style={{ width: tabW + 6, flex: "0 0 auto", padding: "3px 6px 3px 2px" }}><Rullefelt innhold={tabInnB} synlig={tabW} x={Math.min(tabX, maksRef.current.t)} sett={settTabX} tittel="Rull tabellen sideveis" /></div>
          <div ref={rullGantt} style={{ flex: 1, minWidth: 0, padding: "3px 6px" }}><Rullefelt innhold={bredde} synlig={ganttVis} x={Math.min(ganttX, maksRef.current.g)} sett={settGanttX} tittel="Rull Gantt sideveis" /></div>
        </div>
      </div>}

      {visning === "tidslinje" && <Tidslinje l={vist.aktiviteter} ber={ber} />}
      {visning === "kalender" && <KalenderVisning l={vist.aktiviteter} ber={ber} synlige={synlige} mnd={kalMnd} setMnd={setKalMnd} kal={kal} velg={(i) => { setMerket(i); setVisning("gantt"); }} />}
      {visning === "ressurser" && <RessursVisning d={vist} ber={ber} kan={kan} kal={kal} endre={endre} prosjektId={prosjektId} />}
      {visning === "samtidighet" && <Samtidighet d={vist} ber={ber} kal={kal} merket={merket} velg={(i) => { setMerket(i); setVisning("gantt"); }} />}
      {visning === "sporing" && <SporingGantt d={vist} ber={ber} kal={kal} basis0={plan.basis} velg={(i) => { setMerket(i); setVisning("gantt"); }} />}
      {visning === "team" && <Teamplan d={vist} ber={ber} kan={kan} endre={endre} velg={(i) => { setMerket(i); setDetalj(i); }} />}
      {visning === "oppgavebruk" && <Bruk d={vist} ber={ber} kal={kal} type="oppgave" kostSynlig={kostSynlig} />}
      {visning === "ressursbruk" && <Bruk d={vist} ber={ber} kal={kal} type="ressurs" kostSynlig={kostSynlig} />}
      {visning === "gruppert" && <Gruppert d={vist} ber={ber} kostSynlig={kostSynlig} velg={(i) => { setMerket(i); setVisning("gantt"); }} />}
      {basisApen && <BasisDialog d={vist} ber={ber} basis0={plan.basis} kan={kan} endre={endre} settBasis0={() => { setBasisApen(false); settBasis(); }} lukk={() => setBasisApen(false)} />}
      {delApen && kan && <DelprosjektDialog prosjektId={prosjektId} planId={plan.id} d={data} merket={merket} endre={endre} lukk={() => setDelApen(false)} />}
      {visning === "nettverk" && <PlanNettverk l={vist.aktiviteter} ber={ber} merket={merket} velg={(i) => { setMerket(i); setUtvalg([i]); }} />}
      {sortering.k !== "ingen" && visning === "gantt" && <div style={{ fontSize: 12, color: "#1d4ed8" }}>{`Sortert etter ${SORTERINGER.find((x) => x[0] === sortering.k)?.[1].toLowerCase()} – sammendragene er skjult.`} <button className="secondary" style={knapp} onClick={() => setSortering({ k: "ingen", synk: false })}>Vis som planen</button></div>}
      {kopier && plan && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setKopier(null)}>
        <div className="card" style={{ width: "min(480px, 92vw)", margin: 0, display: "grid", gap: 10 }} onClick={(e) => e.stopPropagation()}>
          <b>📤 Kopier planen til et prosjekt</b>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>Prosjekt<select value={kopier.valgt} onChange={(e) => setKopier({ ...kopier, valgt: e.target.value })}>{kopier.l.map((p) => <option key={p.id} value={p.id}>{p.nummer ? `${p.nummer} ` : ""}{p.navn}</option>)}</select></label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>Navn på planen i prosjektet<input value={kopier.navn} onChange={(e) => setKopier({ ...kopier, navn: e.target.value })} /></label>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Hele planen kopieres: aktiviteter, koblinger, ressurser, kalender og basisplan. Planen her i forprosjekteringen blir stående. {endret ? "Planen har endringer som lagres automatisk – vent et øyeblikk før du kopierer." : ""}</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button className="secondary" onClick={() => setKopier(null)}>Avbryt</button>
            <button onClick={async () => { const r = await api(`/prosjekt-plan/${plan.id}/kopier`, { method: "POST", body: JSON.stringify({ prosjektId: kopier.valgt, navn: kopier.navn }) }); const x = await r.json().catch(() => ({}));
              if (!r.ok) { alert(x.feil || "Kunne ikke kopiere planen"); return; } setKopier(null); alert(`Planen er kopiert til «${x.prosjekt}». Den ligger under Fremdrift → Planlegger i prosjektet.`); }}>📤 Kopier</button></div>
        </div></div>}
      {hMeny && merket !== null && vist.aktiviteter[merket] && <Hoyremeny x={hMeny.x} y={hMeny.y} lukk={() => setHMeny(null)}
        tittel={valgte().length > 1 ? `${valgte().length} aktiviteter valgt` : `${merket + 1}. ${vist.aktiviteter[merket].navn}`}
        valg={planMeny({ kan, kanStarte: !!plan?.styrer && !visRev && !okt, antall: valgte().length, inaktiv: !!vist.aktiviteter[merket].inaktiv,
          nyOver, nyUnder: (m) => nyRad(m), sammendrag: settInnSammendrag, innrykk, flytt, koble: kobleValgte, fjernKobling, prosent: merkProsent,
          inaktiver: () => settValgte((a) => ({ inaktiv: !a.inaktiv })), dupliser, slett: slettValgte, info: infoValgte, rullTil: () => rullTil(merket), start: startOkt,
          kopier: () => kopierValgte(false), klipp: () => kopierValgte(true), lim: limInnHer, kanLime: harUtklipp,
          manuell: !!vist.aktiviteter[merket].manuell, modus: (m) => settModusFor(valgte(), m) })} />}
      {kolMeny && <Hoyremeny x={kolMeny.x} y={kolMeny.y} lukk={() => setKolMeny(null)} tittel={kolMeny.k === "navn" ? "Aktivitet" : kolMeny.k === "#" ? "Radnummer" : `Kolonne: ${KOLALLE.find((c) => c.k === kolMeny.k)?.navn ?? kolMeny.k}`} valg={[
        ...(kolMeny.k !== "navn" && kolMeny.k !== "#" ? [{ ikon: "🚫", tekst: "Skjul kolonnen", onClick: () => settKol(kolMeny.k, false) }] : []),
        { ikon: "↔", tekst: "Standard bredde", onClick: () => { const w = { ...kolW }; delete w[kolMeny.k]; lagreKolW(w); } },
        { ikon: "☰", tekst: "Velg kolonner …", onClick: () => setVisKol(true) },
        ...(KOLALLE.filter((c) => !valgteKol.includes(c)).length ? ["skille" as const, ...KOLALLE.filter((c) => !valgteKol.includes(c)).map((c) => ({ ikon: "＋", tekst: `Sett inn «${c.navn}»`, onClick: () => settKol(c.k, true) }))] : []),
      ]} />}
      {gjentakApen && kan && <GjentakVindu start={statusdato ?? (iDag > vist.prosjektStart ? iDag : vist.prosjektStart)} datoer={(g) => gjentakDatoer(g, (k) => kal.erArbeidsdag(k))} lukk={() => setGjentakApen(false)}
        ok={(g, l) => { let f = 0; endre((d) => { const x = settInnGjentak(d, g, l, merket); f = x.forste; return x.d; }); setGjentakApen(false); setTimeout(() => { setMerket(f); setUtvalg([f]); }, 0); }} />}
      {flereApen && kan && <EndreFlereVindu antall={valgte().length} firmaer={[...new Set(vist.aktiviteter.map((a) => a.firma).filter(Boolean) as string[])].sort()} lukk={() => setFlereApen(false)} ok={endreFlere} />}
      {statusApen && kan && <StatusVindu status={statusdato ?? iDag} lukk={() => setStatusApen(false)} ok={brukStatus} />}
      {detalj !== null && kan && data.aktiviteter[detalj] && <Detaljer a={data.aktiviteter[detalj]} b={ber[detalj]} ressurser={data.ressurser ?? []} lukk={() => setDetalj(null)} lagre={(del) => sett(detalj, del)} />}
      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{kan ? "Klikk på en rad for å velge den. Dra en stolpe for å flytte (låser start), dra høyre kant for å endre varighet. Forgjengere som i MS Project: 3 = start etter rad 3, 5SS+2d = start 2 dager etter at rad 5 starter, 7AA-1d = slutt dagen før rad 7 slutter, 4AS+3t = 3 timer etter, 6AS+50% = halve varigheten til rad 6. Enheter: d, t, min, u, mnd, ed (kalenderdager), %. Varighet er arbeidsdager. Rød kant = kritisk linje. Ctrl+Z angrer, Ctrl+Y gjør om. Tastatur som i MS Project: Insert ny aktivitet, Delete slett, Ctrl+C/X/V kopier/klipp ut/lim inn, Alt+Shift+piltaster rykk inn/ut og flytt, Ctrl+F2 koble (Ctrl+Shift+F2 fjern), Shift+F2 informasjon." : "Bare prosjektledelsen kan endre planen."}{plan.endretAv ? ` · Sist endret av ${plan.endretAv}` : ""}</div>
    </>}
  </div>;
}

// Høyreklikkmenyen i planleggeren: de samme valgene som i verktøylinja, for aktiviteten(e) du høyreklikket på
function planMeny(o: { kan: boolean; kanStarte: boolean; antall: number; inaktiv: boolean; nyOver: (m: boolean) => void; nyUnder: (m: boolean) => void; sammendrag: () => void; innrykk: (r: 1 | -1) => void; flytt: (r: 1 | -1) => void;
  koble: () => void; fjernKobling: () => void; prosent: (v: number) => void; inaktiver: () => void; dupliser: () => void; slett: () => void; info: () => void; rullTil: () => void; start: () => void; manuell: boolean; modus: (m: boolean) => void;
  kopier: () => void; klipp: () => void; lim: () => void; kanLime: boolean }): MenyValg[] {
  const les: MenyValg[] = [{ ikon: "ℹ", tekst: o.antall > 1 && o.kan ? `Endre de ${o.antall} valgte …` : "Informasjon …", onClick: o.info }, { ikon: "👤", tekst: "Tildel ressurser …", onClick: o.info }, { ikon: "➜", tekst: "Rull til i Gantt", onClick: o.rullTil }];
  if (!o.kan) return [{ ikon: "⧉", tekst: "Kopier (Ctrl+C)", onClick: o.kopier }, { ikon: "➜", tekst: "Rull til i Gantt", onClick: o.rullTil }, ...(o.kanStarte ? ["skille" as const, { ikon: "✏️", tekst: "Start redigering for å endre", onClick: o.start }] : [])];
  const en = o.antall <= 1;
  return [
    { ikon: "＋", tekst: "Ny aktivitet over", onClick: () => o.nyOver(false) }, { ikon: "＋", tekst: "Ny aktivitet under", onClick: () => o.nyUnder(false) },
    { ikon: "◆", tekst: "Ny milepæl over", onClick: () => o.nyOver(true) }, { ikon: "◆", tekst: "Ny milepæl under", onClick: () => o.nyUnder(true) },
    { ikon: "▭", tekst: o.antall > 1 ? `Lag sammendrag over de ${o.antall} valgte` : "Lag sammendrag over denne", onClick: o.sammendrag },
    "skille",
    o.manuell ? { ikon: "➜", tekst: "Planlegg automatisk (følg forgjengerne)", onClick: () => o.modus(false) } : { ikon: "📌", tekst: "Planlegg manuelt (starten står fast)", onClick: () => o.modus(true) },
    "skille",
    { ikon: "⇤", tekst: "Utrykk", onClick: () => o.innrykk(-1), av: !en }, { ikon: "⇥", tekst: "Innrykk", onClick: () => o.innrykk(1), av: !en },
    { ikon: "↑", tekst: "Flytt opp", onClick: () => o.flytt(-1), av: !en }, { ikon: "↓", tekst: "Flytt ned", onClick: () => o.flytt(1), av: !en },
    "skille",
    { ikon: "🔗", tekst: o.antall > 1 ? `Koble de ${o.antall} valgte` : "Koble til forrige", onClick: o.koble }, { ikon: "✂", tekst: "Fjern koblinger", onClick: o.fjernKobling },
    { tekst: "% fullført", rad: [0, 25, 50, 75, 100].map((v) => ({ tekst: `${v}`, onClick: () => o.prosent(v) })) },
    { ikon: "⊘", tekst: o.inaktiv ? "Aktiver" : "Inaktiver", onClick: o.inaktiver },
    { ikon: "⧉", tekst: "Dupliser", onClick: o.dupliser, av: !en },
    "skille",
    { ikon: "✂", tekst: "Klipp ut (Ctrl+X)", onClick: o.klipp }, { ikon: "⧉", tekst: "Kopier (Ctrl+C)", onClick: o.kopier }, { ikon: "📋", tekst: "Lim inn under (Ctrl+V)", onClick: o.lim, av: !o.kanLime },
    { ikon: "🗑", tekst: o.antall > 1 ? `Slett de ${o.antall} valgte` : "Slett", onClick: o.slett, farlig: true },
    "skille", ...les,
  ];
}

// Rullefelt som alltid synes: dra i knotten, eller trykk i sporet for å hoppe en skjermbredde
function Rullefelt({ innhold, synlig, x, sett, tittel }: { innhold: number; synlig: number; x: number; sett: (x: number) => void; tittel: string }) {
  const spor = useRef<HTMLDivElement>(null); const maks = Math.max(0, innhold - synlig); const sw = spor.current?.clientWidth ?? synlig;
  const kw = maks > 0 && innhold > 0 ? Math.max(40, Math.round((synlig / innhold) * sw)) : sw; const kx = maks > 0 ? Math.round((x / maks) * (sw - kw)) : 0;
  const dra = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); const x0 = e.clientX, start = x; const per = maks / Math.max(1, sw - kw);
    const flytt = (ev: MouseEvent) => sett(start + (ev.clientX - x0) * per); const slipp = () => { window.removeEventListener("mousemove", flytt); window.removeEventListener("mouseup", slipp); };
    window.addEventListener("mousemove", flytt); window.addEventListener("mouseup", slipp); };
  return <div ref={spor} title={tittel} onMouseDown={(e) => { if (!spor.current || maks <= 0) return; const r = spor.current.getBoundingClientRect(); sett(e.clientX - r.left < kx ? x - synlig * 0.9 : x + synlig * 0.9); }}
    style={{ position: "relative", height: 10, borderRadius: 6, background: "rgba(100,116,139,0.18)", opacity: maks > 0 ? 1 : 0.35, cursor: maks > 0 ? "pointer" : "default" }}>
    <div onMouseDown={dra} style={{ position: "absolute", left: kx, top: 0, bottom: 0, width: kw, borderRadius: 6, background: maks > 0 ? "#64748b" : "transparent", cursor: "grab" }} /></div>;
}
function Tidsakse({ start, dager, px }: { start: Date; dager: number; px: number }) {
  const mnd: { navn: string; x: number; w: number }[] = []; const uker: { navn: string; x: number; w: number }[] = [];
  for (let k = 0; k < dager; k++) { const d = new Date(start.getTime() + k * DAG); const mn = d.toLocaleDateString("nb-NO", { month: "short", year: "numeric" });
    if (!mnd.length || mnd[mnd.length - 1].navn !== mn) mnd.push({ navn: mn, x: k * px, w: 0 }); mnd[mnd.length - 1].w += px;
    if (d.getDay() === 1 || !uker.length) { const t = new Date(d); t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); const f = new Date(t.getFullYear(), 0, 4); const u = 1 + Math.round(((t.getTime() - f.getTime()) / DAG - 3 + ((f.getDay() + 6) % 7)) / 7); uker.push({ navn: px >= 9 ? `Uke ${u}` : `${u}`, x: k * px, w: 0 }); } uker[uker.length - 1].w += px; }
  const s: CSSProperties = { position: "absolute", top: 0, height: 22, fontSize: 11, borderLeft: "1px solid rgba(255,255,255,0.25)", paddingLeft: 4, overflow: "hidden", whiteSpace: "nowrap", boxSizing: "border-box", lineHeight: "22px" };
  return <div style={{ position: "sticky", top: 0, zIndex: 2, height: 44, background: "#0f172a", color: "#fff" }}>
    <div style={{ position: "relative", height: 22 }}>{mnd.map((m) => <div key={m.navn + m.x} style={{ ...s, left: m.x, width: m.w, fontWeight: 700 }}>{m.navn}</div>)}</div>
    <div style={{ position: "relative", height: 22 }}>{uker.map((u) => <div key={u.x} style={{ ...s, left: u.x, width: u.w }}>{u.navn}</div>)}</div>
  </div>;
}

function Piler({ l, ber, xAv, px, radAv }: { l: PlanAkt[]; ber: Beregnet[]; xAv: (s: string) => number; px: number; radAv: Map<number, number> }) {
  const pos = new Map(l.map((a, i) => [a.uid, i])); const linjer: string[] = [];
  l.forEach((a, s) => (a.forgjengere ?? []).forEach((f) => { const p = pos.get(f.uid); if (p === undefined || !radAv.has(p) || !radAv.has(s)) return; const bp = ber[p], bs = ber[s];
    const x1 = f.type === "SS" || f.type === "SF" ? xAv(bp.start) : xAv(bp.slutt) + (bp.milepael ? 0 : px); const y1 = radAv.get(p)! * RAD + 14;
    const x2 = f.type === "FF" || f.type === "SF" ? xAv(bs.slutt) + (bs.milepael ? 0 : px) : xAv(bs.start); const y2 = radAv.get(s)! * RAD + 14;
    const mx = f.type === "FF" ? Math.max(x1, x2) + 8 : f.type === "SS" ? Math.min(x1, x2) - 8 : f.type === "SF" ? x1 - 6 : x1 + 6;
    linjer.push(`M${x1},${y1} H${mx} V${y2} H${x2 + (f.type === "FF" || f.type === "SF" ? 2 : -2)}`); }));
  if (!linjer.length) return null;
  return <svg style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible", zIndex: 1 }}>
    <defs><marker id="pil" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#475569" /></marker></defs>
    {linjer.map((d, i) => <path key={i} d={d} fill="none" stroke="#475569" strokeWidth={1.2} markerEnd="url(#pil)" />)}
  </svg>;
}

// Import fra innleste fremdriftsplaner (MPXJ-formatet): hierarki, datoer og fremdrift. Datoene låses som start.
function importer(akt: any[], start: string | null): PlanData {
  const dato = (s: any) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
  const minNiva = Math.min(...akt.map((a) => Number(a.niva) || 0));
  const l: PlanAkt[] = akt.map((a, i) => ({ uid: i + 1, navn: String(a.navn ?? "Aktivitet"), niva: Math.max(0, (Number(a.niva) || 0) - minNiva), varighet: 0, forgjengere: [], ferdig: Math.round(Number(a.ferdig) || 0), firma: a.firma ?? a.fag ?? a.ressurs ?? null,
    start: dato(a.start), faktiskStart: null, faktiskSlutt: null, _s: dato(a.start), _e: dato(a.slutt), _uid: a.uid } as any));
  const sStart = dato(start) ?? l.map((a: any) => a._s).filter(Boolean).sort()[0] ?? iso(new Date());
  const d: PlanData = { prosjektStart: sStart, fridager: [], aktiviteter: l, nesteUid: l.length + 1 };
  const { kal } = beregn({ ...d, aktiviteter: [] });
  const etterUid = new Map(l.map((a: any) => [a._uid, a.uid]));
  l.forEach((a: any, i) => { const s = a._s, e = a._e; a.varighet = s && e ? (s === e && (Number(akt[i].varighet?.replace?.(/[^0-9.]/g, "")) === 0 || /^0/.test(String(akt[i].varighet ?? ""))) ? 0 : Math.max(1, kal.mellom(s, e))) : 1;
    const fg = akt[i].forgjengere ?? akt[i].predecessors ?? []; if (Array.isArray(fg)) a.forgjengere = fg.map((f: any) => ({ uid: etterUid.get(f.uid ?? f) ?? 0, type: (["FS", "SS", "FF"].includes(f.type) ? f.type : "FS"), lag: Math.round(Number(f.lag) || 0) })).filter((f: any) => f.uid);
    delete a._s; delete a._e; delete a._uid; });
  return d;
}
// Tidslinje (som MS Project): hovedfasene som stolper og alle milepæler på én linje – til presentasjon i møter
function Tidslinje({ l, ber }: { l: PlanAkt[]; ber: Beregnet[] }) {
  const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(1000); useEffect(() => { const o = new ResizeObserver(() => setW(ref.current?.clientWidth ?? 1000)); if (ref.current) o.observe(ref.current); return () => o.disconnect(); }, []);
  if (!ber.length) return <div className="card" style={{ margin: 0 }}>Planen er tom.</div>;
  const t0 = Math.min(...ber.map((b) => fraIso(b.start).getTime())), t1 = Math.max(...ber.map((b) => fraIso(b.slutt).getTime())) + DAG; const x = (s: string) => ((fraIso(s).getTime() - t0) / (t1 - t0)) * (w - 40) + 20;
  const faser = l.map((a, i) => ({ a, b: ber[i] })).filter((p) => p.a.niva === 0 && !p.b.milepael); const mil = l.map((a, i) => ({ a, b: ber[i] })).filter((p) => p.b.milepael);
  const mnd: { navn: string; x: number }[] = []; for (let d = new Date(new Date(t0).getFullYear(), new Date(t0).getMonth(), 1); d.getTime() <= t1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) mnd.push({ navn: d.toLocaleDateString("nb-NO", { month: "short", year: "2-digit" }), x: x(iso(d)) });
  return <div ref={ref} className="card" style={{ margin: 0, overflowX: "auto" }}>
    <div style={{ position: "relative", height: 40 + faser.length * 30 + 70, minWidth: 600 }}>
      {mnd.map((m) => m.x >= 0 && <div key={m.navn} style={{ position: "absolute", left: m.x, top: 0, bottom: 0, borderLeft: "1px dashed var(--border)", fontSize: 11, color: "var(--text-muted)", paddingLeft: 3 }}>{m.navn}</div>)}
      {faser.map((p, k) => <div key={p.a.uid} title={`${p.a.navn}: ${dTekst(p.b.start)} – ${dTekst(p.b.slutt)}`} style={{ position: "absolute", left: x(p.b.start), width: Math.max(6, x(p.b.slutt) - x(p.b.start) + 4), top: 22 + k * 30, height: 24, background: firmaFarge(p.a.firma ?? p.a.navn), borderRadius: 6, fontSize: 12, fontWeight: 700, padding: "3px 8px", boxSizing: "border-box", overflow: "hidden", whiteSpace: "nowrap" }}>{p.a.navn}</div>)}
      {mil.map((p, k) => <div key={p.a.uid} style={{ position: "absolute", left: x(p.b.start) - 6, top: 30 + faser.length * 30 + (k % 2) * 26, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", fontSize: 12 }}>
        <span style={{ width: 12, height: 12, background: "#0f172a", transform: "rotate(45deg)", display: "inline-block" }} /><span><b>{p.a.navn}</b> {dTekst(p.b.start)}</span></div>)}
    </div>
  </div>;
}

// Kalender: måned med aktivitetene som pågår hver dag
function KalenderVisning({ l, ber, synlige, mnd, setMnd, kal, velg }: { l: PlanAkt[]; ber: Beregnet[]; synlige: number[]; mnd: Date; setMnd: (d: Date) => void; kal: { erArbeidsdag: (s: string) => boolean; fri: Map<string, string> }; velg: (i: number) => void }) {
  const forste = new Date(mnd.getFullYear(), mnd.getMonth(), 1); const start = new Date(forste); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const dager = Array.from({ length: 42 }, (_, k) => new Date(start.getTime() + k * DAG));
  return <div className="card" style={{ margin: 0, display: "grid", gap: 8 }}>
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button className="secondary" onClick={() => setMnd(new Date(mnd.getFullYear(), mnd.getMonth() - 1, 1))}>◀</button>
      <b style={{ minWidth: 150, textAlign: "center", textTransform: "capitalize" }}>{mnd.toLocaleDateString("nb-NO", { month: "long", year: "numeric" })}</b>
      <button className="secondary" onClick={() => setMnd(new Date(mnd.getFullYear(), mnd.getMonth() + 1, 1))}>▶</button></div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0,1fr))", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
      {["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"].map((d) => <div key={d} style={{ background: "#0f172a", color: "#fff", fontSize: 12, fontWeight: 700, padding: 4 }}>{d}</div>)}
      {dager.map((d) => { const k = iso(d); const fri = kal.fri.get(k); const her = synlige.filter((i) => !ber[i].sammendrag && ber[i].start <= k && ber[i].slutt >= k && (kal.erArbeidsdag(k) || ber[i].milepael));
        return <div key={k} style={{ minHeight: 92, borderTop: "1px solid var(--border)", borderLeft: "1px solid var(--border)", padding: 3, background: d.getMonth() !== mnd.getMonth() ? "rgba(100,116,139,0.06)" : !kal.erArbeidsdag(k) ? "rgba(100,116,139,0.1)" : undefined, fontSize: 11, overflow: "hidden" }}>
          <div style={{ fontWeight: 700, color: k === iso(new Date()) ? "#dc2626" : undefined }}>{d.getDate()}{fri && <span style={{ fontWeight: 400, color: "#b91c1c" }}> {fri}</span>}</div>
          {her.slice(0, 5).map((i) => <div key={i} onClick={() => velg(i)} title={l[i].navn} style={{ cursor: "pointer", background: ber[i].milepael ? "#0f172a" : firmaFarge(l[i].firma), color: ber[i].milepael ? "#fff" : "#0f172a", borderRadius: 4, padding: "0 4px", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ber[i].milepael ? "◆ " : ""}{l[i].navn}</div>)}
          {her.length > 5 && <div style={{ color: "var(--text-muted)" }}>+{her.length - 5} til</div>}
        </div>; })}
    </div>
  </div>;
}

// Ressurser: ressursark (navn, type, maks %, timesats) og ressursbruk per uke med overbelastning
// 📥 Hent ressurser: firmaets lagrede ressursliste, ansatte i portalen, eller personene/firmaene i prosjektets brukergrupper (inkl. UE)
type NyRessurs = { navn: string; type: Ressurs["type"]; maks: number; sats: number; gruppe: string | null; kontaktId?: string | null };
function RessursHent({ prosjektId, har, lukk, legg }: { prosjektId: string; har: string[]; lukk: () => void; legg: (l: NyRessurs[]) => void }) {
  const [kilde, setKilde] = useState<"bibliotek" | "ansatte" | "grupper">("bibliotek"); const [l, setL] = useState<NyRessurs[] | null>(null); const [valgt, setValgt] = useState<Set<number>>(new Set()); const [somFirma, setSomFirma] = useState(true); const [feil, setFeil] = useState("");
  useEffect(() => { setL(null); setValgt(new Set()); setFeil(""); (async () => {
    if (kilde === "bibliotek") { const r0 = await api("/prosjekt-plan/bibliotek/ressurser"); const x = await r0.json().catch(() => ({})); setL(((x.ressurser ?? []) as NyRessurs[])); }
    else if (kilde === "ansatte") { const r0 = await api("/tilgjengelighet"); if (!r0.ok) { setFeil("Kunne ikke hente ansatte"); setL([]); return; } const x = await r0.json().catch(() => []);
      setL((Array.isArray(x) ? x : []).filter((k: any) => k.aktiv !== false && k.navn).map((k: any) => ({ navn: String(k.navn), type: "arbeid" as const, maks: Number(k.stilling) || 100, sats: 0, gruppe: k.fag || "Egne ansatte", kontaktId: String(k.kontaktId) }))); }
    else { const r0 = await api(`/prosjekter/${prosjektId}/grupper`); const g: any[] = r0.ok ? await r0.json().catch(() => []) : [];
      if (somFirma) { const m = new Map<string, NyRessurs>(); for (const x of g) { const f = String(x.firma || x.navn || "").trim(); if (f && !m.has(f.toLowerCase())) m.set(f.toLowerCase(), { navn: f, type: "arbeid", maks: 100, sats: 0, gruppe: x.navn && x.navn !== f ? x.navn : null }); } setL([...m.values()]); }
      else setL(g.flatMap((x) => (x.medlemmer ?? []).map((p: any) => ({ navn: String(p.navn), type: "arbeid" as const, maks: 100, sats: 0, gruppe: p.firma || x.firma || x.navn || null })))); }
  })().catch(() => { setFeil("Kunne ikke hente"); setL([]); }); }, [kilde, somFirma, prosjektId]);
  const vis = l ?? []; const settMaks = (i: number, v: number) => setL((x) => (x ?? []).map((q, k) => (k === i ? { ...q, maks: v } : q)));
  return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 950, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={lukk}>
    <div className="card" style={{ width: "min(640px, 96vw)", maxHeight: "86vh", margin: 0, display: "grid", gap: 10, gridTemplateRows: "auto auto 1fr auto", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ flex: 1, fontSize: 16 }}>📥 Hent ressurser</b><button className="secondary" onClick={lukk}>✕</button></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {([["bibliotek", "💾 Firmaets ressursliste"], ["ansatte", "👥 Ansatte"], ["grupper", "🏗 Prosjektets brukergrupper (inkl. UE)"]] as const).map(([k, t]) => <button key={k} className={kilde === k ? undefined : "secondary"} onClick={() => setKilde(k)}>{t}</button>)}
        {kilde === "grupper" && <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: "auto" }} checked={somFirma} onChange={(e) => setSomFirma(e.target.checked)} /> Ett firma = én ressurs</label>}
      </div>
      <div style={{ overflow: "auto", border: "1px solid var(--border)", borderRadius: 8 }}>
        {l === null ? <div style={{ padding: 10 }}>Henter …</div> : !vis.length ? <div style={{ padding: 10, fontSize: 13, color: "var(--text-muted)" }}>{feil || (kilde === "bibliotek" ? "Firmaets ressursliste er tom. Bygg ressursene i en plan og trykk «💾 Lagre i firmaets ressursliste»." : "Ingen å hente.")}</div>
          : <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}><thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}><th style={{ padding: 6 }}><input type="checkbox" style={{ width: "auto" }} checked={valgt.size === vis.length} onChange={(e) => setValgt(e.target.checked ? new Set(vis.map((_, i) => i)) : new Set())} /></th><th>Navn</th><th>Gruppe / firma</th><th>Maks %</th><th></th></tr></thead>
            <tbody>{vis.map((q, i) => { const finnes = har.includes(q.navn.toLowerCase()); return <tr key={i} style={{ borderTop: "1px solid var(--border)", opacity: finnes ? 0.5 : 1 }}>
              <td style={{ padding: 6 }}><input type="checkbox" style={{ width: "auto" }} disabled={finnes} checked={valgt.has(i)} onChange={(e) => setValgt((v) => { const n = new Set(v); if (e.target.checked) n.add(i); else n.delete(i); return n; })} /></td>
              <td>{q.navn}</td><td style={{ color: "var(--text-muted)" }}>{q.gruppe ?? ""}</td>
              <td><input type="number" min={0} max={1000} value={q.maks} onChange={(e) => settMaks(i, Math.max(0, Number(e.target.value) || 0))} style={{ width: 70, fontSize: 13, padding: "2px 6px" }} title="Stillingsprosent / tilgjengelighet – f.eks. 50 for halv stilling" /></td>
              <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{finnes ? "finnes i planen" : ""}</td></tr>; })}</tbody></table>}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}><span style={{ flex: 1, fontSize: 12, color: "var(--text-muted)" }}>Maks % = hvor mye personen er tilgjengelig (50 = halv stilling). Ressurser som allerede finnes i planen, hoppes over.</span>
        <button className="secondary" onClick={lukk}>Avbryt</button><button disabled={!valgt.size} onClick={() => { legg(vis.filter((_, i) => valgt.has(i))); lukk(); }}>Legg til {valgt.size || ""}</button></div>
    </div></div>;
}
function RessursVisning({ d, ber, kan, kal, endre, prosjektId }: { d: PlanData; ber: Beregnet[]; kan: boolean; kal: { dato: (n: number) => string }; endre: (f: (d: PlanData) => PlanData) => void; prosjektId: string }) {
  const [hentApen, setHentApen] = useState(false); const [bibMelding, setBibMelding] = useState("");
  // Tilgjengelighet: ansatte fra Ansatte (stilling, turnus, fravær), andre ressurser har sin egen (🗓)
  const [ansTilgj, setAnsTilgj] = useState<Map<string, Tilgj>>(new Map()); const [tilgjFor, setTilgjFor] = useState<number | null>(null);
  useEffect(() => { api("/tilgjengelighet").then((r0) => (r0.ok ? r0.json() : [])).then((x: any[]) => setAnsTilgj(new Map((Array.isArray(x) ? x : []).map((y) => [y.kontaktId, { stilling: y.stilling, turnus: y.turnus, fravaer: y.fravaer ?? [], arbeidstid: y.arbeidstid ?? null }])))).catch(() => {}); }, []);
  const tilgjAv = (q: Ressurs): Tilgj | undefined => (q.kontaktId ? ansTilgj.get(q.kontaktId) : (q.tilgj as Tilgj | null | undefined) ?? undefined);
  const dagMaks = (q: Ressurs, k: number) => tilgjengelig(tilgjAv(q), q.maks || 100, kal.dato(k), d.timerPerDag || 7.5);
  // Ressurskalendere (som i MS Project) fra arbeidstid, turnus og godkjent fravær: aktiviteter med én slik ressurs planlegges etter personens kalender
  const brukTilgjKalendere = () => {
    if (!d.kalenderTid) { alert("Ressurskalendere regner i timer. Slå på «🕐 Planlegg i timer» under Prosjekt først."); return; }
    const std = d.timerPerDag || 7.5; const helg = d.kalenderTid.unntak.filter((u) => !u.tider.length); const start = new Date(d.prosjektStart + "T12:00:00Z"); start.setUTCDate(start.getUTCDate() - 31);
    const iv = (h: number): [number, number][] => { const m = Math.round(Math.max(0, Math.min(24, h)) * 60); return !m ? [] : m <= 360 ? [[420, Math.min(1440, 420 + m)]] : [[420, 660], [690, Math.min(1440, 690 + m - 240)]]; };
    const nye: { uid: number; navn: string; uker: Record<number, [number, number][]>; unntak: { fra: string; til: string; tider: [number, number][] }[] }[] = []; const kobling = new Map<number, number>();
    for (const q of l) { if (q.type !== "arbeid") continue; const t = tilgjAv(q); if (!t) continue;
      const uker: Record<number, [number, number][]> = {}; for (let wd = 0; wd < 7; wd++) { const i = (wd + 6) % 7; const e = t.arbeidstid?.[i]; uker[wd] = iv(e != null ? e : i < 5 ? std : 0); }
      const unntak = [...helg.map((u) => ({ ...u, tider: [] as [number, number][] }))]; const x = new Date(start);
      for (let n = 0; n < 1200; n++, x.setUTCDate(x.getUTCDate() + 1)) { const dt = x.toISOString().slice(0, 10); if (tilgjengelig(t, 100, dt).p === 0 && !unntak.some((u) => u.fra <= dt && dt <= u.til)) unntak.push({ fra: dt, til: dt, tider: [] }); }
      const uid = 1000 + q.uid; nye.push({ uid, navn: `👤 ${q.navn}`, uker, unntak: unntak.sort((a, b) => a.fra.localeCompare(b.fra)) }); kobling.set(q.uid, uid); }
    if (!nye.length) { alert("Ingen arbeidsressurser har arbeidstid eller tilgjengelighet lagt inn (fra Ansatte eller 🗓 i ressursarket)."); return; }
    endre((x) => ({ ...x, kalendere: [...(x.kalendere ?? []).filter((k) => !(k.uid >= 1000 && String(k.navn).startsWith("👤 "))), ...(nye as any)], ressurser: (x.ressurser ?? []).map((q) => (kobling.has(q.uid) ? { ...q, kalender: kobling.get(q.uid)! } : q)) }));
    alert(`${nye.length} ressurser har fått egen kalender fra arbeidstid, turnus og fravær. Aktiviteter med én av disse ressursene planlegges nå etter personens kalender, og ressursutjevning tar hensyn til den.`);
  };
  const l = d.ressurser ?? []; const bruk = ressursbruk(d, ber);
  const settR = (uid: number, del: Partial<Ressurs>) => endre((x) => ({ ...x, ressurser: (x.ressurser ?? []).map((q) => (q.uid === uid ? { ...q, ...del } : q)) }));
  const nyR = () => endre((x) => { const u = x.nesteRessurs ?? Math.max(0, ...(x.ressurser ?? []).map((q) => q.uid)) + 1; return { ...x, ressurser: [...(x.ressurser ?? []), { uid: u, navn: "Ny ressurs", type: "arbeid", maks: 100, sats: 0 }], nesteRessurs: u + 1 }; });
  const slettR = (q: Ressurs) => { if (!confirm(`Slette ressursen «${q.navn}»? Tildelingene fjernes fra aktivitetene.`)) return; endre((x) => ({ ...x, ressurser: (x.ressurser ?? []).filter((y) => y.uid !== q.uid), aktiviteter: x.aktiviteter.map((a) => ({ ...a, tildelinger: (a.tildelinger ?? []).filter((t) => t.ressurs !== q.uid) })) })); };
  // uker med belastning (høyeste dag i uka) per ressurs
  const alle = [...bruk.values()].flatMap((m) => [...m.keys()]); const fra = alle.length ? Math.min(...alle) : 0, til = alle.length ? Math.max(...alle) : -1;
  const uker: { navn: string; dager: number[] }[] = []; for (let k = fra; k <= til; k++) { const dt = fraIso(kal.dato(k)); const t = new Date(dt); t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)); const f = new Date(t.getFullYear(), 0, 4); const u = 1 + Math.round(((t.getTime() - f.getTime()) / DAG - 3 + ((f.getDay() + 6) % 7)) / 7); const n = `${u}`; if (!uker.length || uker[uker.length - 1].navn !== n) uker.push({ navn: n, dager: [] }); uker[uker.length - 1].dager.push(k); }
  const tf = useMemo(() => timefordeling(d, ber, kal), [d, ber, kal]); const [satsFor, setSatsFor] = useState<number | null>(null);
  const timer = (uid: number) => tf.reduce((t, x) => t + (x.ressurs === uid ? x.timer : 0), 0);
  const inp: CSSProperties = { fontSize: 13, padding: "3px 6px" };
  return <div style={{ display: "grid", gap: 10 }}>
    <div className="card" style={{ margin: 0, display: "grid", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b>👷 Ressursark</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Arbeid = folk/maskiner (timer × sats). Materiale/kostnad = antall × pris. Tildel på aktivitetene under ℹ Detaljer.</span>{kan && <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}><button onClick={nyR}>＋ Ressurs</button><button className="secondary" onClick={() => setHentApen(true)} title="Hent fra firmaets ressursliste, ansatte eller prosjektets brukergrupper">📥 Hent ressurser …</button>
        {kan && <button className="secondary" disabled={!l.length} title="Gi hver arbeidsressurs egen kalender fra arbeidstid per dag, turnus og godkjent fravær (fra Ansatte eller 🗓) – som ressurskalendere i MS Project" onClick={brukTilgjKalendere}>🗓 Bruk arbeidstid og tilgjengelighet</button>}
        <button className="secondary" disabled={!l.length} title="Lagre ressursene i firmaets ressursliste, så de kan hentes inn i nye planer" onClick={async () => { const r0 = await api("/prosjekt-plan/bibliotek/ressurser", { method: "POST", body: JSON.stringify({ ressurser: l }) }); const x = await r0.json().catch(() => ({})); setBibMelding(r0.ok ? `✓ Lagret – firmaets ressursliste har ${x.antall} ressurser` : x.feil ?? "Kunne ikke lagre"); }}>💾 Lagre i firmaets ressursliste</button></span>}</div>
      {bibMelding && <span style={{ fontSize: 12, color: "#16a34a" }}>{bibMelding}</span>}
      {satsFor !== null && (() => { const q = l.find((x) => x.uid === satsFor); return q ? <SatserDialog r={q} kan={kan} sett={(satser) => settR(q.uid, { satser })} lukk={() => setSatsFor(null)} /> : null; })()}
      {tilgjFor !== null && (() => { const q = l.find((x) => x.uid === tilgjFor); if (!q) return null; const fraAnsatt = !!q.kontaktId; const t = tilgjAv(q) ?? tomTilgj();
        return <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 950, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setTilgjFor(null)}>
          <div className="card" style={{ width: "min(560px, 96vw)", margin: 0, display: "grid", gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ flex: 1, fontSize: 16 }}>🗓 Tilgjengelighet – {q.navn}</b><button className="secondary" onClick={() => setTilgjFor(null)}>✕</button></div>
            {fraAnsatt ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Personen er hentet fra Ansatte. Stilling, turnus og fravær endres der (Ansatte → Åpne → Tilgjengelighet) og gjelder i alle planer.</span>
              : <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Gjelder denne ressursen i planen – f.eks. et innleid lag som går 4 uker på og 4 uker fri. Lagres i firmaets ressursliste med «💾 Lagre i firmaets ressursliste».</span>}
            <TilgjSkjema verdi={t} kanEndre={kan && !fraAnsatt} visType={!fraAnsatt} sett={(x) => settR(q.uid, { tilgj: x, maks: x.stilling })} />
            {!fraAnsatt && kan && q.tilgj && <div><button className="secondary" onClick={() => { settR(q.uid, { tilgj: null }); setTilgjFor(null); }}>Fjern turnus og fravær</button></div>}
          </div></div>; })()}
      {hentApen && <RessursHent prosjektId={prosjektId} har={l.map((q) => q.navn.toLowerCase())} lukk={() => setHentApen(false)} legg={(nye) => endre((x) => { let u = x.nesteRessurs ?? Math.max(0, ...(x.ressurser ?? []).map((q) => q.uid)) + 1; const finnes = new Set((x.ressurser ?? []).map((q) => q.navn.toLowerCase()));
        const til = nye.filter((q) => !finnes.has(q.navn.toLowerCase())).map((q) => ({ ...q, uid: u++ })); return { ...x, ressurser: [...(x.ressurser ?? []), ...til], nesteRessurs: u }; })} />}
      {!l.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Ingen ressurser ennå.</span> : <table style={{ borderCollapse: "collapse", fontSize: 13 }}><thead><tr>{["Navn", "Type", "Gruppe", "Maks %", "Sats (kr)", "Timer", "Kostnad", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: 4, borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
        <tbody>{l.map((q) => { const over = [...(bruk.get(q.uid)?.entries() ?? [])].some(([k, v]) => v > dagMaks(q, k).p); return <tr key={q.uid}>
          <td style={{ padding: 3 }}>{kan ? <input style={inp} value={q.navn} onChange={(e) => settR(q.uid, { navn: e.target.value })} /> : q.navn}{over && <span title="Overbelastet" style={{ color: "#dc2626", marginLeft: 4 }}>⚠</span>}</td>
          <td style={{ padding: 3 }}>{kan ? <select style={inp} value={q.type} onChange={(e) => settR(q.uid, { type: e.target.value as Ressurs["type"] })}><option value="arbeid">Arbeid</option><option value="materiale">Materiale</option><option value="kostnad">Kostnad</option></select> : q.type}</td>
          <td style={{ padding: 3 }}>{kan ? <input style={inp} value={q.gruppe ?? ""} onChange={(e) => settR(q.uid, { gruppe: e.target.value || null })} /> : q.gruppe}</td>
          <td style={{ padding: 3 }}>{q.kontaktId && ansTilgj.get(q.kontaktId) ? <span title="Stillingsprosent fra Ansatte">{ansTilgj.get(q.kontaktId)!.stilling} % 👤</span> : kan ? <input style={{ ...inp, width: 70 }} type="number" min={0} value={q.maks} onChange={(e) => settR(q.uid, { maks: Math.max(0, Number(e.target.value) || 0) })} /> : q.maks}</td>
          <td style={{ padding: 3 }}>{kan ? <input style={{ ...inp, width: 90 }} type="number" min={0} value={q.sats} onChange={(e) => settR(q.uid, { sats: Math.max(0, Number(e.target.value) || 0) })} /> : q.sats}</td>
          <td style={{ padding: 3 }}>{Math.round(timer(q.uid)) || ""}</td>
          <td style={{ padding: 3 }}>{(() => { const k = q.type === "arbeid" ? tf.reduce((t, x) => t + (x.ressurs === q.uid ? x.kost : 0), 0) : ber.reduce((t, b, i) => t + (b.sammendrag ? 0 : (d.aktiviteter[i].tildelinger ?? []).filter((x) => x.ressurs === q.uid).reduce((s, x) => s + (x.enheter || 0) * (q.sats || 0), 0)), 0); return k ? `${Math.round(k).toLocaleString("nb-NO")} kr` : ""; })()}</td>
          <td style={{ padding: 3, whiteSpace: "nowrap" }}>{q.type === "arbeid" && <button className="secondary" style={{ fontSize: 11, padding: "2px 6px", marginRight: 4, opacity: q.satser?.length ? 1 : 0.6 }} title="Timesatser fra en dato (f.eks. lønnsoppgjør)" onClick={() => setSatsFor(q.uid)}>💱{q.satser?.length ? ` ${q.satser.length}` : ""}</button>}<button className="secondary" style={{ fontSize: 11, padding: "2px 6px", marginRight: 4, opacity: tilgjAv(q) ? 1 : 0.6 }} title={q.kontaktId ? "Tilgjengelighet fra Ansatte (stilling, turnus, fravær)" : "Tilgjengelighet: turnus og fravær"} onClick={() => setTilgjFor(q.uid)}>🗓{tilgjAv(q)?.turnus ? ` ${tilgjAv(q)!.turnus!.pa}/${tilgjAv(q)!.turnus!.av}` : ""}</button>{kan && <button className="secondary" style={{ fontSize: 11, padding: "2px 6px", color: "#dc2626" }} onClick={() => slettR(q)}>Slett</button>}</td></tr>; })}</tbody></table>}
    </div>
    {l.length > 0 && uker.length > 0 && <div className="card" style={{ margin: 0, display: "grid", gap: 6, overflowX: "auto" }}>
      <b>Ressursbruk per uke</b><span style={{ fontSize: 12, color: "var(--text-muted)" }}>Høyeste belastning en dag i uka, i % av ressursen. Rødt = mer enn maks (overbelastet).</span>
      <table style={{ borderCollapse: "collapse", fontSize: 12 }}><thead><tr><th style={{ textAlign: "left", padding: 4 }}>Ressurs</th>{uker.map((u) => <th key={u.navn + u.dager[0]} style={{ padding: 4, minWidth: 38 }}>Uke {u.navn}</th>)}</tr></thead>
        <tbody>{l.filter((q) => q.type === "arbeid").map((q) => <tr key={q.uid}><td style={{ padding: 4, whiteSpace: "nowrap" }}>{q.navn}</td>{uker.map((u) => { const dg = u.dager.map((k) => ({ v: bruk.get(q.uid)?.get(k) ?? 0, m: dagMaks(q, k) })); const v = Math.max(0, ...dg.map((x) => x.v)); const over = dg.some((x) => x.v > x.m.p); const fri = dg.every((x) => x.m.p === 0); const grunn = dg.find((x) => x.m.grunn)?.m.grunn ?? null; const pafri = dg.some((x) => x.v > 0 && x.m.p === 0);
          return <td key={u.navn + u.dager[0]} title={[v ? `${v} % (tilgjengelig ${Math.max(...dg.map((x) => x.m.p))} %)` : "", grunn ? `${grunn}${fri ? "" : " deler av uka"}` : "", pafri ? "⚠ Satt opp på dager med fri/fravær" : ""].filter(Boolean).join(" · ")} style={{ padding: 4, textAlign: "center", background: over ? "#fecaca" : v ? "#dcfce7" : fri ? "#e5e7eb" : grunn ? "#f3f4f6" : undefined, color: over ? "#b91c1c" : fri && !v ? "#6b7280" : undefined, fontWeight: over ? 700 : 400, border: "1px solid var(--border)", fontSize: !v && grunn ? 10 : undefined }}>{v ? `${v}%${pafri ? " ⚠" : ""}` : fri ? (grunn === "Fri (turnus)" ? "fri" : grunn?.toLowerCase()) : ""}</td>; })}</tr>)}</tbody></table>
    </div>}
  </div>;
}

// Detaljer for én aktivitet (som «Aktivitetsinformasjon» i MS Project)
function Detaljer({ a, b, ressurser, lukk, lagre }: { a: PlanAkt; b: Beregnet; ressurser: Ressurs[]; lukk: () => void; lagre: (del: Partial<PlanAkt>) => void }) {
  const bg = begrensningAv(a); const [d, setD] = useState({ navn: a.navn, varighet: a.varighet, begrensning: bg.type, dato: bg.dato ?? "", frist: a.frist ?? "", ferdig: a.ferdig || 0, faktiskStart: a.faktiskStart ?? "", faktiskSlutt: a.faktiskSlutt ?? "", firma: a.firma ?? "", notat: a.notat ?? "", fastKostnad: a.fastKostnad ?? 0, inaktiv: !!a.inaktiv, tildelinger: a.tildelinger ?? [] }); const [msp, setMsp] = useState<MspFelt>(() => mspFeltFra(a));
  const f: CSSProperties = { display: "grid", gap: 3, fontSize: 13 };
  function ok() { lagre({ navn: d.navn, varighet: Math.max(0, Number(d.varighet) || 0), begrensning: d.begrensning as Begrensning, begrensningDato: d.begrensning === "ASAP" ? null : d.dato || null, start: d.begrensning === "SNET" ? d.dato || null : null,
    frist: d.frist || null, ferdig: Math.min(100, Math.max(0, Number(d.ferdig) || 0)), faktiskStart: d.faktiskStart || null, faktiskSlutt: d.faktiskSlutt || null, firma: d.firma || null, notat: d.notat || null, fastKostnad: Number(d.fastKostnad) || null, inaktiv: d.inaktiv, tildelinger: d.tildelinger.filter((t) => t.ressurs), ...mspFeltTil(msp) }); lukk(); }
  return <div onClick={lukk} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "grid", placeItems: "center", padding: 16 }}>
    <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(720px, 100%)", maxHeight: "90vh", overflowY: "auto", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center" }}><b style={{ fontSize: 16 }}>ℹ {b.wbs} {a.navn}</b><span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" }}>{dTekst(b.start)} – {dTekst(b.slutt)} · slakk {b.slakk < 9999 ? `${b.slakk}d` : "–"}{b.kritisk ? " · kritisk" : ""}</span></div>
      {b.konflikt && <div style={{ background: "#fee2e2", color: "#b91c1c", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}>⚠ {b.konflikt}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
        <label style={f}>Navn<input value={d.navn} onChange={(e) => setD({ ...d, navn: e.target.value })} /></label>
        {!b.sammendrag && <label style={f}>Varighet (arbeidsdager, 0 = milepæl)<input type="number" min={0} value={d.varighet} onChange={(e) => setD({ ...d, varighet: Number(e.target.value) })} /></label>}
        {!b.sammendrag && <label style={f}>Begrensning<select value={d.begrensning} onChange={(e) => setD({ ...d, begrensning: e.target.value as Begrensning })}>{BEGRENSNINGER.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>}
        {!b.sammendrag && d.begrensning !== "ASAP" && <label style={f}>Begrensningsdato<input type="date" value={d.dato} onChange={(e) => setD({ ...d, dato: e.target.value })} /></label>}
        <label style={f}>Frist (varsel hvis slutt er senere)<input type="date" value={d.frist} onChange={(e) => setD({ ...d, frist: e.target.value })} /></label>
        {!b.sammendrag && <label style={f}>Fremdrift %<input type="number" min={0} max={100} value={d.ferdig} onChange={(e) => setD({ ...d, ferdig: Number(e.target.value) })} /></label>}
        {!b.sammendrag && <label style={f}>Faktisk start<input type="date" value={d.faktiskStart} onChange={(e) => setD({ ...d, faktiskStart: e.target.value })} /></label>}
        {!b.sammendrag && <label style={f}>Faktisk slutt<input type="date" value={d.faktiskSlutt} onChange={(e) => setD({ ...d, faktiskSlutt: e.target.value })} /></label>}
        {!b.sammendrag && <label style={f}>Fag/firma<input value={d.firma} onChange={(e) => setD({ ...d, firma: e.target.value })} /></label>}
        {!b.sammendrag && <label style={f}>Fast kostnad (kr)<input type="number" min={0} value={d.fastKostnad} onChange={(e) => setD({ ...d, fastKostnad: Number(e.target.value) })} /></label>}
      </div>
      {!b.sammendrag && <div style={{ display: "grid", gap: 6 }}><b style={{ fontSize: 13 }}>Ressurser</b>
        {d.tildelinger.map((t, k) => <div key={k} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <select value={t.ressurs} onChange={(e) => setD({ ...d, tildelinger: d.tildelinger.map((x, y) => (y === k ? { ...x, ressurs: Number(e.target.value) } : x)) })} style={{ flex: 1 }}><option value={0}>Velg ressurs …</option>{ressurser.map((q) => <option key={q.uid} value={q.uid}>{q.navn}</option>)}</select>
          <input type="number" min={0} value={t.enheter} onChange={(e) => setD({ ...d, tildelinger: d.tildelinger.map((x, y) => (y === k ? { ...x, enheter: Number(e.target.value) } : x)) })} style={{ width: 90 }} title={ressurser.find((q) => q.uid === t.ressurs)?.type === "arbeid" ? "Prosent (100 = én person hele dagen)" : "Antall"} />
          <span style={{ fontSize: 12, color: "var(--text-muted)", width: 40 }}>{ressurser.find((q) => q.uid === t.ressurs)?.type === "arbeid" ? "%" : "stk"}</span>
          {ressurser.find((q) => q.uid === t.ressurs)?.type === "arbeid" && <KonturVelger verdi={t.kontur} sett={(kv) => setD({ ...d, tildelinger: d.tildelinger.map((x, y) => (y === k ? { ...x, kontur: kv } : x)) })} />}
          <button className="secondary" style={{ fontSize: 11, padding: "2px 6px" }} onClick={() => setD({ ...d, tildelinger: d.tildelinger.filter((_, y) => y !== k) })}>✕</button></div>)}
        {ressurser.length ? <div><button className="secondary" style={{ fontSize: 12 }} onClick={() => setD({ ...d, tildelinger: [...d.tildelinger, { ressurs: 0, enheter: 100 }] })}>＋ Tildel ressurs</button></div> : <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Legg inn ressurser under 👷 Ressurser først.</span>}
      </div>}
      <MspDetaljFelter v={msp} sett={setMsp} sammendrag={b.sammendrag} varighet={Number(d.varighet) || 0} />
      <label style={f}>Notat<textarea rows={3} value={d.notat} onChange={(e) => setD({ ...d, notat: e.target.value })} /></label>
      {!b.sammendrag && <label style={{ display: "flex", gap: 6, fontSize: 13, alignItems: "center" }}><input type="checkbox" checked={d.inaktiv} onChange={(e) => setD({ ...d, inaktiv: e.target.checked })} style={{ width: "auto" }} />Inaktiv (beholdes i planen, men påvirker ikke datoene)</label>}
      <div style={{ display: "flex", gap: 8 }}><button onClick={ok}>Lagre</button><button className="secondary" onClick={lukk}>Avbryt</button></div>
    </div>
  </div>;
}


// Én gruppe i båndet (som i MS Project): knappene over, navnet under
function Gruppe({ navn, children }: { navn: string; children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 4, padding: "2px 10px", borderRight: "1px solid var(--border)" }}>
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>{children}</div>
    <div style={{ fontSize: 10, color: "var(--text-muted)", textAlign: "center", letterSpacing: 0.3 }}>{navn}</div>
  </div>;
}

// Valg ved «Rediger plan» og «Hent fra fila på nytt»: hva som skal hentes inn fra fila
function ValgVindu({ modus, sti, felter, laster, ok, lukk }: { modus: "ny" | "hent"; sti: string; felter: { key: string; navn: string }[]; laster: boolean; ok: (v: Record<string, unknown>) => void; lukk: () => void }) {
  const VALG: [string, string, string][] = [["avhengigheter", "Avhengigheter (forgjengere)", "Uten: datoene fra fila låses som «ikke før»"], ["begrensninger", "Begrensninger og frister", ""], ["ressurser", "Ressurser og tildelinger", ""], ["kalender", "Kalender (fridager fra fila)", ""],
    ["basis", "Basisplan", ""], ["fremdrift", "Fremdrift (%, faktisk start og slutt)", ""], ["notater", "Notater", ""], ["firma", "Fag/firma (ressursnavn)", ""]];
  const [v, setV] = useState<Record<string, boolean>>(() => Object.fromEntries(VALG.map(([k]) => [k, true]))); const [f, setF] = useState<string[]>(felter.map((x) => x.key));
  return <div onClick={lukk} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
    <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(620px, 100%)", maxHeight: "90vh", overflowY: "auto", display: "grid", gap: 10 }}>
      <b style={{ fontSize: 16 }}>{modus === "ny" ? "✏️ Rediger plan – hva skal hentes fra fila?" : "⟳ Hent fra fila på nytt"}</b>
      <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{sti}. Aktiviteter, hierarki, varighet og datoer hentes alltid. Fila i Prosjektfiler endres ikke.{modus === "hent" ? " Planen slik den er nå lagres først i versjonsloggen." : ""}</span>
      <div style={{ display: "grid", gap: 6 }}>{VALG.map(([k, n, h]) => <label key={k} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14 }}><input type="checkbox" checked={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} style={{ width: "auto", marginTop: 3 }} /><span>{n}{h && <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)" }}>{h}</span>}</span></label>)}</div>
      {felter.length > 0 && <div style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ fontSize: 13 }}>🏷 Egne felt fra fila (samme som i Fremdriftsplaner)</b><button className="secondary" style={{ fontSize: 11, padding: "2px 8px", marginLeft: "auto" }} onClick={() => setF(f.length === felter.length ? [] : felter.map((x) => x.key))}>{f.length === felter.length ? "Ingen" : "Alle"}</button></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 4 }}>{felter.map((x) => <label key={x.key} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={f.includes(x.key)} onChange={(e) => setF(e.target.checked ? [...f, x.key] : f.filter((y) => y !== x.key))} style={{ width: "auto" }} />{x.navn}</label>)}</div>
      </div>}
      {!felter.length && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Egne felt vises her når planen er åpnet under «Fremdriftsplaner (filer)».</span>}
      <div style={{ display: "flex", gap: 8 }}><button disabled={laster} onClick={() => ok({ ...v, felter: f })}>{laster ? "Leser fila …" : modus === "ny" ? "Åpne for redigering" : "Hent fra fila"}</button><button className="secondary" onClick={lukk}>Avbryt</button></div>
    </div>
  </div>;
}

// Rapporter (som MS Projects Rapport-fane): oversikt, kommende, forsinkede, kritiske, ressurser og kostnad – med utskrift
function Rapport({ type, d, ber, basis }: { type: string; d: PlanData; ber: Beregnet[]; basis: Record<string, { s: string; e: string }> | null; skrivUt?: () => void }) {
  const ref = useRef<HTMLDivElement>(null); const l = d.aktiviteter; const idag = iso(new Date());
  const lov = l.map((a, i) => ({ a, b: ber[i], i })).filter((x) => !x.b.sammendrag && !x.a.inaktiv);
  const kr = (n: number) => `${Math.round(n).toLocaleString("nb-NO")} kr`;
  const avvik = (x: { a: PlanAkt; b: Beregnet }) => { const bs = basis?.[x.a.uid]; return bs ? Math.round((fraIso(x.b.slutt).getTime() - fraIso(bs.e).getTime()) / DAG) : null; };
  const tittel: Record<string, string> = { oversikt: "Prosjektoversikt", kommende: "Kommende aktiviteter (neste 14 dager)", forsinket: "Forsinkede aktiviteter", kritiske: "Kritiske aktiviteter", ressurser: "Ressursoversikt", kostnad: "Kostnadsoversikt" };
  const th: CSSProperties = { textAlign: "left", padding: "4px 6px", borderBottom: "2px solid #0f172a", fontSize: 12 }; const td: CSSProperties = { padding: "4px 6px", borderBottom: "1px solid #e2e8f0", fontSize: 12 };
  const tabell = (rader: { a: PlanAkt; b: Beregnet }[], ekstra?: (x: { a: PlanAkt; b: Beregnet }) => string, ekstraNavn?: string) => <table style={{ borderCollapse: "collapse", width: "100%" }}><thead><tr><th style={th}>WBS</th><th style={th}>Aktivitet</th><th style={th}>Fag/firma</th><th style={th}>Start</th><th style={th}>Slutt</th><th style={th}>%</th>{ekstraNavn && <th style={th}>{ekstraNavn}</th>}</tr></thead>
    <tbody>{rader.map(({ a, b }) => <tr key={a.uid}><td style={td}>{b.wbs}</td><td style={td}>{a.navn}</td><td style={td}>{a.firma ?? ""}</td><td style={td}>{dTekst(b.start)}</td><td style={td}>{dTekst(b.slutt)}</td><td style={td}>{a.ferdig || 0}</td>{ekstraNavn && <td style={td}>{ekstra!({ a, b })}</td>}</tr>)}</tbody></table>;
  const slutt = ber.length ? ber.reduce((m, b) => (b.slutt > m ? b.slutt : m), ber[0].slutt) : "";
  const vekt = lov.reduce((t, x) => t + Math.max(1, x.b.ef - x.b.es + 1), 0); const ferdig = vekt ? Math.round(lov.reduce((t, x) => t + Math.max(1, x.b.ef - x.b.es + 1) * (x.a.ferdig || 0), 0) / vekt) : 0;
  let innhold: React.ReactNode = null;
  if (type === "oversikt") innhold = <div style={{ display: "grid", gap: 12 }}>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>{[["Start", dTekst(d.prosjektStart)], ["Slutt", dTekst(slutt)], ["Fullført", `${ferdig} %`], ["Aktiviteter", String(lov.length)], ["Milepæler", String(lov.filter((x) => x.b.milepael).length)], ["Kritiske", String(lov.filter((x) => x.b.kritisk).length)], ["Forsinket (basis)", String(lov.filter((x) => (avvik(x) ?? 0) > 0).length)], ["Med konflikt", String(lov.filter((x) => x.b.konflikt).length)]].map(([n, v]) => <div key={n} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#64748b" }}>{n}</div><div style={{ fontSize: 20, fontWeight: 800 }}>{v}</div></div>)}</div>
    <b>Milepæler</b>{tabell(lov.filter((x) => x.b.milepael))}
    <b>Hovedfaser</b>{tabell(l.map((a, i) => ({ a, b: ber[i] })).filter((x) => x.a.niva === 0 && x.b.sammendrag))}</div>;
  if (type === "kommende") { const til = iso(new Date(Date.now() + 14 * DAG)); innhold = tabell(lov.filter((x) => (x.a.ferdig || 0) < 100 && x.b.start <= til && x.b.slutt >= idag).sort((a, b) => a.b.start.localeCompare(b.b.start))); }
  if (type === "forsinket") innhold = tabell(lov.filter((x) => ((x.a.ferdig || 0) < 100 && x.b.slutt < idag) || (avvik(x) ?? 0) > 0).sort((a, b) => a.b.slutt.localeCompare(b.b.slutt)), (x) => { const v = avvik(x); return `${x.b.slutt < idag && (x.a.ferdig || 0) < 100 ? "Skulle vært ferdig" : ""}${v && v > 0 ? ` +${v} dager mot basis` : ""}`.trim(); }, "Avvik");
  if (type === "kritiske") innhold = tabell(lov.filter((x) => x.b.kritisk), (x) => `${x.b.slakk} d`, "Slakk");
  if (type === "ressurser") { const res = d.ressurser ?? []; innhold = !res.length ? <span>Ingen ressurser i planen.</span> : <table style={{ borderCollapse: "collapse", width: "100%" }}><thead><tr><th style={th}>Ressurs</th><th style={th}>Type</th><th style={th}>Aktiviteter</th><th style={th}>Timer</th><th style={th}>Kostnad</th><th style={th}>Overbelastet</th></tr></thead><tbody>{res.map((q) => { const t = lov.filter((x) => (x.a.tildelinger ?? []).some((y) => y.ressurs === q.uid)); const timer = t.reduce((s, x) => s + (x.b.milepael ? 0 : (x.b.ef - x.b.es + 1) * (d.timerPerDag || 8) * ((x.a.tildelinger ?? []).find((y) => y.ressurs === q.uid)?.enheter ?? 0) / 100), 0); const bruk = ressursbruk(d, ber).get(q.uid); const over = bruk ? [...bruk.values()].some((v) => v > (q.maks || 100)) : false;
    return <tr key={q.uid}><td style={td}>{q.navn}</td><td style={td}>{q.type}</td><td style={td}>{t.length}</td><td style={td}>{Math.round(timer)}</td><td style={td}>{q.type === "arbeid" && q.sats ? kr(timer * q.sats) : ""}</td><td style={{ ...td, color: over ? "#b91c1c" : undefined }}>{over ? "Ja" : "Nei"}</td></tr>; })}</tbody></table>; }
  if (type === "kostnad") innhold = <table style={{ borderCollapse: "collapse", width: "100%" }}><thead><tr><th style={th}>WBS</th><th style={th}>Aktivitet</th><th style={th}>Timer</th><th style={th}>Kostnad</th></tr></thead><tbody>{l.map((a, i) => ({ a, b: ber[i] })).filter((x) => x.b.kostnad || x.b.sammendrag).map(({ a, b }) => <tr key={a.uid} style={{ fontWeight: b.sammendrag ? 700 : 400 }}><td style={td}>{b.wbs}</td><td style={{ ...td, paddingLeft: 6 + a.niva * 12 }}>{a.navn}</td><td style={td}>{b.timer ? Math.round(b.timer) : ""}</td><td style={td}>{b.kostnad ? kr(b.kostnad) : ""}</td></tr>)}
    <tr style={{ fontWeight: 800 }}><td style={td} /><td style={td}>Totalt</td><td style={td}>{Math.round(l.reduce((t, a, i) => t + (a.niva === 0 ? ber[i].timer : 0), 0))}</td><td style={td}>{kr(l.reduce((t, a, i) => t + (a.niva === 0 ? ber[i].kostnad : 0), 0))}</td></tr></tbody></table>;
  async function skriv() { const { logo } = await hentLogoData(); const f = document.createElement("iframe"); Object.assign(f.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    f.srcdoc = `<!doctype html><html><head><title>${tittel[type]}</title><style>@page{size:A4;margin:0} body{font-family:Arial,sans-serif;margin:0;padding:12mm;color:#0f172a;-webkit-print-color-adjust:exact;print-color-adjust:exact} table{border-collapse:collapse;width:100%} tr{break-inside:avoid}</style></head><body><div style="float:right">${logoHtml(logo, "max-height:44px;max-width:200px")}</div><h2 style="margin:0 0 8px">${tittel[type]}</h2>${ref.current?.innerHTML ?? ""}</body></html>`;
    f.onload = () => setTimeout(() => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 600_000); }, 200); document.body.appendChild(f); }
  return <div className="card" style={{ margin: 0, display: "grid", gap: 10 }}>
    <div style={{ display: "flex", alignItems: "center" }}><b style={{ fontSize: 16 }}>📋 {tittel[type]}</b><button className="secondary" style={{ marginLeft: "auto", fontSize: 12 }} onClick={skriv}>🖨 Skriv ut</button></div>
    <div ref={ref}>{innhold}</div>
  </div>;
}

// ---------- Samtidighet: hvem jobber samtidig (per dag eller uke), toppbelastningen på byggeplassen, og hva som går parallelt med valgt aktivitet ----------
function Samtidighet({ d, ber, kal, merket, velg }: { d: PlanData; ber: Beregnet[]; kal: { dato: (n: number) => string }; merket: number | null; velg: (i: number) => void }) {
  const [etter, setEtter] = useState<"firma" | "ressurs">("firma"); const [per, setPer] = useState<"uke" | "dag">("uke"); const [celle, setCelle] = useState<{ k: string; p: number } | null>(null);
  const ress = new Map((d.ressurser ?? []).map((x) => [x.uid, x.navn]));
  const akt = d.aktiviteter.map((a, i) => ({ a, i, b: ber[i] })).filter((x) => !x.b.sammendrag && !x.b.milepael && !x.a.inaktiv && x.b.ef >= x.b.es);
  if (!akt.length) return <div className="card" style={{ margin: 0 }}>Ingen aktiviteter å vise.</div>;
  const fra = Math.min(...akt.map((x) => x.b.es)), til = Math.max(...akt.map((x) => x.b.ef));
  // Nøkler (firma eller ressurs) og mannskap per aktivitet (sum enheter / 100, minst 1)
  const nokler = (x: (typeof akt)[number]): [string, number][] => { if (etter === "ressurs") { const t = (x.a.tildelinger ?? []).filter((y) => ress.has(y.ressurs)); return t.length ? t.map((y) => [ress.get(y.ressurs)!, (y.enheter || 100) / 100]) : [["(uten ressurs)", 1]]; }
    const m = x.b.mannskap ?? (x.a.tildelinger ?? []).reduce((n, y) => n + (y.enheter || 0) / 100, 0); return [[x.a.firma || "(uten firma)", m || 1]]; };
  const uke = (dag: string) => { const t = new Date(`${dag}T12:00:00Z`); const u = new Date(t); u.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7)); const f1 = new Date(Date.UTC(u.getUTCFullYear(), 0, 4)); return `${u.getUTCFullYear()}-${String(1 + Math.round(((u.getTime() - f1.getTime()) / 864e5 - 3 + ((f1.getUTCDay() + 6) % 7)) / 7)).padStart(2, "0")}`; };
  // Per dag: mannskap og aktiviteter per nøkkel
  const dager: { n: number; dato: string; per: Map<string, { m: number; a: number[] }> }[] = [];
  for (let n = fra; n <= til && dager.length < 3000; n++) { const per2 = new Map<string, { m: number; a: number[] }>(); for (const x of akt) if (x.b.es <= n && n <= x.b.ef) for (const [k, m] of nokler(x)) { const v = per2.get(k) ?? { m: 0, a: [] }; v.m += m; v.a.push(x.i); per2.set(k, v); } dager.push({ n, dato: kal.dato(n), per: per2 }); }
  // Perioder (uke: høyeste mannskap en dag i uka)
  const perioder: { navn: string; dager: typeof dager }[] = []; for (const dg of dager) { const navn = per === "uke" ? `Uke ${Number(uke(dg.dato).slice(5))}` : `${dg.dato.slice(8, 10)}.${dg.dato.slice(5, 7)}`; const sist = perioder[perioder.length - 1]; if (sist && sist.navn === navn && per === "uke") sist.dager.push(dg); else perioder.push({ navn, dager: [dg] }); }
  const alle = [...new Set(dager.flatMap((x) => [...x.per.keys()]))].sort((a, b) => a.localeCompare(b, "nb"));
  const verdi = (p: (typeof perioder)[number], k: string) => Math.max(0, ...p.dager.map((x) => x.per.get(k)?.m ?? 0));
  const total = (p: (typeof perioder)[number]) => Math.max(0, ...p.dager.map((x) => [...x.per.values()].reduce((n, v) => n + v.m, 0)));
  const firmaer = (p: (typeof perioder)[number]) => Math.max(0, ...p.dager.map((x) => x.per.size));
  const maks = Math.max(1, ...perioder.flatMap((p) => alle.map((k) => verdi(p, k)))); const topp = dager.reduce((b, x) => { const t = [...x.per.values()].reduce((n, v) => n + v.m, 0); return t > b.t ? { t, x } : b; }, { t: 0, x: dager[0] });
  const farge = (v: number) => (v ? `rgba(37,99,235,${0.12 + 0.75 * (v / maks)})` : undefined);
  const valgte = celle ? [...new Set(perioder[celle.p].dager.flatMap((x) => x.per.get(celle.k)?.a ?? []))] : [];
  const m = merket !== null && ber[merket] && !ber[merket].sammendrag ? merket : null;
  const parallelle = m === null ? [] : akt.filter((x) => x.i !== m && x.b.es <= ber[m].ef && ber[m].es <= x.b.ef).map((x) => ({ ...x, felles: Math.min(x.b.ef, ber[m].ef) - Math.max(x.b.es, ber[m].es) + 1 })).sort((p, q) => (p.a.firma ?? "").localeCompare(q.a.firma ?? "", "nb") || p.b.es - q.b.es);
  const th: CSSProperties = { padding: "4px 6px", fontSize: 11, borderBottom: "2px solid var(--border)", position: "sticky", top: 0, background: "var(--card-bg)", whiteSpace: "nowrap", zIndex: 1 };
  const td: CSSProperties = { padding: "3px 6px", fontSize: 12, borderBottom: "1px solid var(--border)", textAlign: "center", whiteSpace: "nowrap", cursor: "pointer" };
  const tall = (v: number) => (v ? (Math.round(v * 10) / 10).toString().replace(".", ",") : "");
  return <div style={{ display: "grid", gap: 10, padding: 8 }}>
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <b>👥 Samtidighet</b>
      {([["firma", "Per firma"], ["ressurs", "Per ressurs"]] as const).map(([k, t]) => <button key={k} className={etter === k ? undefined : "secondary"} style={{ padding: "3px 10px", fontSize: 12 }} onClick={() => { setEtter(k); setCelle(null); }}>{t}</button>)}
      {([["uke", "Uke"], ["dag", "Dag"]] as const).map(([k, t]) => <button key={k} className={per === k ? undefined : "secondary"} style={{ padding: "3px 10px", fontSize: 12 }} onClick={() => { setPer(k); setCelle(null); }}>{t}</button>)}
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tallene er mannskap (sum enheter / 100 på aktivitetene, minst 1 per aktivitet){per === "uke" ? " – høyeste dag i uka" : ""}. Flest samtidig: <b>{tall(topp.t)}</b> den {topp.x.dato.split("-").reverse().join(".")}.</span>
    </div>
    {m !== null && <div className="card" style={{ margin: 0, padding: 10 }}><b>Parallelt med «{d.aktiviteter[m].navn}»</b> <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{parallelle.length} aktiviteter overlapper</span>
      <div style={{ display: "grid", gap: 2, marginTop: 6, maxHeight: 200, overflow: "auto" }}>{parallelle.map((x) => <div key={x.i} onClick={() => velg(x.i)} style={{ display: "flex", gap: 10, fontSize: 12, cursor: "pointer" }}>
        <span style={{ width: 160, color: firmaFarge(x.a.firma) }}>{x.a.firma || "(uten firma)"}</span><span style={{ flex: 1 }}>{x.a.navn}</span><span style={{ color: "var(--text-muted)" }}>{dTekst(x.b.start)} – {dTekst(x.b.slutt)}</span><b>{x.felles} d felles</b></div>)}</div></div>}
    {m === null && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Merk en aktivitet i Gantt-visningen for å se hva som går parallelt med den.</div>}
    <div style={{ overflow: "auto", maxHeight: "60vh", border: "1px solid var(--border)", borderRadius: 8 }}>
      <table style={{ borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}>
        <thead><tr><th style={{ ...th, textAlign: "left", left: 0, zIndex: 2 }}>{etter === "firma" ? "Firma" : "Ressurs"}</th>{perioder.map((p, j) => <th key={j} style={th} title={`${p.dager[0].dato} – ${p.dager[p.dager.length - 1].dato}`}>{p.navn}</th>)}</tr></thead>
        <tbody>
          {alle.map((k) => <tr key={k}><td style={{ ...td, textAlign: "left", position: "sticky", left: 0, background: "var(--card-bg)", fontWeight: 600, color: etter === "firma" ? firmaFarge(k) : undefined, cursor: "default" }}>{k}</td>
            {perioder.map((p, j) => { const v = verdi(p, k); return <td key={j} style={{ ...td, background: celle?.k === k && celle.p === j ? "#fde68a" : farge(v), color: v / maks > 0.6 ? "#fff" : undefined }} onClick={() => v && setCelle({ k, p: j })}>{tall(v)}</td>; })}</tr>)}
          <tr style={{ fontWeight: 800 }}><td style={{ ...td, textAlign: "left", position: "sticky", left: 0, background: "var(--card-bg)", cursor: "default" }}>Totalt på byggeplassen</td>{perioder.map((p, j) => <td key={j} style={{ ...td, cursor: "default" }}>{tall(total(p))}</td>)}</tr>
          <tr><td style={{ ...td, textAlign: "left", position: "sticky", left: 0, background: "var(--card-bg)", cursor: "default" }}>{etter === "firma" ? "Firma samtidig" : "Ressurser samtidig"}</td>{perioder.map((p, j) => <td key={j} style={{ ...td, cursor: "default", color: "var(--text-muted)" }}>{firmaer(p) || ""}</td>)}</tr>
        </tbody>
      </table>
    </div>
    {celle && <div className="card" style={{ margin: 0, padding: 10 }}><b>{celle.k} – {perioder[celle.p].navn}</b>
      <div style={{ display: "grid", gap: 2, marginTop: 6 }}>{valgte.map((i) => <div key={i} onClick={() => velg(i)} style={{ display: "flex", gap: 10, fontSize: 12, cursor: "pointer" }}><span style={{ flex: 1 }}>{d.aktiviteter[i].navn}</span><span style={{ color: "var(--text-muted)" }}>{dTekst(ber[i].start)} – {dTekst(ber[i].slutt)}</span></div>)}</div></div>}
  </div>;
}

// Velg ressurser til en aktivitet fra lista: klikk for å legge til/fjerne, prosent per person, søk og ny ressurs
function ResursVelger({ x, y, ressurser, valgt, sett, ny, lukk }: { x: number; y: number; ressurser: Ressurs[]; valgt: { ressurs: number; enheter: number }[]; sett: (t: { ressurs: number; enheter: number }[]) => void; ny: (navn: string) => number; lukk: () => void }) {
  const [sok, setSok] = useState(""); const ref = useRef<HTMLDivElement>(null); const [t, setT] = useState(valgt);
  useEffect(() => { const ned = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) lukk(); }; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") lukk(); }; setTimeout(() => document.addEventListener("mousedown", ned), 0); document.addEventListener("keydown", esc); return () => { document.removeEventListener("mousedown", ned); document.removeEventListener("keydown", esc); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const oppdater = (n: { ressurs: number; enheter: number }[]) => { setT(n); sett(n); };
  const q = sok.trim().toLowerCase(); const vis = ressurser.filter((r0) => !q || r0.navn.toLowerCase().includes(q) || String(r0.gruppe ?? "").toLowerCase().includes(q));
  const grupper = [...new Set(vis.map((r0) => r0.gruppe || (r0.type === "arbeid" ? "Personer og maskiner" : r0.type === "materiale" ? "Materiale" : "Kostnad")))];
  const topp = Math.min(y + 4, window.innerHeight - 420), venstre = Math.min(x, window.innerWidth - 330);
  return <div ref={ref} style={{ position: "fixed", left: Math.max(8, venstre), top: Math.max(8, topp), width: 320, maxHeight: 410, display: "flex", flexDirection: "column", background: "var(--card-bg, #fff)", color: "var(--text, #0f172a)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 12px 32px rgba(0,0,0,.25)", zIndex: 9999, fontSize: 13 }}>
    <div style={{ padding: 8, borderBottom: "1px solid var(--border)", display: "flex", gap: 6 }}><input autoFocus placeholder="Søk eller skriv nytt navn …" value={sok} onChange={(e) => setSok(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q && !ressurser.some((r0) => r0.navn.toLowerCase() === q)) { const uid = ny(sok.trim()); oppdater([...t, { ressurs: uid, enheter: 100 }]); setSok(""); } }} style={{ flex: 1, fontSize: 13, padding: "4px 8px" }} /><button className="secondary" style={{ padding: "2px 8px" }} onClick={lukk}>Ferdig</button></div>
    <div style={{ overflowY: "auto", padding: "4px 0" }}>
      {!ressurser.length && <div style={{ padding: "8px 10px", color: "var(--text-muted)" }}>Ingen ressurser i planen ennå. Skriv et navn over og trykk Enter, eller bruk 👷 Ressursark → 📥 Hent ressurser.</div>}
      {grupper.map((g) => <div key={g}><div style={{ padding: "6px 10px 2px", fontSize: 11, fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase" }}>{g}</div>
        {vis.filter((r0) => (r0.gruppe || (r0.type === "arbeid" ? "Personer og maskiner" : r0.type === "materiale" ? "Materiale" : "Kostnad")) === g).map((r0) => { const v = t.find((z) => z.ressurs === r0.uid);
          return <div key={r0.uid} onClick={() => oppdater(v ? t.filter((z) => z.ressurs !== r0.uid) : [...t, { ressurs: r0.uid, enheter: 100 }])} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", cursor: "pointer", background: v ? "rgba(37,99,235,.08)" : undefined }}>
            <input type="checkbox" readOnly checked={!!v} style={{ width: "auto", pointerEvents: "none" }} /><span style={{ flex: 1 }}>{r0.navn}</span>
            {v && <span onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 2 }}><input type="number" min={1} max={1000} value={v.enheter} onChange={(e) => oppdater(t.map((z) => (z.ressurs === r0.uid ? { ...z, enheter: Math.max(1, Number(e.target.value) || 100) } : z)))} style={{ width: 56, fontSize: 12, padding: "1px 4px" }} />%</span>}</div>; })}</div>)}
      {q && !ressurser.some((r0) => r0.navn.toLowerCase() === q) && <div onClick={() => { const uid = ny(sok.trim()); oppdater([...t, { ressurs: uid, enheter: 100 }]); setSok(""); }} style={{ padding: "6px 10px", cursor: "pointer", color: "#1d4ed8", fontWeight: 600 }}>＋ Ny ressurs «{sok.trim()}»</div>}
    </div>
    <div style={{ padding: "6px 10px", borderTop: "1px solid var(--border)", fontSize: 11, color: "var(--text-muted)" }}>Klikk for å legge til eller fjerne · % = hvor mye av dagen personen er på aktiviteten</div>
  </div>;
}
