// Nettverksdiagram (som i MS Project): én boks per aktivitet med nr, navn, start, slutt og varighet, plassert i kolonner etter avhengighetene.
// Kritiske aktiviteter har rød ramme; klikk velger aktiviteten i Gantt. Sammendrag og inaktive aktiviteter vises ikke.
import { useMemo } from "react";
import { fraIso, type Beregnet, type PlanAkt } from "./planMotor";

const B = 176, H = 70, DX = 216, DY = 84;
const kort = (s: string) => fraIso(s).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "2-digit" });
export default function PlanNettverk({ l, ber, merket, velg }: { l: PlanAkt[]; ber: Beregnet[]; merket: number | null; velg: (i: number) => void }) {
  const lag = useMemo(() => {
    const med = l.map((_, i) => i).filter((i) => !ber[i]?.sammendrag && !l[i].inaktiv); const pos = new Map(l.map((a, i) => [a.uid, i])); const iMed = new Set(med);
    const dybde = new Map<number, number>(); const pa = new Set<number>();
    const d = (i: number): number => { const v = dybde.get(i); if (v !== undefined) return v; if (pa.has(i)) return 0; pa.add(i);
      let m = 0; for (const f of l[i].forgjengere ?? []) { const j = pos.get(f.uid); if (j === undefined || !iMed.has(j)) continue; m = Math.max(m, d(j) + 1); } pa.delete(i); dybde.set(i, m); return m; };
    for (const i of med) d(i);
    const kol = new Map<number, number[]>(); for (const i of med) { const k = dybde.get(i) ?? 0; kol.set(k, [...(kol.get(k) ?? []), i]); }
    const xy = new Map<number, { x: number; y: number }>(); let maksRad = 0;
    for (const [k, ii] of kol) { ii.sort((a, b) => ber[a].es - ber[b].es || a - b); ii.forEach((i, r) => xy.set(i, { x: 20 + k * DX, y: 20 + r * DY })); maksRad = Math.max(maksRad, ii.length); }
    const lenker: { fra: number; til: number; type: string; kritisk: boolean }[] = [];
    for (const i of med) for (const f of l[i].forgjengere ?? []) { const j = pos.get(f.uid); if (j !== undefined && xy.has(j)) lenker.push({ fra: j, til: i, type: f.type, kritisk: !!(ber[i].kritisk && ber[j].kritisk) }); }
    return { xy, lenker, w: 40 + Math.max(1, kol.size) * DX, h: 40 + Math.max(1, maksRad) * DY };
  }, [l, ber]);
  if (!lag.xy.size) return <div className="card" style={{ margin: 0, color: "var(--text-muted)" }}>Ingen aktiviteter å vise.</div>;
  return <div className="card" style={{ margin: 0, padding: 0, overflow: "auto", maxHeight: "74vh" }}>
    <div style={{ position: "relative", width: lag.w, height: lag.h }}>
      <svg width={lag.w} height={lag.h} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        <defs><marker id="nv-pil" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#64748b" /></marker><marker id="nv-pil-k" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#dc2626" /></marker></defs>
        {lag.lenker.map((k, n) => { const a = lag.xy.get(k.fra)!, b = lag.xy.get(k.til)!; const x1 = k.type === "SS" || k.type === "SF" ? a.x : a.x + B, y1 = a.y + H / 2; const x2 = k.type === "FF" || k.type === "SF" ? b.x + B : b.x, y2 = b.y + H / 2; const m = Math.max(24, Math.abs(x2 - x1) / 2);
          return <path key={n} d={`M${x1},${y1} C${x1 + (x1 === a.x ? -m : m)},${y1} ${x2 + (x2 === b.x ? -m : m)},${y2} ${x2},${y2}`} fill="none" stroke={k.kritisk ? "#dc2626" : "#94a3b8"} strokeWidth={k.kritisk ? 1.8 : 1.2} markerEnd={`url(#${k.kritisk ? "nv-pil-k" : "nv-pil"})`} />; })}
      </svg>
      {[...lag.xy.entries()].map(([i, p]) => { const a = l[i], b = ber[i]; const valgt = merket === i;
        return <div key={a.uid} onClick={() => velg(i)} title={`${b.wbs} ${a.navn}`} style={{ position: "absolute", left: p.x, top: p.y, width: B, height: H, boxSizing: "border-box", cursor: "pointer", background: "var(--card-bg, #fff)", borderRadius: b.milepael ? 14 : 6,
          border: `${b.kritisk ? 2 : 1}px solid ${b.kritisk ? "#dc2626" : "#94a3b8"}`, boxShadow: valgt ? "0 0 0 3px rgba(37,99,235,0.45)" : undefined, padding: "4px 7px", fontSize: 11, display: "grid", gridTemplateRows: "auto auto auto", gap: 1, overflow: "hidden" }}>
          <div style={{ display: "flex", gap: 6, fontWeight: 700, fontSize: 12, overflow: "hidden" }}><span style={{ color: "var(--text-muted)" }}>{b.nr}</span><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.milepael ? "◆ " : ""}{a.navn}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)" }}><span>{`Start ${kort(b.start)}`}</span><span>{b.milepael ? "" : `${b.ef - b.es + 1} d`}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)" }}><span>{`Slutt ${kort(b.slutt)}`}</span><span>{a.ferdig ? `${a.ferdig} %` : ""}</span></div>
          {(a.ferdig || 0) > 0 && <div style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${Math.min(100, a.ferdig || 0)}%`, background: "#16a34a" }} />}
        </div>; })}
    </div>
  </div>;
}
