// Validação dos dados de leilão
import { MAX_LOTS } from "../../../../lib/catalog";

// data que existe de verdade (Date.parse aceita 2026-02-31 e vira 3 de março)
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// Devolve { data } ou { error }. partial: só valida o que veio (edição)
export function auctionInput(b, partial = false) {
  const data = {};
  if (!partial || b?.name !== undefined) {
    const name = typeof b?.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
    if (name.length < 3 || name.length > 80) return { error: "Dê um nome ao leilão (3 a 80 caracteres)." };
    data.name = name;
  }
  if (!partial || b?.date !== undefined) {
    if (!isDay(b?.date)) return { error: "Informe a data do leilão." };
    data.date = b.date;
  }
  if (b?.place !== undefined) data.place = typeof b.place === "string" ? b.place.trim().slice(0, 120) : "";
  if (!partial) {
    const n = Number(b?.totalLots ?? 40);
    if (!Number.isInteger(n) || n < 1 || n > MAX_LOTS) return { error: `Quantidade de lotes entre 1 e ${MAX_LOTS}.` };
    data.totalLots = n;
  }
  // situação não se altera por aqui: o leilão é finalizado sozinho quando o próximo é criado (e não reabre)
  if (partial && b?.status !== undefined) {
    return { error: "A situação do leilão não muda por aqui: ele é finalizado sozinho quando o próximo é criado (aba Desembarque → Novo leilão) e não pode ser reaberto." };
  }
  return { data };
}
