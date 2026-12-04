"use client";

import { useEffect, useRef, useState } from "react";
import { criadorPendente } from "./FarmForm";
import { isCalfRefugo, isHead } from "../../lib/catalog";
import { destinoOf } from "../../lib/refugo-destino";

// Número que "sobe" até o valor ao aparecer (respeita quem prefere menos movimento)
export function CountUp({ value, ms = 900 }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    const start = performance.now();
    const a = from.current;
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown.toLocaleString("pt-BR");
}

// Resumo no topo das abas Fazenda e Desembarque
export default function Kpis({ tab, farms, entries, criadores }) {
  // crias separadas da vaca parida não são cabeças desembarcadas (a vaca já foi contada)
  const heads = (list) => list.filter(isHead).reduce((t, e) => t + (Number(e.quantity) || 0), 0);
  const calves = entries.filter(isCalfRefugo).reduce((t, e) => t + (Number(e.quantity) || 0), 0);
  const today = new Date().toLocaleDateString("sv-SE");
  const items = tab === "farm"
    ? [
        { label: "Fazendas", value: farms.length, hint: "cadastradas", hl: true },
        { label: "Sem criador", value: farms.filter((f) => criadorPendente(f, criadores)).length, hint: "sem criador ou com criador desativado", tone: "warn" },
        { label: "Com desembarque", value: new Set(entries.map((e) => e.farm)).size, hint: "já mandaram gado" },
        { label: "Cabeças", value: heads(entries), hint: "desembarcadas no total" },
      ]
    : [
        { label: "Cabeças", value: heads(entries.filter((e) => e.kind !== "REFUGO")), hint: "gado normal", hl: true },
        { label: "Hoje", value: heads(entries.filter((e) => e.arrivedAt && new Date(e.arrivedAt).toLocaleDateString("sv-SE") === today)), hint: "cabeças desembarcadas hoje" },
        { label: "Refugo", value: heads(entries.filter((e) => e.kind === "REFUGO")), hint: calves ? `cabeças com problema · + ${calves} ${calves === 1 ? "cria separada" : "crias separadas"}` : "cabeças com problema", tone: "warn" },
        // "Sem lote" é o que falta vincular: a cria separada também precisa ir para um lote de refugo
        { label: "Sem lote", value: entries.filter((e) => !e.lotId && destinoOf(e) === "RECINTO").reduce((t, e) => t + (Number(e.quantity) || 0), 0), hint: (() => { const c = entries.filter((e) => !e.lotId && destinoOf(e) === "RECINTO" && isCalfRefugo(e)).reduce((t, e) => t + (Number(e.quantity) || 0), 0); return c ? `falta vincular na aba Lotes · inclui ${c} ${c === 1 ? "cria" : "crias"}` : "falta vincular na aba Lotes"; })(), tone: "info" },
      ];
  return (
    <dl className="kpis">
      {items.map((k, i) => (
        <div key={k.label} className={`kpi${k.hl ? " hl" : ""}${k.tone ? ` t-${k.tone}` : ""}`} style={{ "--i": i }}>
          <dt>{k.label}</dt>
          <dd><CountUp value={k.value} /></dd>
          <p>{k.hint}</p>
        </div>
      ))}
    </dl>
  );
}
