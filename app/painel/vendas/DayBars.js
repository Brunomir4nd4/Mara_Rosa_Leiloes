// Gráfico de barras "Por dia de leilão" do relatório de vendas (PDF/impressão).
// Uma série só (total vendido no dia): uma cor, sem legenda; o valor fica escrito em cada barra
// (no papel não há passar o mouse) e o <title> de cada barra dá o detalhe na tela.
// Cor #b88a00: dourado da marca escurecido para passar contraste ≥ 3:1 no papel branco.
import { brl } from "../../../lib/pista";
import { fmtDay } from "../../../lib/sales";

const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");

// R$ 101,8 mi · R$ 500 mil (o valor exato fica no title e na tabela "Vendas por lote")
function brlShort(cents) {
  const v = (cents ?? 0) / 100;
  const n = (x, d) => x.toLocaleString("pt-BR", { maximumFractionDigits: d });
  // escolhe a unidade pelo valor já arredondado (R$ 999.800 vira "R$ 1 mi", não "R$ 1.000 mil")
  if (v >= 999.95e6) return `R$ ${n(v / 1e9, 1)} bi`;
  if (v >= 999.5e3) return `R$ ${n(v / 1e6, 1)} mi`;
  if (v >= 999.5) return `R$ ${n(v / 1e3, v < 9999.5 ? 1 : 0)} mil`; // R$ 1,5 mil · R$ 43 mil
  return brl(cents);
}

// teto "redondo" do eixo (1, 2, 2,5, 5 × 10^n)
function niceMax(max) {
  if (!max) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

export default function DayBars({ days }) {
  const W = 720, LEFT = 8, RIGHT = 8;
  const slot = (W - LEFT - RIGHT) / days.length;
  // rótulos conforme o espaço de cada barra (com muitos dias eles não podem se sobrepor no PDF):
  // largo: valor, data e "lotes · cab." · médio: valor e data · estreito: valor na vertical e data inclinada
  // (uma data a cada `step` barras quando nem inclinada cabe). O valor exato fica no title e na tabela.
  const full = slot >= 120, mid = slot >= 84;
  const showVal = mid || slot >= 16;
  const step = mid || slot >= 44 ? 1 : Math.ceil(20 / slot);
  const H = mid ? 250 : 300, TOP = mid ? 26 : 96, BOTTOM = mid ? 52 : 50;
  const plotH = H - TOP - BOTTOM;
  const max = niceMax(Math.max(...days.map((d) => d.total)));
  const barW = Math.min(64, slot * 0.56);
  const y = (v) => TOP + plotH - (v / max) * plotH;
  const grid = [0.25, 0.5, 0.75, 1].map((f) => f * max);

  return (
    <figure className="rp-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Total vendido por dia de leilão: ${days.map((d) => `${fmtDay(d.key)}, ${brl(d.total)}`).join("; ")}`}>
        {/* grade recessiva (sem rótulos: o valor está em cada barra) */}
        {grid.map((v) => <line key={v} x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} className="rp-chart-grid" />)}
        <line x1={LEFT} x2={W - RIGHT} y1={y(0)} y2={y(0)} className="rp-chart-base" />
        {days.map((d, i) => {
          const cx = LEFT + slot * i + slot / 2;
          const top = y(d.total);
          const h = Math.max(0, y(0) - top);
          const r = Math.min(4, h); // ponta arredondada de 4px, presa na linha de base
          const x = cx - barW / 2;
          return (
            <g key={d.key}>
              <title>{`${fmtDay(d.key)}: ${brl(d.total)} · ${d.lots.length} ${d.lots.length === 1 ? "lote vendido" : "lotes vendidos"} · ${fmt(d.heads)} cabeças${d.heads ? ` · média ${brl(Math.round(d.total / d.heads))} por cabeça` : ""}`}</title>
              {h > 0 && (
                <path className="rp-chart-bar"
                  d={`M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y(0)} Z`} />
              )}
              {showVal && (mid
                ? <text x={cx} y={top - 8} textAnchor="middle" className="rp-chart-val">{brlShort(d.total)}</text>
                : <text x={cx} y={top - 6} textAnchor="start" dominantBaseline="central" transform={`rotate(-90 ${cx} ${top - 6})`} className="rp-chart-val sm">{brlShort(d.total)}</text>)}
              {i % step === 0 && (slot >= 44
                ? <text x={cx} y={y(0) + 18} textAnchor="middle" className="rp-chart-day">{fmtDay(d.key).slice(0, full ? undefined : 5)}</text>
                : <text x={cx + 4} y={y(0) + 14} textAnchor="end" transform={`rotate(-45 ${cx + 4} ${y(0) + 14})`} className="rp-chart-day sm">{fmtDay(d.key).slice(0, 5)}</text>)}
              {full && (
                <text x={cx} y={y(0) + 34} textAnchor="middle" className="rp-chart-sub">
                  {d.lots.length} {d.lots.length === 1 ? "lote" : "lotes"} · {fmt(d.heads)} cab.
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {/* os mesmos números em tabela, para leitores de tela */}
      <table className="sr-only">
        <caption>Total vendido por dia de leilão</caption>
        <thead><tr><th>Data</th><th>Lotes vendidos</th><th>Cabeças</th><th>Total</th><th>Média por cabeça</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.key}><td>{fmtDay(d.key)}</td><td>{d.lots.length}</td><td>{fmt(d.heads)}</td><td>{brl(d.total)}</td><td>{d.heads ? brl(Math.round(d.total / d.heads)) : "—"}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
