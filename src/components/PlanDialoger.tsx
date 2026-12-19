// Vinduer i planleggeren: gjentakende aktivitet, endre flere valgte samtidig og oppdatere fremdriften til statusdato.
import { useState, type ReactNode } from "react";
import { BEGRENSNINGER, type Begrensning, type PlanAkt } from "./planMotor";
import { type Gjentak } from "./planVerktoy";

function Vindu({ tittel, lukk, children }: { tittel: string; lukk: () => void; children: ReactNode }) {
  return <div onClick={lukk} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
    <div onClick={(e) => e.stopPropagation()} className="card" style={{ margin: 0, width: "min(520px, 100%)", display: "grid", gap: 10, maxHeight: "90vh", overflowY: "auto" }}>
      <div style={{ display: "flex", alignItems: "center" }}><b style={{ fontSize: 16, flex: 1 }}>{tittel}</b><button className="secondary" onClick={lukk}>✕</button></div>{children}</div></div>;
}
const felt = { display: "grid", gap: 3, fontSize: 13 } as const;
const UKEDAGER = ["Søndag", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag"];

export function GjentakVindu({ start, datoer, lukk, ok }: { start: string; datoer: (g: Gjentak) => string[]; lukk: () => void; ok: (g: Gjentak, datoer: string[]) => void }) {
  const [g, setG] = useState<Gjentak>({ navn: "Byggemøte", varighet: 0, hver: "uke", ukedag: 2, fra: start, til: "", antall: 10 });
  const sett = (e: Partial<Gjentak>) => setG((x) => ({ ...x, ...e }));
  const l = datoer(g); const kanLage = !!g.navn.trim() && l.length > 0 && (!!g.til || (g.antall ?? 0) > 0);
  return <Vindu tittel="🔁 Gjentakende aktivitet" lukk={lukk}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Som i MS Project: et sammendrag med én aktivitet per gang, hver på sin dato. Faller en dato på en fridag, flyttes den til neste arbeidsdag.</span>
    <label style={felt}>Navn<input value={g.navn} onChange={(e) => sett({ navn: e.target.value })} /></label>
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      <label style={felt}>Gjentas<select value={g.hver} onChange={(e) => sett({ hver: e.target.value as Gjentak["hver"] })} style={{ width: "auto" }}><option value="dag">Hver arbeidsdag</option><option value="uke">Hver uke</option><option value="2uker">Annenhver uke</option><option value="maned">Hver måned</option></select></label>
      {(g.hver === "uke" || g.hver === "2uker") && <label style={felt}>Ukedag<select value={g.ukedag} onChange={(e) => sett({ ukedag: Number(e.target.value) })} style={{ width: "auto" }}>{[1, 2, 3, 4, 5, 6, 0].map((k) => <option key={k} value={k}>{UKEDAGER[k]}</option>)}</select></label>}
      <label style={felt} title="0 = milepæl (f.eks. et møte)">Varighet (dager)<input type="number" min={0} max={60} value={g.varighet} onChange={(e) => sett({ varighet: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} style={{ width: 80 }} /></label>
    </div>
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      <label style={felt}>Fra<input type="date" value={g.fra} onChange={(e) => e.target.value && sett({ fra: e.target.value })} /></label>
      <label style={felt}>Til (valgfritt)<input type="date" value={g.til} onChange={(e) => sett({ til: e.target.value, antall: e.target.value ? null : g.antall ?? 10 })} /></label>
      <label style={felt}>Eller antall ganger<input type="number" min={1} max={400} value={g.antall ?? ""} disabled={!!g.til} onChange={(e) => sett({ antall: Math.max(1, Math.min(400, Number(e.target.value) || 1)) })} style={{ width: 90 }} /></label>
    </div>
    <span style={{ fontSize: 13 }}>{l.length ? <>{`${l.length} ganger:`} {l.slice(0, 6).map((k) => new Date(`${k}T12:00:00`).toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short" })).join(", ")}{l.length > 6 ? " …" : ""}</> : "Ingen datoer med dette oppsettet."}</span>
    <div style={{ display: "flex", gap: 8 }}><button disabled={!kanLage} onClick={() => ok(g, l)}>Sett inn</button><button className="secondary" onClick={lukk}>Avbryt</button></div>
  </Vindu>;
}

// Felt som står tomt, endres ikke. Gjelder alle valgte (ikke sammendrag).
export type FlereEndring = Partial<Pick<PlanAkt, "varighet" | "firma" | "ferdig" | "begrensning" | "begrensningDato" | "frist" | "notat" | "manuell" | "inaktiv">>;
export function EndreFlereVindu({ antall, firmaer, lukk, ok }: { antall: number; firmaer: string[]; lukk: () => void; ok: (e: FlereEndring) => void }) {
  const [v, setV] = useState({ varighet: "", firma: "", ferdig: "", begrensning: "", begrensningDato: "", frist: "", notat: "", modus: "", aktiv: "" });
  const sett = (e: Partial<typeof v>) => setV((x) => ({ ...x, ...e }));
  const lag = (): FlereEndring => { const e: FlereEndring = {};
    if (v.varighet.trim() !== "" && Number(v.varighet) >= 0) e.varighet = Math.round(Number(v.varighet.replace(",", ".")));
    if (v.firma.trim()) e.firma = v.firma.trim() === "-" ? null : v.firma.trim();
    if (v.ferdig !== "") e.ferdig = Math.max(0, Math.min(100, Number(v.ferdig) || 0));
    if (v.begrensning) { e.begrensning = v.begrensning as Begrensning; e.begrensningDato = v.begrensning === "ASAP" ? null : v.begrensningDato || null; }
    if (v.frist) e.frist = v.frist; if (v.notat.trim()) e.notat = v.notat.trim();
    if (v.modus) e.manuell = v.modus === "manuell"; if (v.aktiv) e.inaktiv = v.aktiv === "inaktiv";
    return e; };
  const e = lag(); const n = Object.keys(e).length;
  return <Vindu tittel={`✎ Endre ${antall} valgte aktiviteter`} lukk={lukk}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Fyll inn det som skal endres – felt som står tomme, blir som de er. Sammendrag endres ikke.</span>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      <label style={felt}>Varighet (dager)<input value={v.varighet} onChange={(x) => sett({ varighet: x.target.value })} placeholder="uendret" /></label>
      <label style={felt}>% fullført<input type="number" min={0} max={100} value={v.ferdig} onChange={(x) => sett({ ferdig: x.target.value })} placeholder="uendret" /></label>
      <label style={felt}>Fag/firma<input list="plan-flere-firma" value={v.firma} onChange={(x) => sett({ firma: x.target.value })} placeholder="uendret («-» fjerner)" /><datalist id="plan-flere-firma">{firmaer.map((f) => <option key={f} value={f} />)}</datalist></label>
      <label style={felt}>Frist<input type="date" value={v.frist} onChange={(x) => sett({ frist: x.target.value })} /></label>
      <label style={felt}>Begrensning<select value={v.begrensning} onChange={(x) => sett({ begrensning: x.target.value })}><option value="">uendret</option>{BEGRENSNINGER.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label style={felt}>Begrensningsdato<input type="date" value={v.begrensningDato} disabled={!v.begrensning || v.begrensning === "ASAP"} onChange={(x) => sett({ begrensningDato: x.target.value })} /></label>
      <label style={felt}>Planlegging<select value={v.modus} onChange={(x) => sett({ modus: x.target.value })}><option value="">uendret</option><option value="auto">Automatisk</option><option value="manuell">Manuell</option></select></label>
      <label style={felt}>Aktiv<select value={v.aktiv} onChange={(x) => sett({ aktiv: x.target.value })}><option value="">uendret</option><option value="aktiv">Aktiv</option><option value="inaktiv">Inaktiv</option></select></label>
    </div>
    <label style={felt}>Notat (erstatter notatet)<textarea rows={2} value={v.notat} onChange={(x) => sett({ notat: x.target.value })} placeholder="uendret" /></label>
    <div style={{ display: "flex", gap: 8 }}><button disabled={!n} onClick={() => ok(e)}>{`Endre ${antall} aktiviteter`}</button><button className="secondary" onClick={lukk}>Avbryt</button></div>
  </Vindu>;
}

export function StatusVindu({ status, lukk, ok }: { status: string; lukk: () => void; ok: (status: string, oppdater: boolean, bareOke: boolean) => void }) {
  const [s, setS] = useState(status); const [opp, setOpp] = useState(true); const [oke, setOke] = useState(true);
  return <Vindu tittel="📍 Statusdato og oppdater prosjekt" lukk={lukk}>
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Statusdatoen er datoen fremdriften måles mot. Den vises som en blå linje i Gantt, med fremdriftslinjen som viser hva som ligger etter (til venstre) og foran (til høyre).</span>
    <label style={felt}>Statusdato<input type="date" value={s} onChange={(e) => e.target.value && setS(e.target.value)} /></label>
    <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" style={{ width: "auto" }} checked={opp} onChange={(e) => setOpp(e.target.checked)} /> Oppdater % fullført etter planen fram til statusdatoen (som «Oppdater prosjekt» i MS Project)</label>
    {opp && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: 22 }}><input type="checkbox" style={{ width: "auto" }} checked={oke} onChange={(e) => setOke(e.target.checked)} /> Bare øke – aktiviteter som er kommet lenger enn planen, blir som de er</label>}
    <div style={{ display: "flex", gap: 8 }}><button onClick={() => ok(s, opp, oke)}>OK</button><button className="secondary" onClick={lukk}>Avbryt</button></div>
  </Vindu>;
}
