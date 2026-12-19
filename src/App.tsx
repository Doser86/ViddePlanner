import { useEffect, useState } from "react";
import logo from "./logo.png";
import hoveSort from "./hove-logo-sort.png";
import hoveHvit from "./hove-logo-hvit.png";
import ProsjektPlanlegger from "./components/ProsjektPlanlegger";
import ProsjektKortid from "./pages/ProsjektKortid";
import { UpdateBanner, type UpdateInfo } from "./components/UpdateBanner";
import { MtnDialog } from "./components/MtnDialog";
import { MtnSynk } from "./components/MtnSynk";
import { SPRAK_LISTE, hentSprak, settSprak, useSprak } from "./sprak";
import { useMeny } from "./meny";

const np = () => (window as any).nordplanner;
// Ikoner i streken som ViddePDF (enkle linjeikoner, arver fargen)
const IKON: Record<string, string> = {
  plan: "M3 5h8M3 10h12M3 15h6M13 5h8M9 15h12M17 10h4", uker: "M4 6h16v14H4zM4 10h16M9 6v14M14 6v14M8 3v4M16 3v4",
  prosjekter: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", ny: "M12 5v14M5 12h14",
  apne: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1M3 7v10a2 2 0 0 0 2 2h12l4-8H7l-4 8", importer: "M12 3v12M7 10l5 5 5-5M4 19h16",
  mtn: "M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 9a4 4 0 0 1-1 9zM12 11v6M9 14l3 3 3-3", sol: "M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  maane: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z", oppdater: "M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4",
};
const Ikon = ({ navn, str = 20 }: { navn: string; str?: number }) => <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={IKON[navn]} /></svg>;
// Streken til venstre (som ViddePDF): ikon med tekst under, valgt knapp markert
function Strek({ valg, bunn }: { valg: { id: string; ikon: string; tekst: string; aktiv?: boolean; onClick: () => void; tittel?: string }[]; bunn: React.ReactNode }) {
  return <nav className="vp-strek">
    <img src={logo} alt="ViddePlanner" className="vp-strek-logo" />
    {valg.map((v) => <button key={v.id} className={`vp-strek-knapp${v.aktiv ? " aktiv" : ""}`} onClick={v.onClick} title={v.tittel ?? v.tekst}><span className="vp-strek-ikon"><Ikon navn={v.ikon} /></span><span className="vp-strek-tekst">{v.tekst}</span></button>)}
    <span className="np-rom" />{bunn}
  </nav>;
}
type Prosjekt = { id: string; navn: string; fil?: string };
function hentTema() { return (document.documentElement.dataset.theme || localStorage.getItem("nordplanner.tema") || "light") as "light" | "dark"; }

export function App() {
  const [tema, setTema] = useState<"light" | "dark">(hentTema());
  const byttTema = () => { const ny = tema === "light" ? "dark" : "light"; localStorage.setItem("nordplanner.tema", ny); document.documentElement.dataset.theme = ny; setTema(ny); };
  const temaKnapp = <button className="vp-strek-knapp" title="Bytt tema" onClick={byttTema}><span className="vp-strek-ikon"><Ikon navn={tema === "light" ? "maane" : "sol"} /></span><span className="vp-strek-tekst">{tema === "light" ? "Mørkt" : "Lyst"}</span></button>;
  const sjekkOppdatering = async () => { try { const u = await np()?.update?.check(true); if (u) setUpdate(u); else alert("Du har siste versjon av ViddePlanner."); } catch { alert("Kunne ikke se etter oppdateringer. Sjekk nettet og prøv igjen."); } };
  const oppdKnapp = <button className="vp-strek-knapp" title="Se etter oppdateringer" onClick={sjekkOppdatering}><span className="vp-strek-ikon"><Ikon navn="oppdater" /></span><span className="vp-strek-tekst">Oppdater</span></button>;

  const sprakNaa = useSprak();
  const sprakVelger = (
    <select className="vp-sprak" value={sprakNaa} title="Språk / Language" onChange={(e) => settSprak(e.target.value as any)}>
      {SPRAK_LISTE.map((s) => <option key={s.kode} value={s.kode}>{s.flagg} {s.navn}</option>)}
    </select>
  );

  const [liste, setListe] = useState<Prosjekt[]>([]);
  const [valgt, setValgt] = useState<Prosjekt | null>(null);
  const [fane, setFane] = useState<"plan" | "kortid">((new URLSearchParams(window.location.search).get("fane") as any) || "plan");
  const [nyNavn, setNyNavn] = useState<string | null>(new URLSearchParams(window.location.search).get("ny") ? "Nytt prosjekt" : null);
  const [travel, setTravel] = useState("");
  const [innholdNr, setInnholdNr] = useState(0); // øker når synk har endret planene → planleggeren lastes på nytt
  const [synkKlar, setSynkKlar] = useState(false);
  const [mtn, setMtn] = useState<null | { mode: "pull" | "push"; localId?: string }>(new URLSearchParams(window.location.search).get("mtn") ? { mode: "pull" } : null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updProgress, setUpdProgress] = useState<number | null>(null);
  useEffect(() => { const n = np(); if (!n?.update) return; n.update.onAvailable((i: UpdateInfo) => setUpdate(i)); n.update.onProgress((pr: number) => setUpdProgress(pr)); }, []);
  const installUpdate = async () => {
    setUpdProgress(0);
    try { const r = await np().update.install();
      if (r?.how === "opened") alert("Installasjonen er startet. Følg veiledningen, og start ViddePlanner på nytt etterpå.");
      else if (r?.how === "appimage") alert("Den nye versjonen ligger i Nedlastinger. Start den derfra.");
      else if (r?.file) alert("Filen er lastet ned til Nedlastinger. Dobbeltklikk den for å installere.");
      setUpdate(null);
    } catch { alert("Kunne ikke laste ned oppdateringen."); }
    setUpdProgress(null);
  };
  const mtnDialog = mtn ? <MtnDialog mode={mtn.mode} localId={mtn.localId} onClose={() => setMtn(null)} onOpened={(pr) => { setMtn(null); last(); setSynkKlar(false); setValgt(pr); }} /> : null;
  const updateBanner = update ? <UpdateBanner info={update} progress={updProgress} onInstall={installUpdate} onLater={() => setUpdate(null)} onSkip={() => { np().update.skip(update.version); setUpdate(null); }} /> : null;
  const last = () => np()?.liste().then((l: Prosjekt[]) => setListe(l || []));
  useEffect(() => { last(); const o = new URLSearchParams(window.location.search).get("open"); if (o) np()?.liste().then((l: Prosjekt[]) => { const p = (l || []).find((x) => x.id === o); if (p) setValgt(p); }); }, []);

  const lagProsjekt = async (navn: string) => { setNyNavn(null); const p = await np().nyttProsjekt(navn.trim() || "Nytt prosjekt"); if (p && p.id) setValgt(p); };
  const aapneFil = async () => { const p = await np().aapne(); if (p && p.id) setValgt(p); else if (p && p.feil) alert(p.feil); };
  const importer = async () => { setTravel("Leser fila ..."); try { const p = await np().importerFil(); if (p && p.id) setValgt(p); else if (p && p.feil) alert(p.feil); } finally { setTravel(""); } };

  const lukkProsjekt = () => { setValgt(null); setFane("plan"); setSynkKlar(false); last(); };
  useMeny({
    ny: () => { setValgt(null); setNyNavn("Nytt prosjekt"); }, aapne: aapneFil, importer, mtnHent: () => setMtn({ mode: "pull" }), tema: byttTema,
    lukk: !!valgt && lukkProsjekt,
    lagreSom: !!valgt && (async () => { const r = await np().lagreSom(valgt!.id); if (r?.feil) alert(r.feil); }),
    plan: !!valgt && (() => setFane("plan")), kortid: !!valgt && (() => setFane("kortid")),
  });

  if (!np()) return <div className="start-side"><p>ViddePlanner må kjøre som skrivebordsprogram.</p></div>;

  if (valgt) return (
    <div className="vp-skall">
      <Strek valg={[{ id: "plan", ikon: "plan", tekst: "Planlegger", aktiv: fane === "plan", onClick: () => setFane("plan") }, { id: "kortid", ikon: "uker", tekst: "3 uker", tittel: "3-ukers plan (kortidsplan)", aktiv: fane === "kortid", onClick: () => setFane("kortid") },
        { id: "prosjekter", ikon: "prosjekter", tekst: "Prosjekter", tittel: "Tilbake til prosjektene", onClick: lukkProsjekt }]} bunn={<>{oppdKnapp}{temaKnapp}{sprakVelger}</>} />
      <div className="vp-hoved">
      <div className="vp-topp">
        <b className="vp-tittel">{valgt.navn}</b>{valgt.fil && <small className="vp-fil" title={valgt.fil}>{valgt.fil}</small>}
        <span className="np-rom" />
        <MtnSynk key={valgt.id} localId={valgt.id} onEndret={() => setInnholdNr((n) => n + 1)} onKlar={() => setSynkKlar(true)} />
      </div>
      <div className="np-innhold vp-innhold">
        {!synkKlar ? <p className="start-travel" style={{ padding: 24 }}>Synker med MTN-reg …</p>
          : fane === "plan" ? <ProsjektPlanlegger key={`p${innholdNr}`} prosjektId={valgt.id} /> : <ProsjektKortid key={`k${innholdNr}`} prosjektId={valgt.id} />}
      </div>
      </div>
      {updateBanner}{mtnDialog}
    </div>
  );

  return (
    <div className="vp-skall">
      <Strek valg={[{ id: "prosjekter", ikon: "prosjekter", tekst: "Prosjekter", aktiv: true, onClick: () => {} }, { id: "ny", ikon: "ny", tekst: "Nytt", tittel: "Nytt prosjekt", onClick: () => setNyNavn("Nytt prosjekt") },
        { id: "apne", ikon: "apne", tekst: "Åpne", tittel: "Åpne .nplan", onClick: aapneFil }, { id: "importer", ikon: "importer", tekst: "Importer", tittel: "Importer fra MS Project", onClick: importer }, { id: "mtn", ikon: "mtn", tekst: "MTN-reg", tittel: "Hent fra MTN-reg", onClick: () => setMtn({ mode: "pull" }) }]}
        bunn={<>{oppdKnapp}{temaKnapp}{sprakVelger}</>} />
      <div className="vp-hoved">
      <div className="vp-topp"><b className="vp-tittel">Prosjekter</b><span className="np-rom" /></div>
      <div className="vp-start">
        <div className="vp-start-hode">
          <div><h1>ViddePlanner</h1><p className="start-under">Fremdriftsplanlegging som MS Project - helt offline. Planene dine er dine egne filer.</p></div>
          <div className="start-knapper">
            <button className="primary" onClick={() => setNyNavn("Nytt prosjekt")}>+ Nytt prosjekt</button>
            <button className="sekundaer" onClick={aapneFil}>📂 Åpne .nplan</button>
            <button className="sekundaer" onClick={importer}>⬇ Importer fra MS Project</button>
            <button className="sekundaer" onClick={() => setMtn({ mode: "pull" })}>↓ Hent fra MTN-reg</button>
          </div>
        </div>
        {travel && <p className="start-travel">{travel}</p>}
        <p className="start-hint">MS Project / Primavera: eksporter planen til XML og velg den her. (.mpp/.xer kommer når Java/MPXJ er lagt inn.)</p>
        <div className="start-liste">
          <h2>Siste prosjekter</h2>
          {liste.length ? <div className="start-rutenett">
            {liste.map((p) => (
              <button key={p.id} className="start-kort" onClick={() => { setSynkKlar(false); setValgt(p); }}>
                <span className="start-kort-ikon"><Ikon navn="plan" /></span><span className="start-kort-tekst"><b>{p.navn}</b><small>{p.fil}</small></span>
              </button>
            ))}
          </div> : <p className="start-tom">Ingen prosjekter ennå. Lag et nytt, åpne en .nplan-fil eller importer fra MS Project.</p>}
        </div>
        <div className="start-bunn"><span>Utviklet av</span><img src={tema === "light" ? hoveSort : hoveHvit} className="hove-logo" alt="Høve Automasjon & Design" /></div>
      </div>
      </div>
      {updateBanner}{mtnDialog}

      {nyNavn !== null && (
        <div className="np-overlegg" onClick={() => setNyNavn(null)}>
          <form className="np-dialog" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); lagProsjekt(nyNavn); }}>
            <h3>Nytt prosjekt</h3>
            <label>Navn på prosjektet
              <input autoFocus value={nyNavn} onChange={(e) => setNyNavn(e.target.value)} />
            </label>
            <div className="np-dialog-knapper">
              <button type="submit" className="primary">Lag prosjekt</button>
              <button type="button" className="sekundaer" onClick={() => setNyNavn(null)}>Avbryt</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
