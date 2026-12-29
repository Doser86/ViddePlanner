// 3-ukers plan (kortidsplan) for et prosjekt: aktiviteter med firma, kryss per arbeidsdag, automatisk farge per firma.
// Prosjektledelsen redigerer (lagres automatisk; «Lagre som revisjon» lager Rev. 1, 2 …, alle tas vare på); alle i prosjektet ser og kan skrive ut. Datoene lagres, så kryssene følger med når perioden flyttes.
import { useMeny } from "../meny";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api, API_URL } from "../api";
import Hoyremeny from "../components/Hoyremeny";

type Rad = { id: string; type: "seksjon" | "aktivitet"; tekst: string; firma: string; dager: string[]; hendelseId?: string | null; kilde?: number | null };
type Hendelse = { id: string; tittel: string; start: string; type?: string };
type Forslag = { uid: number; navn: string; firma: string; start: string | null; slutt: string | null; seksjon: string | null; nr?: number };
type Versjon = { id: string; nr: number; laget: string; lagetAv: string | null };
type Data = { rader: Rad[]; revidert: string | null; revidertAv: string | null; styrer: boolean; revisjonNr: number; visHelg: boolean; prosjekt: { navn: string; nummer: string | null }; firmaer: string[]; festet?: { hendelseId: string; nr: number | null; tittel: string; start: string }[] };

// Dempede farger som er lette å lese med mørk tekst; hvert firma får en fast farge etter rekkefølgen i planen
const PALETT = ["#cfe2f3", "#fbd9a8", "#cde8c4", "#e2d4f0", "#f6cccc", "#c9e9e6", "#f1e3a2", "#d6dbe9", "#f3d1e4", "#dbe7b4", "#f7dcc7", "#c7d3ec"];
// Fast farge per firma: et nytt firma får første ledige farge, og den lagres med planen – fargen flytter seg ikke når linjer hentes inn, flyttes eller fjernes
const medNyeFarger = (m0: Record<string, string>, rader: Rad[]) => { const m = { ...m0 }; for (const r of rader) { const f = r.firma.trim().toLowerCase(); if (!f || m[f]) continue; const brukt = new Set(Object.values(m)); m[f] = PALETT.find((p) => !brukt.has(p)) ?? PALETT[Object.keys(m).length % PALETT.length]; } return m; };
const fargerFra = (lagret: unknown, rader: Rad[]) => medNyeFarger(lagret && typeof lagret === "object" && !Array.isArray(lagret) ? (lagret as Record<string, string>) : {}, rader);
const MND = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
const UKEDAG = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mandag = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const ukenr = (d: Date) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const dag = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dag); const s = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t.getTime() - s.getTime()) / 864e5 + 1) / 7); };
// Norske helligdager: faste + bevegelige ut fra påskedag (Gauss/Meeus)
function helligdager(ar: number): Map<string, string> {
  const a = ar % 19, b = Math.floor(ar / 100), c = ar % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mnd = Math.floor((h + l - 7 * m + 114) / 31), dag = ((h + l - 7 * m + 114) % 31) + 1;
  const pase = new Date(ar, mnd - 1, dag); const p = (n: number) => { const x = new Date(pase); x.setDate(x.getDate() + n); return iso(x); };
  return new Map<string, string>([[`${ar}-01-01`, "1. nyttårsdag"], [p(-3), "Skjærtorsdag"], [p(-2), "Langfredag"], [p(0), "1. påskedag"], [p(1), "2. påskedag"], [`${ar}-05-01`, "Arbeidernes dag"], [`${ar}-05-17`, "Grunnlovsdag"],
    [p(39), "Kristi himmelfartsdag"], [p(49), "1. pinsedag"], [p(50), "2. pinsedag"], [`${ar}-12-25`, "1. juledag"], [`${ar}-12-26`, "2. juledag"]]);
}
const nyId = () => Math.random().toString(36).slice(2, 10);
// Ny plan fra hovedfremdriften: aktivitetene med kryss i den nye perioden blir med videre slik de står (egne aktiviteter og det du har rettet
// på aktiviteter fra fremdriften). Kryss utenfor perioden tas ikke med. Alle seksjonene beholdes i samme rekkefølge (tomme fjernes etter henting).
function linjerIPerioden(l: Rad[], fra: string, til: string): Rad[] {
  const ut: Rad[] = [];
  for (const z of l) {
    if (z.type === "seksjon") { ut.push(z); continue; }
    const dager = z.dager.filter((k) => k >= fra && k <= til); if (!dager.length) continue;
    ut.push({ ...z, dager });
  }
  return ut;
}
// Sorterer så elementer med kjent plass (rang) kommer i den rekkefølgen; de uten rang blir liggende rett etter elementet de sto bak
function etterRang<T>(l: T[], rang: (x: T) => number | undefined): T[] {
  let sist = -1, n = 0; const k = l.map((x, i) => { const r = rang(x); if (r !== undefined) { sist = r; n = 0; return { r, n: 0, i }; } n++; return { r: sist, n, i }; });
  return k.sort((a, b) => a.r - b.r || a.n - b.n || a.i - b.i).map((x) => l[x.i]);
}
// «Hent fra fremdrift»: overskriftene i hovedplanens rekkefølge, og aktivitetene fra fremdriften i planens rekkefølge innenfor overskriften.
// Egne overskrifter og linjer blir liggende etter den de sto under/bak. Linjer før første overskrift blir stående øverst.
function ordneEtterHovedplan(l: Rad[], seksjoner: string[], nrAv: Map<number, number>): Rad[] {
  const sRang = new Map(seksjoner.map((s, i) => [s.trim().toLowerCase(), i]));
  const blokker: { s: Rad | null; a: Rad[] }[] = [{ s: null, a: [] }];
  for (const z of l) { if (z.type === "seksjon") blokker.push({ s: z, a: [] }); else blokker[blokker.length - 1].a.push(z); }
  const [forst, ...resten] = blokker;
  const sortert = etterRang(resten, (b) => sRang.get((b.s?.tekst ?? "").trim().toLowerCase()));
  return [forst, ...sortert].flatMap((b) => [...(b.s ? [b.s] : []), ...etterRang(b.a, (z) => (z.kilde != null ? nrAv.get(z.kilde) : undefined))]);
}
const nrFra = (l: Forslag[]) => new Map(l.filter((a) => a.nr != null).map((a) => [a.uid, a.nr!]));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

export default function ProsjektKortid({ prosjektId }: { prosjektId: string }) {
  const [d, setD] = useState<Data | null>(null); const [rader, setRader] = useState<Rad[]>([]); const [endret, setEndret] = useState(false);
  // Angre: forrige tilstand legges på en stabel ved hver endring; endringer tett på hverandre (et drag over ruter) blir ett steg
  const angreStabel = useRef<Rad[][]>([]); const forrigeRader = useRef<Rad[] | null>(null); const angrer = useRef(false); const sistSteg = useRef(0); const [antallAngre, setAntallAngre] = useState(0); const gjorOmStabel = useRef<Rad[][]>([]); const [antallGjorOm, setAntallGjorOm] = useState(0);
  useEffect(() => {
    const f0 = forrigeRader.current;
    if (f0 && f0 !== rader && endret && !angrer.current) { if (Date.now() - sistSteg.current > 700) { angreStabel.current.push(f0); if (angreStabel.current.length > 100) angreStabel.current.shift(); setAntallAngre(angreStabel.current.length); } sistSteg.current = Date.now(); gjorOmStabel.current = []; setAntallGjorOm(0); }
    angrer.current = false; forrigeRader.current = rader;
  }, [rader]);
  function angre() { const x = angreStabel.current.pop(); if (!x) return; if (forrigeRader.current) gjorOmStabel.current.push(forrigeRader.current); angrer.current = true; sistSteg.current = 0; setRader(x); setEndret(true); setAntallAngre(angreStabel.current.length); setAntallGjorOm(gjorOmStabel.current.length); }
  function gjorOm() { const x = gjorOmStabel.current.pop(); if (!x) return; if (forrigeRader.current) angreStabel.current.push(forrigeRader.current); angrer.current = true; sistSteg.current = 0; setRader(x); setEndret(true); setAntallAngre(angreStabel.current.length); setAntallGjorOm(gjorOmStabel.current.length); }
  useEffect(() => { const t = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; const iFelt = !!(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)); const k = e.key.toLowerCase(); if (iFelt || !(e.ctrlKey || e.metaKey) || !redigererRef.current) return; if (k === "z" && !e.shiftKey) { e.preventDefault(); angre(); } else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); gjorOm(); } }; window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t); }, []);
  const [start, setStart] = useState(() => mandag(new Date())); const [logo, setLogo] = useState<string | null>(null); const [feil, setFeil] = useState(""); const [lagrer, setLagrer] = useState(false);
  const [versjoner, setVersjoner] = useState<Versjon[]>([]); const [visRev, setVisRev] = useState<(Versjon & { rader: Rad[]; visHelg?: boolean }) | null>(null); const [auto, setAuto] = useState(""); const [helgValg, setHelgValg] = useState(false); const [kryssValg, setKryssValg] = useState(false); const [antallUker, setAntallUker] = useState(3);
  const [forslag, setForslag] = useState<{ plan: string | null; l: Forslag[]; valgt: Set<number>; seksjoner: string[]; nr: Map<number, number> } | null>(null);
  // Linjer tatt med fra forrige plan: dagene i forrige periode er planlagt her og endres ikke av fremdriften – bare nye dager utenfor kan fylles inn
  const kjent = useRef<Map<string, [string, string]>>(new Map());
  // Ny plan: seksjonen hver aktivitet sto i før (aktiviteter fra fremdriften havner der igjen), og seksjoner som står tomme etter overføringen
  const gammelPlass = useRef<Map<string, string>>(new Map()); const tommeSeks = useRef<Set<string>>(new Set());
  const [hendelser, setHendelser] = useState<Hendelse[]>([]); const [velgH, setVelgH] = useState<string | null>(null);
  const hent = () => api(`/prosjekt-kortid/${prosjektId}`).then((r) => r.json()).then((x: Data) => { setD(x); setRader(Array.isArray(x.rader) ? x.rader : []); setFargeLagret(fargerFra((x as any).firmaFarger, Array.isArray(x.rader) ? x.rader : [])); setHelgValg(!!x.visHelg); setKryssValg(!!(x as any).visKryss); setAntallUker(Math.min(8, Math.max(1, Number((x as any).antallUker) || 3))); setEndret(false); }).catch(() => setFeil("Kunne ikke hente planen"));
  // Ny plan og revisjoner: ingenting forsvinner – planen slik den er, lagres alltid som revisjon før den tømmes eller byttes ut
  const [fargeLagret, setFargeLagret] = useState<Record<string, string>>({});
  const [fjernTomme, setFjernTomme] = useState(() => { try { return localStorage.getItem("kortid-fjern-tomme") === "1"; } catch { return false; } });
  const [nyPlan, setNyPlan] = useState<{ fra: string } | null>(null); const [visRevListe, setVisRevListe] = useState(false); const [hentTeller, setHentTeller] = useState(0);
  useEffect(() => { if (hentTeller) hentForslag(); }, [hentTeller]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lagreRevisjonNa(): Promise<number | null | false> {
    if (!rader.some((z) => z.type === "aktivitet")) return null;
    const r = await api(`/prosjekt-kortid/${prosjektId}`, { method: "PUT", body: JSON.stringify({ rader, revisjon: true, visHelg: helgValg, antallUker, visKryss: kryssValg }) }); const x = await r.json().catch(() => ({}));
    if (!r.ok) { setFeil(x.feil || "Kunne ikke lagre revisjonen – ingenting er endret"); return false; } hentVersjoner(); return x.nr ?? null;
  }
  async function lagNyPlan(valg: "behold" | "fremdrift" | "tom") {
    if (!nyPlan) return; const fra = new Date(nyPlan.fra + "T12:00:00"); const nr = await lagreRevisjonNa(); if (nr === false) return;
    setNyPlan(null); setVisRev(null); setStart(mandag(fra));
    if (valg === "tom") { setRader([]); setEndret(true); }
    if (valg === "fremdrift") { const m0 = mandag(fra); const m1 = new Date(m0); m1.setDate(m1.getDate() + antallUker * 7 - 1); const l = linjerIPerioden(rader, iso(m0), iso(m1));
      const gml: [string, string] = [iso(dager[0]), iso(dager[dager.length - 1])]; kjent.current = new Map(l.filter((z) => z.type === "aktivitet").map((z) => [z.id, gml]));
      const gp = new Map<string, string>(); let sk: string | null = null; for (const z of rader) { if (z.type === "seksjon") { sk = z.id; continue; } if (!sk) continue; if (z.kilde != null) gp.set(`u${z.kilde}`, sk); gp.set(`n${z.tekst.trim().toLowerCase()}`, sk); }
      gammelPlass.current = gp; tommeSeks.current = new Set(l.filter((z, i) => z.type === "seksjon" && l[i + 1]?.type !== "aktivitet").map((z) => z.id)); setRader(l); setEndret(true); }
    if (valg === "fremdrift") setHentTeller((n) => n + 1);
    setAuto(nr ? `✓ Forrige plan er lagret som Rev. ${nr}` : "✓ Ny plan");
  }
  async function brukRevisjon() {
    if (!visRev || !confirm(`Bruke Rev. ${visRev.nr} som gjeldende plan?\n\nPlanen slik den er nå, lagres først som egen revisjon, så den kan hentes tilbake.`)) return;
    const nr = await lagreRevisjonNa(); if (nr === false) return; const rv = visRev; setVisRev(null); setRader(rv.rader); setHelgValg(!!rv.visHelg); setEndret(true);
    setAuto(`✓ Rev. ${rv.nr} er gjeldende plan${nr ? ` (forrige lagret som Rev. ${nr})` : ""}`);
  }
  const hentVersjoner = () => api(`/prosjekt-kortid/${prosjektId}/versjoner`).then((r) => r.json()).then((l) => setVersjoner(Array.isArray(l) ? l : [])).catch(() => {});
  const apneRev = async (id: string) => { if (!id) { setVisRev(null); return; } const r = await api(`/prosjekt-kortid/${prosjektId}/versjoner/${id}`); if (r.ok) setVisRev(await r.json()); };
  useEffect(() => { hent(); hentVersjoner(); api("/kunde-auth/meg").then((r) => r.json()).then((k) => setLogo(k?.logoUrl ? (/^https?:\/\//.test(String(k.logoUrl)) ? String(k.logoUrl) : `${API_URL}${String(k.logoUrl).startsWith("/") ? "" : "/"}${k.logoUrl}`) : null)).catch(() => {}); }, [prosjektId]);
  const helg = visRev ? !!visRev.visHelg : helgValg; const perUke = helg ? 7 : 5;
  const dager = useMemo(() => Array.from({ length: antallUker * perUke }, (_, i) => { const x = new Date(start); x.setDate(x.getDate() + Math.floor(i / perUke) * 7 + (i % perUke)); return x; }), [start, perUke, antallUker]);
  const sett0 = useRef<Set<string> | null>(null);
  useEffect(() => {
    const naa = dager.map(iso); if (!d) return; if (sett0.current === null) { sett0.current = new Set(naa); return; }
    const nye = naa.filter((x) => !sett0.current!.has(x)); naa.forEach((x) => sett0.current!.add(x));
    if (!nye.length || !d.styrer || visRev || !rader.some((z) => z.type === "aktivitet")) return;
    api(`/prosjekt-kortid/${prosjektId}/forslag?fra=${nye[0]}&til=${nye[nye.length - 1]}`).then((q) => (q.ok ? q.json() : null)).then((x) => {
      const l: Forslag[] = x?.aktiviteter ?? []; if (!l.length) return; let n = 0;
      setRader((rs) => rs.map((z) => { if (z.type !== "aktivitet") return z; const a = l.find((y) => (z.kilde != null && y.uid === z.kilde) || (z.kilde == null && y.navn.trim().toLowerCase() === z.tekst.trim().toLowerCase())); if (!a) return z;
        const fra = String(a.start ?? "").slice(0, 10), til = String(a.slutt ?? a.start ?? "").slice(0, 10);
        const legg = nye.filter((k) => k >= fra && k <= til && !hellig.has(k) && !z.dager.includes(k) && ![0, 6].includes(new Date(`${k}T12:00:00`).getDay()));
        if (!legg.length && z.kilde === a.uid) return z; n++; return { ...z, kilde: a.uid, dager: [...z.dager, ...legg].sort() }; }));
      if (n) setEndret(true);
      // Aktiviteter i de nye dagene som ikke finnes i planen: foreslå dem (huket av) i «Fra hovedfremdrift»
      setRader((rs) => { const nyeAkt = l.filter((y) => !rs.some((z) => z.type === "aktivitet" && (z.kilde === y.uid || (z.kilde == null && z.tekst.trim().toLowerCase() === y.navn.trim().toLowerCase()))));
        if (nyeAkt.length) setForslag({ plan: x?.plan ?? null, l: nyeAkt, valgt: new Set(nyeAkt.map((y) => y.uid)), seksjoner: Array.isArray(x?.seksjoner) ? x.seksjoner : [], nr: nrFra(l) }); return rs; });
    }).catch(() => {});
  }, [dager, d]);
  // Ny kalenderhendelse fra en aktivitet, og hele planen festet til en hendelse
  async function nyHendelse(z: Rad) { const dg = [...z.dager].sort(); if (!z.tekst.trim() || !dg.length) { alert("Aktiviteten må ha navn og minst ett kryss"); return; }
    const q = await api(`/prosjekt-kortid/${prosjektId}/hendelse`, { method: "POST", body: JSON.stringify({ tittel: z.tekst, fra: dg[0], til: dg[dg.length - 1], firma: z.firma }) }); const x = await q.json().catch(() => ({}));
    if (!q.ok) { setFeil(x.feil || "Kunne ikke lage hendelsen"); return; } setHendelser((h) => [...h, { id: x.id, tittel: x.tittel, start: x.start, type: x.type } as any]); endre(z.id, { hendelseId: x.id }); }
  const [fest, setFest] = useState<null | { valg: string; tittel: string; dato: string; fra: string; til: string }>(null);
  async function festPlan() { if (!fest) return; if (endret) await lagre(false);
    const q = await api(`/prosjekt-kortid/${prosjektId}/fest`, { method: "POST", body: JSON.stringify(fest.valg === "ny" ? { ny: { tittel: fest.tittel, dato: fest.dato, fra: fest.fra, til: fest.til } } : { hendelseId: fest.valg }) }); const x = await q.json().catch(() => ({}));
    if (!q.ok) { setFeil(x.feil || "Kunne ikke feste planen"); return; } setFest(null); setAuto(`✓ Rev. ${x.nr} festet i kalenderen`); hent(); hentVersjoner(); }
  const hellig = useMemo(() => { const m = new Map<string, string>(); for (const ar of new Set(dager.map((x) => x.getFullYear()))) for (const [k, v] of helligdager(ar)) m.set(k, v); return m; }, [dager]);
  // Hendelsene i prosjektkalenderen rundt perioden (til kobling og visning)
  useEffect(() => { const fra = new Date(start); fra.setDate(fra.getDate() - 60); const til = new Date(start); til.setDate(til.getDate() + 81);
    api(`/prosjekt-kalender?prosjektId=${prosjektId}&fra=${fra.toISOString()}&til=${til.toISOString()}`).then((r) => (r.ok ? r.json() : [])).then((l) => setHendelser((Array.isArray(l) ? l : Array.isArray(l?.hendelser) ? l.hendelser : []).filter((h: any) => h && h.id && !h.avlyst).map((h: any) => ({ id: String(h.id), tittel: String(h.tittel ?? "Hendelse"), start: String(h.start), type: h.type })))).catch(() => {}); }, [prosjektId, start]);
  const hNavn = (id?: string | null) => { const h = id ? hendelser.find((x) => x.id === id) : null; return h ? `${h.tittel} ${new Date(h.start).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" })}` : id ? "Hendelse i kalenderen" : ""; };
  const fri = (i: number) => i % perUke >= 5 || hellig.has(iso(dager[i]));
  const farger = useMemo(() => new Map(Object.entries(medNyeFarger(fargeLagret, visRev ? visRev.rader : rader))), [rader, visRev, fargeLagret]);
  const farge = (f: string) => farger.get(f.trim().toLowerCase()) ?? "#eef1f5";
  // Låst til «Rediger» trykkes, så et klikk eller dra i rutene aldri endrer planen ved et uhell
  const [redigerer, setRedigerer] = useState(false); const redigererRef = useRef(false); redigererRef.current = redigerer;
  const kan = !!d?.styrer && !visRev && redigerer; const vis = visRev ? visRev.rader : rader;
  // Ny linje sist i valgt seksjon (før neste seksjon starter), eller nederst
  const settInn = (l: Rad[], seksjonId: string | null, rad: Rad) => { const ut = [...l]; if (!seksjonId) { ut.push(rad); return ut; } let j = ut.findIndex((x) => x.id === seksjonId); if (j < 0) { ut.push(rad); return ut; } j++; while (j < ut.length && ut[j].type !== "seksjon") j++; ut.splice(j, 0, rad); return ut; };
  const nyAktivitet = (seksjonId: string | null) => { setRader((l) => settInn(l, seksjonId, { id: nyId(), type: "aktivitet", tekst: "", firma: "", dager: [] })); setEndret(true); };
  // Forslag fra hovedfremdriften (valgt plan): aktiviteter som overlapper perioden – kopieres, hovedplanen endres aldri
  async function hentForslag() {
    const r = await api(`/prosjekt-kortid/${prosjektId}/forslag?fra=${iso(dager[0])}&til=${iso(dager[dager.length - 1])}`); const x = await r.json().catch(() => ({}));
    if (!r.ok) { setFeil(x.feil || "Fant ingen hovedfremdrift"); return; }
    setForslag({ plan: x.plan ?? null, l: x.aktiviteter ?? [], valgt: new Set((x.aktiviteter ?? []).map((a: Forslag) => a.uid)), seksjoner: Array.isArray(x.seksjoner) ? x.seksjoner : [], nr: nrFra(x.aktiviteter ?? []) });
  }
  function leggTilForslag() {
    if (!forslag) return; let l = [...rader];
    for (const a of forslag.l.filter((z) => forslag.valgt.has(z.uid))) {
      const fra = a.start ? a.start.slice(0, 10) : iso(dager[0]), til = a.slutt ? a.slutt.slice(0, 10) : fra;
      const dg = dager.filter((x, i) => { const k = iso(x); return k >= fra && k <= til && !hellig.has(k) && i % perUke < 5; }).map(iso);
      let sid: string | null = null; const gp = gammelPlass.current.get(`u${a.uid}`) ?? gammelPlass.current.get(`n${a.navn.trim().toLowerCase()}`);
      if (gp && l.some((z) => z.id === gp)) sid = gp;
      else if (a.seksjon) { const fs = l.find((z) => z.type === "seksjon" && z.tekst.trim().toLowerCase() === a.seksjon!.trim().toLowerCase()); if (fs) sid = fs.id; else { sid = nyId(); l.push({ id: sid, type: "seksjon", tekst: a.seksjon, firma: "", dager: [] }); } }
      const fins = l.findIndex((z) => z.type === "aktivitet" && (z.kilde === a.uid || (z.kilde == null && z.tekst.trim().toLowerCase() === a.navn.trim().toLowerCase())));
      if (fins >= 0) { const z = l[fins]; const k = kjent.current.get(z.id); const nye = k ? dg.filter((x) => x < k[0] || x > k[1]) : []; l[fins] = { ...z, kilde: a.uid, dager: [...new Set([...z.dager, ...nye])].sort() }; continue; }
      l = settInn(l, sid, { id: nyId(), type: "aktivitet", tekst: a.navn, firma: a.firma, dager: dg, kilde: a.uid });
    }
    l = l.filter((z, i) => z.type !== "seksjon" || !tommeSeks.current.has(z.id) || l[i + 1]?.type === "aktivitet");
    if (forslag.seksjoner.length) l = ordneEtterHovedplan(l, forslag.seksjoner, forslag.nr);
    // Valgt: linjer uten kryss i ukene som vises, fjernes – og seksjoner som blir tomme av det
    if (fjernTomme) { const dg = new Set(dager.map(iso)); const hadde = new Set(l.filter((z, i) => z.type === "seksjon" && l[i + 1]?.type === "aktivitet").map((z) => z.id));
      l = l.filter((z) => z.type !== "aktivitet" || z.dager.some((k) => dg.has(k))); l = l.filter((z, i) => z.type !== "seksjon" || !hadde.has(z.id) || l[i + 1]?.type === "aktivitet"); }
    setRader(l); setEndret(true); setForslag(null); kjent.current = new Map(); gammelPlass.current = new Map(); tommeSeks.current = new Set();
  }
  const tommeLinjer = (() => { const dg = new Set(dager.map(iso)); return rader.filter((z) => z.type === "aktivitet" && !z.dager.some((k) => dg.has(k))).length; })();
  const endre = (id: string, e: Partial<Rad>) => { setRader((l) => l.map((r) => (r.id === id ? { ...r, ...e } : r))); setEndret(true); };
  const flytt = (i: number, til: number) => { if (til < 0 || til >= rader.length) return; const l = [...rader]; const [r] = l.splice(i, 1); l.splice(til, 0, r); setRader(l); setEndret(true); };
  // Kryss: trykk og dra over rutene – første rute bestemmer om kryssene settes eller fjernes (gjelder alle rutene du drar over, også på flere linjer)
  const dra = useRef<{ sett: boolean } | null>(null);
  useEffect(() => { const slipp = () => { dra.current = null; }; window.addEventListener("mouseup", slipp); window.addEventListener("blur", slipp); return () => { window.removeEventListener("mouseup", slipp); window.removeEventListener("blur", slipp); }; }, []);
  const settDag = (id: string, dag: string, sett: boolean) => { setRader((l) => l.map((x) => (x.id !== id || x.type !== "aktivitet" ? x : { ...x, dager: sett ? (x.dager.includes(dag) ? x.dager : [...x.dager, dag].sort()) : x.dager.filter((y) => y !== dag) }))); setEndret(true); };
  // Ny linje på valgt plass: rett etter en linje (null = øverst)
  const settInnEtter = (etterId: string | null, rad: Rad) => { setRader((l) => { const ut = [...l]; const j = etterId ? ut.findIndex((x) => x.id === etterId) + 1 : 0; ut.splice(j < 0 ? ut.length : j, 0, rad); return ut; }); setEndret(true); };
  const sisteISeksjon = (sid: string) => { const j = rader.findIndex((x) => x.id === sid); let k = j; while (k + 1 < rader.length && rader[k + 1].type !== "seksjon") k++; return rader[k]?.id ?? sid; };
  const nySeksjon = (valg: string) => { const rad: Rad = { id: nyId(), type: "seksjon", tekst: "", firma: "", dager: [] };
    if (valg === "__forst") settInnEtter(null, rad); else if (valg === "__sist") { setRader((l) => [...l, rad]); setEndret(true); } else settInnEtter(sisteISeksjon(valg), rad); };
  const tomAkt = (): Rad => ({ id: nyId(), type: "aktivitet", tekst: "", firma: "", dager: [] });
  // Høyreklikk på en linje: ny linje eller seksjon over/under, flytt, koble til hendelse, dupliser, tøm dagene, slett
  const [hMeny, setHMeny] = useState<{ x: number; y: number; id: string } | null>(null);
  const hoyre = (e: React.MouseEvent, id: string) => { if (!kan) return; e.preventDefault(); setHMeny({ x: e.clientX, y: e.clientY, id }); };
  const settInnOver = (id: string, rad: Rad) => { const j = rader.findIndex((x) => x.id === id); settInnEtter(j > 0 ? rader[j - 1].id : null, rad); };
  // Slett hele planen (f.eks. en test) – med bekreftelse, og eget spørsmål om de lagrede revisjonene
  async function slettPlan() {
    if (!confirm("Tømme planen?\n\nPlanen slik den er nå, lagres først som revisjon – du finner den igjen under 🕘 Revisjoner og kan bruke den på nytt.")) return;
    const nr = await lagreRevisjonNa(); if (nr === false) return;
    const r = await api(`/prosjekt-kortid/${prosjektId}`, { method: "DELETE" }); const x = await r.json().catch(() => ({}));
    if (!r.ok) { setFeil(x.feil || "Kunne ikke tømme planen"); return; } setVisRev(null); hent(); hentVersjoner(); setAuto(nr ? `✓ Planen er tømt – lagret som Rev. ${nr}` : "✓ Planen er tømt");
  }
  // Autolagring av arbeidet (ingen ny revisjon); «Lagre som revisjon» lager en ny Rev. og oppdaterer «Dato revidert»
  async function lagre(revisjon: boolean) {
    setLagrer(true); setFeil(""); if (!revisjon) setAuto("Lagrer …");
    // Fargene til firmaene i planen og i fremdriften tas vare på (også når linjene er fjernet); halvskrevne navn tas ikke vare på
    const kjente = new Set([...rader.map((z) => z.firma.trim().toLowerCase()), ...(d?.firmaer ?? []).map((f) => f.trim().toLowerCase())]);
    const fargerUt = Object.fromEntries(Object.entries(medNyeFarger(fargeLagret, rader)).filter(([k]) => kjente.has(k)));
    const r = await api(`/prosjekt-kortid/${prosjektId}`, { method: "PUT", body: JSON.stringify({ rader, revisjon, visHelg: helgValg, antallUker, visKryss: kryssValg, firmaFarger: fargerUt }) }); const x = await r.json().catch(() => ({}));
    setLagrer(false); if (!r.ok) { setFeil(x.feil || "Kunne ikke lagre"); setAuto(""); return; }
    setEndret(false); setFargeLagret(fargerUt); setAuto("✓ Lagret"); if (revisjon) { hent(); hentVersjoner(); }
  }
  useEffect(() => { if (!endret || !d?.styrer) return; const t = setTimeout(() => lagre(false), 1500); return () => clearTimeout(t); }, [rader, endret, helgValg, antallUker, kryssValg]);
  const bla = (uker: number) => { const x = new Date(start); x.setDate(x.getDate() + uker * 7); setStart(x); };
  // Måned- og ukegrupper for hodet
  const grupper = (nok: (x: Date) => string) => { const ut: { navn: string; n: number }[] = []; for (const x of dager) { const k = nok(x); if (ut.length && ut[ut.length - 1].navn === k) ut[ut.length - 1].n++; else ut.push({ navn: k, n: 1 }); } return ut; };
  const mnd = grupper((x) => MND[x.getMonth()]); const uker = grupper((x) => `Uke ${ukenr(x)}`);
  const dato = (v: string | null) => (v ? new Date(v).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–");
  const revNr = visRev ? visRev.nr : d?.revisjonNr ?? 0; const revTekst = visRev ? dato(visRev.laget) : dato(d?.revidert ?? null); const revAv = visRev ? visRev.lagetAv : d?.revidertAv;

  // Utskrift: samme plan som HTML i liggende A4, skrives ut direkte fra nettleseren
  async function skrivUt() {
    const lokal = logo ? (/^(https?:|data:)/.test(logo) ? logo : `${API_URL}${logo.startsWith("/") ? "" : "/"}${logo}`) : null;
    // Samme logo som i sidemenyen (senterets eller kundens), lagt inn som bilde så den alltid kommer med
    const iMeny = (document.querySelector(".sidebar-logo img") as HTMLImageElement | null)?.src || null;
    let absLogo: string | null = iMeny || lokal;
    if (absLogo && !absLogo.startsWith("data:")) { try { const b = await (await fetch(absLogo)).blob(); if (b.type.startsWith("image/")) absLogo = await new Promise<string>((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsDataURL(b); }); } catch { /* bruker adressen */ } }
    const lengst = (k: "tekst" | "firma") => Math.max(8, ...vis.filter((r) => r.type !== "seksjon").map((r) => String(r[k] ?? "").length)); const aBredde = Math.min(48, lengst("tekst") + 2), fBredde = Math.min(30, lengst("firma") + 2);
    const ukeFra = uker[0]?.navn.replace(/^Uke\s*/i, "") ?? "", ukeTil = uker[uker.length - 1]?.navn.replace(/^Uke\s*/i, "") ?? "";
    const filnavn = `${antallUker === 3 ? "3-ukers plan" : `${antallUker}-ukers plan`} uke ${ukeFra}${ukeTil && ukeTil !== ukeFra ? `–${ukeTil}` : ""} – ${d?.prosjekt.nummer ? `${d.prosjekt.nummer} ` : ""}${d?.prosjekt.navn ?? ""}`.replace(/[\\/:*?"<>|]/g, "-");
    const datoRevidert = revTekst && revTekst !== "–" && revTekst !== "-" ? revTekst : new Date().toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });
    const hode = `<tr><th colspan="2"></th>${mnd.map((m) => `<th colspan="${m.n}" class="m">${m.navn}</th>`).join("")}</tr>
      <tr><th colspan="2"></th>${uker.map((u) => `<th colspan="${u.n}" class="u">${u.navn}</th>`).join("")}</tr>
      <tr><th class="a">Aktivitet</th><th class="f">Leverandør / entreprenør</th>${dager.map((x, i) => `<th class="d${i % perUke === 0 ? " v" : ""}${hellig.has(iso(x)) ? " h" : fri(i) ? " w" : ""}">${x.getDate()}<br>${UKEDAG[i % perUke]}${hellig.has(iso(x)) ? `<div class="hn">${esc(hellig.get(iso(x)) ?? "")}</div>` : ""}</th>`).join("")}</tr>`;
    const kropp = vis.map((r) => r.type === "seksjon" ? `<tr class="s"><td colspan="${2 + dager.length}">${esc(r.tekst)}</td></tr>`
      : `<tr><td class="a">${esc(r.tekst)}${r.hendelseId ? `<div class="hk">📅 ${esc(hNavn(r.hendelseId))}</div>` : ""}</td><td class="f" style="background:${r.firma ? farge(r.firma) : "#fff"}">${esc(r.firma)}</td>${dager.map((x, i) => { const p = r.dager.includes(iso(x)); return `<td class="d${i % perUke === 0 ? " v" : ""}" style="${p ? `background:${farge(r.firma)}` : hellig.has(iso(x)) ? "background:#fde8e8" : fri(i) ? "background:#f1f5f9" : ""}">${p && kryssValg ? "x" : ""}</td>`; }).join("")}</tr>`).join("");
    const html = `<!doctype html><html><head><title>${esc(filnavn)}</title><style>
      @page{size:A3 landscape;margin:0} body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;padding:10mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .topp{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px} h1{font-size:22px;margin:0} .logo{max-height:46px;max-width:200px}
      .info{display:flex;justify-content:space-between;font-size:12px;margin:6px 0 4px} .info b{font-size:15px}
      table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11.5px} th,td{border:1px solid #c5ccd6;padding:3px 4px}
      th{background:#0f172a;color:#fff;font-weight:700} th.m,th.u{background:#e8edf5;color:#0f172a} th.a{width:22%;text-align:left} th.f{width:13%;text-align:left}
      td.d,th.d{text-align:center;width:auto} .v{border-left:2px solid #0f172a!important} tr.s td{background:#e8edf5;font-weight:700;font-size:10.5px} th.w{background:#475569} th.h{background:#b91c1c} .hn{font-size:6.5px;font-weight:400;line-height:1.1}
      td.a,td.f{white-space:normal;word-break:break-word;line-height:1.2} .hk{font-size:8px;color:#475569}
          h1{font-size:28px} .info{font-size:14px} .info b{font-size:18px} .logo{max-height:60px;max-width:260px} tr.s td{font-size:12.5px}
      thead{display:table-header-group} tr{break-inside:avoid;page-break-inside:avoid}
     th.a{width:${aBredde}ch!important} th.f{width:${fBredde}ch!important} td.a,td.f{white-space:nowrap!important;word-break:normal!important;overflow:hidden;text-overflow:ellipsis} .hk{display:inline!important;margin-left:5px} tbody tr:not(.s) td{height:20px;max-height:20px}
    </style></head><body><div class="topp"><h1>3-ukers plan</h1>${absLogo ? `<img class="logo" src="${esc(absLogo ?? "")}">` : ""}</div>
      <div class="info"><span>Prosjekt: <b>${esc(`${d?.prosjekt.nummer ? `${d.prosjekt.nummer} ` : ""}${d?.prosjekt.navn ?? ""}`)}</b></span><span>${revNr ? `Rev. ${revNr} · ` : ""}Dato revidert: <b>${datoRevidert}</b>${revAv ? ` (${esc(revAv)})` : ""}</span></div>
      <table><colgroup><col style="width:${aBredde}ch"><col style="width:${fBredde}ch">${dager.map(() => "<col>").join("")}</colgroup><thead>${hode}</thead><tbody>${kropp}</tbody></table></body></html>`;
    const ramme = document.createElement("iframe"); Object.assign(ramme.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    ramme.srcdoc = html; ramme.onload = () => { const doc = ramme.contentDocument; const vent = (n: number) => { const ferdig = !doc || Array.from(doc.images).every((im) => im.complete); if (ferdig || n > 30) { const gml = document.title; document.title = filnavn; ramme.contentWindow?.focus(); ramme.contentWindow?.print(); setTimeout(() => { document.title = gml; }, 1500); } else setTimeout(() => vent(n + 1), 100); }; setTimeout(() => vent(0), 200); setTimeout(() => ramme.remove(), 600_000); };
    document.body.appendChild(ramme);
  }

  useMeny({ skrivUt: !!d && skrivUt });
  if (!d) return <div style={{ padding: 20, color: "var(--text-muted)" }}>{feil || "Laster …"}</div>;
  const cel: CSSProperties = { border: "1px solid #d6dce5", padding: "3px 4px", fontSize: 12, background: "#ffffff", color: "#0f172a" };
  return (
    <div className="card" style={{ display: "grid", gap: 10, minWidth: 0, margin: 0 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}><div style={{ fontSize: 22, fontWeight: 800 }}>3-ukers plan</div>
          {!!d.festet?.length && <div style={{ fontSize: 12, color: "#1d4ed8", marginTop: 2 }}>📅 Festet til: {d.festet.map((x) => `${x.tittel} ${new Date(x.start).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" })}${x.nr ? ` (Rev. ${x.nr})` : ""}`).join(" · ")}</div>}
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{d.prosjekt.nummer ? `${d.prosjekt.nummer} ` : ""}<b style={{ color: "var(--text)" }}>{d.prosjekt.navn}</b> · {revNr ? <b style={{ color: "var(--text)" }}>Rev. {revNr} · </b> : null}Dato revidert: <b style={{ color: "var(--text)" }}>{revTekst}</b>{revAv ? ` (${revAv})` : ""}</div></div>
        {logo && <img src={logo} alt="" style={{ maxHeight: 44, maxWidth: 180 }} />}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="secondary" onClick={() => bla(-1)}>◀ Uke</button><button className="secondary" onClick={() => setStart(mandag(new Date()))}>Denne uka</button><button className="secondary" onClick={() => bla(1)}>Uke ▶</button>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: 6 }}>Uker <select value={antallUker} disabled={!d.styrer || !!visRev} onChange={(e) => { setAntallUker(Number(e.target.value)); setEndret(true); }} style={{ width: "auto" }}>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        {d.styrer && !visRev && <button className="secondary" onClick={() => setFest({ valg: "ny", tittel: "Fremdriftsmøte", dato: iso(new Date()), fra: "09:00", til: "10:00" })}>📅 Fest planen i kalenderen</button>}
        {fest && <div onClick={() => setFest(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(480px, 100%)", display: "grid", gap: 10 }}>
            <b style={{ fontSize: 16 }}>📅 Fest planen i kalenderen</b>
            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Planen lagres som ny revisjon og festes til hendelsen. Beskrivelsen av hendelsen får beskjed om det, så det kommer med i innkallingen.</span>
            <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Hendelse<select value={fest.valg} onChange={(e) => setFest({ ...fest, valg: e.target.value })}><option value="ny">＋ Ny hendelse …</option>{hendelser.map((h) => <option key={h.id} value={h.id}>{new Date(h.start).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" })} – {h.tittel}</option>)}</select></label>
            {fest.valg === "ny" && <><label style={{ display: "grid", gap: 3, fontSize: 13 }}>Tittel<input value={fest.tittel} onChange={(e) => setFest({ ...fest, tittel: e.target.value })} /></label>
              <div style={{ display: "flex", gap: 8 }}><label style={{ display: "grid", gap: 3, fontSize: 13, flex: 2 }}>Dato<input type="date" value={fest.dato} onChange={(e) => setFest({ ...fest, dato: e.target.value })} /></label>
                <label style={{ display: "grid", gap: 3, fontSize: 13, flex: 1 }}>Fra<input type="time" value={fest.fra} onChange={(e) => setFest({ ...fest, fra: e.target.value })} /></label><label style={{ display: "grid", gap: 3, fontSize: 13, flex: 1 }}>Til<input type="time" value={fest.til} onChange={(e) => setFest({ ...fest, til: e.target.value })} /></label></div></>}
            <div style={{ display: "flex", gap: 8 }}><button onClick={festPlan}>Fest planen</button><button className="secondary" onClick={() => setFest(null)}>Avbryt</button></div>
          </div></div>}
        {kan && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: 6 }}><input type="checkbox" style={{ width: "auto" }} checked={helgValg} onChange={(e) => { setHelgValg(e.target.checked); setEndret(true); }} /> Lørdag/søndag</label>}
        {kan && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: 6 }} title="Vis «x» i rutene i tillegg til firmafargen (gjelder alle og utskriften)"><input type="checkbox" style={{ width: "auto" }} checked={kryssValg} onChange={(e) => { setKryssValg(e.target.checked); setEndret(true); }} /> Kryss i rutene</label>}
        {d.styrer && !visRev && <button className={redigerer ? undefined : "secondary"} title={redigerer ? "Lagre og lås planen" : "Planen er låst så ingen endrer den ved et uhell – trykk for å endre"} onClick={async () => { if (redigerer && endret) await lagre(false); setRedigerer(!redigerer); }}>{redigerer ? "✓ Ferdig redigering" : "✏️ Rediger"}</button>}
        <span style={{ flex: 1 }} />
        {kan && <>{rader.some((z) => z.type === "seksjon") ? <select value="" onChange={(e) => { if (e.target.value) nySeksjon(e.target.value); }} style={{ width: "auto", fontWeight: 600 }}>
            <option value="">+ Seksjon …</option><option value="__forst">Øverst</option>{rader.filter((z) => z.type === "seksjon").map((z) => <option key={z.id} value={z.id}>Etter «{z.tekst || "Seksjon uten navn"}»</option>)}<option value="__sist">Nederst</option></select>
            : <button className="secondary" onClick={() => nySeksjon("__sist")}>+ Seksjon</button>}
          {rader.some((z) => z.type === "seksjon") ? <select value="" onChange={(e) => { const v = e.target.value; if (!v) return; if (v.startsWith("o:")) settInnEtter(v.slice(2), tomAkt()); else nyAktivitet(v === "__nederst" ? null : v); }} style={{ width: "auto", fontWeight: 600 }}>
            <option value="">+ Aktivitet …</option>{rader.filter((z) => z.type === "seksjon").flatMap((z) => [<option key={`${z.id}-o`} value={`o:${z.id}`}>Øverst i «{z.tekst || "Seksjon uten navn"}»</option>, <option key={z.id} value={z.id}>Nederst i «{z.tekst || "Seksjon uten navn"}»</option>])}<option value="__nederst">Nederst (uten seksjon)</option></select>
            : <button className="secondary" onClick={() => nyAktivitet(null)}>+ Aktivitet</button>}
          <button className="secondary" onClick={hentForslag} title="Hent aktiviteter i perioden fra den valgte hovedfremdriften">⤓ Hent fra hovedfremdrift</button>
          <button className="secondary" disabled={!antallAngre} onClick={angre} title="Angre siste endring (Ctrl+Z)">↶ Angre{antallAngre ? ` (${antallAngre})` : ""}</button><button className="secondary" disabled={!antallGjorOm} onClick={gjorOm} title="Gjør om (Ctrl+Y)">↷ Gjør om</button><span style={{ fontSize: 12, color: "var(--text-muted)", minWidth: 70 }}>{endret ? "Ikke lagret …" : auto}</span>
          <button disabled={lagrer} onClick={() => { if (confirm(`Lagre som Rev. ${(d?.revisjonNr ?? 0) + 1}? «Dato revidert» settes til i dag.`)) lagre(true); }}>📌 Lagre som revisjon</button>
          <button className="secondary" onClick={() => { const x = new Date(start); x.setDate(x.getDate() + 7); setNyPlan({ fra: iso(x) }); }} title="Lag ny plan – den du har nå, lagres som revisjon først">📄 Ny plan …</button>
          <button className="secondary" style={{ color: "#b45309" }} onClick={slettPlan} title="Tøm planen – den lagres som revisjon først">🧹 Tøm planen</button></>}
        <button className={visRevListe ? undefined : "secondary"} onClick={() => setVisRevListe(!visRevListe)} title="Alle lagrede revisjoner">🕘 Revisjoner ({versjoner.length})</button>
        <button className="secondary" onClick={skrivUt}>🖨 Skriv ut / PDF</button>
      </div>
      {feil && <div style={{ color: "#dc2626", fontSize: 13 }}>{feil}</div>}
      {visRevListe && <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10, display: "grid", gap: 4, background: "var(--card-bg, #fff)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ flex: 1 }}>🕘 Revisjoner</b><button className="secondary" onClick={() => setVisRevListe(false)}>✕</button></div>
        {!versjoner.length ? <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Ingen revisjoner ennå. «📌 Lagre som revisjon» lagrer planen slik den er, og «📄 Ny plan» og «🧹 Tøm planen» gjør det automatisk.</span>
          : [...versjoner].sort((a, b) => b.nr - a.nr).map((v) => <div key={v.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, padding: "4px 6px", borderRadius: 6, background: visRev?.id === v.id ? "rgba(245,158,11,.15)" : undefined }}>
            <b style={{ minWidth: 56 }}>Rev. {v.nr}</b><span style={{ flex: 1 }}>{dato(v.laget)}{v.lagetAv ? ` · ${v.lagetAv}` : ""}</span>
            <button className="secondary" style={{ padding: "1px 10px" }} onClick={() => apneRev(v.id)}>👁 Vis</button></div>)}
      </div>}
      {nyPlan && <div onClick={() => setNyPlan(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(520px, 100%)", display: "grid", gap: 10 }}>
          <b style={{ fontSize: 16 }}>📄 Ny 3-ukers plan</b>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Planen du har nå, lagres først som <b>Rev. {(d?.revisjonNr ?? 0) + 1}</b> (hvis den har aktiviteter), så den aldri forsvinner. Du finner den under 🕘 Revisjoner.</span>
          <label style={{ display: "grid", gap: 3, fontSize: 13 }}>Ny plan fra uka med<input type="date" value={nyPlan.fra} onChange={(e) => setNyPlan({ fra: e.target.value })} /></label>
          <button onClick={() => lagNyPlan("behold")} style={{ textAlign: "left" }}>➜ Fortsett med de samme linjene <span style={{ fontWeight: 400, opacity: .8 }}>– flytt perioden, rett kryssene</span></button>
          <button className="secondary" onClick={() => lagNyPlan("fremdrift")} style={{ textAlign: "left" }}>⤓ Start på nytt fra hovedfremdriften <span style={{ fontWeight: 400, opacity: .8 }}>– velg aktivitetene i perioden; det du har lagt inn og rettet i perioden, blir med</span></button>
          <button className="secondary" onClick={() => lagNyPlan("tom")} style={{ textAlign: "left" }}>☐ Tom plan</button>
          <button className="secondary" onClick={() => setNyPlan(null)}>Avbryt</button>
        </div></div>}
      {forslag && <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, display: "grid", gap: 8, background: "var(--card-bg, #fff)" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b style={{ flex: 1 }}>Fra hovedfremdrift{forslag.plan ? ` – ${forslag.plan}` : ""}: {forslag.l.length} aktiviteter i perioden</b>
          <button className="secondary" onClick={() => setForslag({ ...forslag, valgt: new Set(forslag.l.map((a) => a.uid)) })}>Velg alle</button><button className="secondary" onClick={() => setForslag({ ...forslag, valgt: new Set() })}>Ingen</button></div>
        {!forslag.l.length ? <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Ingen aktiviteter i hovedfremdriften overlapper disse tre ukene.</div>
          : <div style={{ maxHeight: 320, overflowY: "auto", display: "grid", gap: 2 }}>{forslag.l.map((a) => <label key={a.uid} style={{ display: "grid", gridTemplateColumns: "24px 1fr 200px 150px", gap: 8, alignItems: "center", fontSize: 13, padding: "3px 4px", borderBottom: "1px solid var(--border)" }}>
            <input type="checkbox" style={{ width: "auto" }} checked={forslag.valgt.has(a.uid)} onChange={(e) => { const v = new Set(forslag.valgt); if (e.target.checked) v.add(a.uid); else v.delete(a.uid); setForslag({ ...forslag, valgt: v }); }} />
            <span>{a.seksjon ? <span style={{ color: "var(--text-muted)" }}>{a.seksjon} › </span> : null}<b>{a.navn}</b></span><span style={{ color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.firma || "–"}</span>
            <span style={{ color: "var(--text-muted)" }}>{a.start ? dato(a.start) : "?"} – {a.slutt ? dato(a.slutt) : "?"}</span></label>)}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginRight: "auto" }}><input type="checkbox" style={{ width: "auto" }} checked={fjernTomme} onChange={(e) => { setFjernTomme(e.target.checked); try { localStorage.setItem("kortid-fjern-tomme", e.target.checked ? "1" : "0"); } catch { /* */ } }} /> Fjern linjer uten kryss i ukene som vises ({tommeLinjer})</label>
          <button className="secondary" onClick={() => setForslag(null)}>Avbryt</button><button disabled={!forslag.valgt.size && !(fjernTomme && tommeLinjer)} onClick={leggTilForslag}>{forslag.valgt.size ? `Legg til ${forslag.valgt.size} aktiviteter` : "Fjern linjene"}</button></div>
      </div>}
      {visRev && <div style={{ background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: 8, padding: "8px 12px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", color: "#78350f" }}>🔒 Viser <b>Rev. {visRev.nr}</b> fra {dato(visRev.laget)}{visRev.lagetAv ? ` (${visRev.lagetAv})` : ""} – kan ikke endres.<button className="secondary" onClick={() => setVisRev(null)}>Tilbake til gjeldende plan</button>{d.styrer && <button onClick={brukRevisjon}>↩ Bruk denne som gjeldende plan</button>}<button className="secondary" onClick={skrivUt}>🖨 Skriv ut denne</button></div>}
      <datalist id="kortid-firma">{d.firmaer.map((f) => <option key={f} value={f} />)}</datalist>
      <style>{`.kortid-lys input:not([type=checkbox]):not([list]), .kortid-lys select { background-color: #ffffff !important; color: #0f172a !important; border-color: #d6dce5 !important; } .kortid-lys input[list] { color: #0f172a !important; } .kortid-lys input::placeholder { color: #94a3b8 !important; }`}</style>
      <div className="kortid-lys" style={{ overflowX: "auto", background: "#ffffff", color: "#0f172a", borderRadius: 10, padding: 4 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 900, tableLayout: "fixed" }}>
          <thead>
            <tr><th style={{ ...cel, width: kan ? 300 : 260, border: "none" }} /><th style={{ ...cel, width: 190, border: "none" }} />{mnd.map((m, i) => <th key={i} colSpan={m.n} style={{ ...cel, background: "#e8edf5", color: "#0f172a", textTransform: "capitalize" }}>{m.navn}</th>)}</tr>
            <tr><th style={{ ...cel, border: "none" }} /><th style={{ ...cel, border: "none" }} />{uker.map((u, i) => <th key={i} colSpan={u.n} style={{ ...cel, background: "#e8edf5", color: "#0f172a" }}>{u.navn}</th>)}</tr>
            <tr><th style={{ ...cel, background: "#0f172a", color: "#fff", textAlign: "left" }}>Aktivitet</th><th style={{ ...cel, background: "#0f172a", color: "#fff", textAlign: "left" }}>Leverandør / entreprenør</th>
              {dager.map((x, i) => { const hd = hellig.get(iso(x)); return <th key={i} title={hd ?? undefined} style={{ ...cel, background: hd ? "#b91c1c" : fri(i) ? "#475569" : "#0f172a", color: "#fff", fontSize: 11, lineHeight: 1.2, borderLeft: i % perUke === 0 ? "2px solid #94a3b8" : undefined }}>{x.getDate()}<br />{UKEDAG[i % perUke]}</th>; })}</tr>
          </thead>
          <tbody>
            {vis.map((r, ri) => r.type === "seksjon" ? (
              <tr key={r.id} onContextMenu={(e) => hoyre(e, r.id)}><td colSpan={2 + dager.length} style={{ ...cel, background: "#e8edf5", fontWeight: 800 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>{kan ? <input value={r.tekst} title={r.tekst} placeholder="Seksjon (f.eks. bygg eller område)" onChange={(e) => endre(r.id, { tekst: e.target.value })} style={{ flex: 1, fontWeight: 800, background: "transparent" }} /> : <span style={{ flex: 1 }} title={r.tekst}>{r.tekst}</span>}
                  {kan && <Verktoy i={ri} n={rader.length} flytt={flytt} ny={() => settInnEtter(r.id, tomAkt())} slett={() => { setRader(rader.filter((z) => z.id !== r.id)); setEndret(true); }} />}</div></td></tr>
            ) : (
              <tr key={r.id} onContextMenu={(e) => hoyre(e, r.id)} style={hMeny?.id === r.id ? { outline: "2px solid #3b82f6", outlineOffset: -2 } : undefined}>
                <td style={cel}><div style={{ display: "flex", gap: 4, alignItems: "center" }}>{kan ? <input value={r.tekst} title={r.tekst} placeholder="Aktivitet" onChange={(e) => endre(r.id, { tekst: e.target.value })} style={{ flex: 1, minWidth: 0 }} /> : <span style={{ flex: 1 }} title={r.tekst}>{r.tekst}</span>}
                  {kan && <button className="secondary" style={{ padding: "0 6px", fontSize: 12, minWidth: 0, opacity: r.hendelseId ? 1 : 0.6 }} title="Koble til en hendelse i prosjektkalenderen" onClick={() => setVelgH(velgH === r.id ? null : r.id)}>📅</button>}
                  {kan && <Verktoy i={ri} n={rader.length} flytt={flytt} ny={() => settInnEtter(r.id, tomAkt())} slett={() => { setRader(rader.filter((z) => z.id !== r.id)); setEndret(true); }} />}</div>
                  {kan && velgH === r.id && <select autoFocus value={r.hendelseId ?? ""} onChange={(e) => { if (e.target.value === "__ny") { setVelgH(null); nyHendelse(r); return; } endre(r.id, { hendelseId: e.target.value || null }); setVelgH(null); }} style={{ width: "100%", marginTop: 4, fontSize: 12 }}>
                    <option value="">Ingen kobling</option><option value="__ny">＋ Ny hendelse fra aktiviteten</option>{hendelser.map((h) => <option key={h.id} value={h.id}>{new Date(h.start).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" })} – {h.tittel}{h.type ? ` (${h.type})` : ""}</option>)}</select>}
                  {r.hendelseId && velgH !== r.id && <div style={{ fontSize: 11, color: "#1d4ed8", marginTop: 2 }}>📅 {hNavn(r.hendelseId)}</div>}</td>
                <td style={{ ...cel, background: r.firma ? farge(r.firma) : "#ffffff" }}>{kan ? <input list="kortid-firma" value={r.firma} title={r.firma} placeholder="Firma / fag" onChange={(e) => endre(r.id, { firma: e.target.value })} style={{ width: "100%", background: "transparent", border: "none" }} /> : r.firma}</td>
                {dager.map((x, i) => { const dag = iso(x); const p = r.dager.includes(dag); return <td key={i} onMouseDown={(e) => { if (!kan) return; e.preventDefault(); const sett = !p; dra.current = { sett }; settDag(r.id, dag, sett); }} onMouseEnter={() => { if (kan && dra.current) settDag(r.id, dag, dra.current.sett); }} style={{ ...cel, textAlign: "center", fontWeight: 700, cursor: kan ? "pointer" : "default", userSelect: "none", background: p ? farge(r.firma) : hellig.has(dag) ? "#fde8e8" : fri(i) ? "#e9edf2" : "#ffffff", borderLeft: i % perUke === 0 ? "2px solid #94a3b8" : undefined }} title={hellig.get(dag)}>{p && kryssValg ? "x" : ""}</td>; })}
              </tr>))}
            {!vis.length && <tr><td colSpan={2 + dager.length} style={{ ...cel, color: "var(--text-muted)", textAlign: "center", padding: 16 }}>{kan ? "Ingen aktiviteter ennå – trykk «+ Aktivitet»." : "Planen er tom."}</td></tr>}
          </tbody>
        </table>
      </div>
      {hMeny && (() => { const i = rader.findIndex((x) => x.id === hMeny.id); const r = rader[i]; if (!r) return null; const akt = r.type === "aktivitet";
        const slett = () => { if (akt && (r.tekst || r.dager.length) && !confirm(`Slette linjen «${r.tekst || "uten navn"}»?`)) return; setRader((l) => l.filter((z) => z.id !== r.id)); setEndret(true); };
        const seksjon = (): Rad => ({ id: nyId(), type: "seksjon", tekst: "", firma: "", dager: [] });
        return <Hoyremeny x={hMeny.x} y={hMeny.y} lukk={() => setHMeny(null)} tittel={akt ? r.tekst || "Aktivitet uten navn" : `Seksjon: ${r.tekst || "uten navn"}`} valg={[
          { ikon: "＋", tekst: "Ny linje over", onClick: () => settInnOver(r.id, tomAkt()) }, { ikon: "＋", tekst: "Ny linje under", onClick: () => settInnEtter(r.id, tomAkt()) },
          { ikon: "▤", tekst: "Ny seksjon over", onClick: () => settInnOver(r.id, seksjon()) }, { ikon: "▤", tekst: "Ny seksjon under", onClick: () => settInnEtter(r.id, seksjon()) },
          "skille",
          { ikon: "↑", tekst: "Flytt opp", onClick: () => flytt(i, i - 1), av: i === 0 }, { ikon: "↓", tekst: "Flytt ned", onClick: () => flytt(i, i + 1), av: i === rader.length - 1 },
          ...(akt ? ["skille" as const,
            { ikon: "📅", tekst: r.hendelseId ? "Endre kobling til hendelse …" : "Koble til hendelse …", onClick: () => setVelgH(r.id) },
            { ikon: "⧉", tekst: "Dupliser linjen", onClick: () => settInnEtter(r.id, { ...r, id: nyId(), kilde: undefined, hendelseId: null }) },
            { ikon: "🧹", tekst: "Tøm dagene på linjen", onClick: () => endre(r.id, { dager: [] }), av: !r.dager.length }] : []),
          "skille",
          { ikon: "🗑", tekst: akt ? "Slett linjen" : "Slett seksjonen (linjene blir stående)", onClick: slett, farlig: true },
        ]} />; })()}
      {kan && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Klikk på en dag for å sette eller fjerne den – eller trykk og dra over flere ruter. Høyreklikk på en linje for flere valg (ny linje over/under, seksjon, flytt, dupliser, slett). ＋ legger inn en ny aktivitet rett under linjen. 📅 kobler aktiviteten til en hendelse i prosjektkalenderen. Hvert firma får sin egen farge automatisk. Endringer lagres automatisk. Trykk «📌 Lagre som revisjon» når planen skal sendes ut – da får den nytt revisjonsnummer og «Dato revidert».</div>}
    </div>
  );
}

function Verktoy({ i, n, flytt, slett, ny }: { i: number; n: number; flytt: (i: number, til: number) => void; slett: () => void; ny?: () => void }) {
  const k: CSSProperties = { padding: "0 6px", fontSize: 12, minWidth: 0 };
  return <span style={{ display: "inline-flex", gap: 2 }}>{ny && <button className="secondary" style={k} onClick={ny} title="Ny aktivitet rett under">＋</button>}<button className="secondary" style={k} disabled={i === 0} onClick={() => flytt(i, i - 1)} title="Flytt opp">↑</button><button className="secondary" style={k} disabled={i === n - 1} onClick={() => flytt(i, i + 1)} title="Flytt ned">↓</button><button className="secondary" style={{ ...k, color: "#dc2626" }} onClick={() => { if (confirm("Slette linjen?")) slett(); }} title="Slett">✕</button></span>;
}
