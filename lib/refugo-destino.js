// Destino do refugo: o que aconteceu com o animal depois que ficou no recinto.
// Sem dependências de Node: usado na API, no painel e no relatório.
import { arrivalError } from "./datetime";
import { gtaError, maskPlate, normalizeGta, transportErrors } from "./transport";
import { MAX_CENTS } from "./pista";

export const DESTINOS = ["DEVOLVIDO", "VENDIDO", "ABATE"];

export const DESTINO_INFO = {
  RECINTO: { label: "No recinto", hint: "Ainda sem destino registrado." },
  DEVOLVIDO: { label: "Devolvido ao vendedor", short: "Devolvido", hint: "Voltou para a fazenda: caminhão e GTA da viagem." },
  VENDIDO: { label: "Vendido à parte", short: "Vendido à parte", hint: "Vendido fora da pista: valor e comprador." },
  ABATE: { label: "Abatido ou morte", short: "Abate / morte", hint: "Abatido, sacrificado ou morreu no recinto." },
};

// Situação atual do refugo (sem destino = no recinto)
export const destinoOf = (entry) => (DESTINOS.includes(entry?.destino?.status) ? entry.destino.status : "RECINTO");

// Só TI e Administrativo registram (ou mexem em) uma venda: tem valor e comprador
export const SALE_ROLES = ["TI", "ADMINISTRATIVO"];

// Registro do desembarque como cada função pode ver: venda de refugo (valor e comprador) só para TI e Administrativo.
// Use em TODA rota da equipe que devolve um registro (lista, anexos, GTA, destino, separar refugo).
export function entryForRole(entry, role) {
  if (!entry?.destino || SALE_ROLES.includes(role)) return entry;
  const { value, buyer, ...destino } = entry.destino;
  return { ...entry, destino };
}

const isMoney = (v) => Number.isInteger(v) && v > 0 && v <= MAX_CENTS;

// Devolve { campo: mensagem } (vazio quando está tudo certo)
// arrivedAt (opcional): data do desembarque; o destino não pode ser antes de o animal chegar
export function validateDestino(d, now = new Date(), arrivedAt = null) {
  const e = {};
  if (!DESTINOS.includes(d?.status)) return { status: "Escolha o destino do refugo." };
  const at = arrivalError(d.at, now, "do destino");
  if (at) e.at = at;
  else if (arrivedAt && new Date(d.at).getTime() < new Date(arrivedAt).getTime()) e.at = "A data do destino não pode ser antes da chegada do animal ao recinto.";
  if (d.status === "DEVOLVIDO") {
    Object.assign(e, transportErrors(d));
    const g = gtaError(d.gta);
    if (g) e.gta = g;
  }
  if (d.status === "VENDIDO") {
    if (!isMoney(d.value)) e.value = d.value ? "Valor inválido." : "Informe o valor da venda.";
    const buyer = String(d.buyer ?? "").trim();
    if (buyer.length < 3) e.buyer = "Informe o nome do comprador.";
    else if (buyer.length > 120) e.buyer = "Nome muito longo (máx. 120 caracteres).";
  }
  const notes = String(d.notes ?? "").trim();
  if (d.status === "ABATE" && notes.length < 3) e.notes = "Conte o que aconteceu (abate, sacrifício ou morte).";
  if (notes.length > 300) e.notes = "No máximo 300 caracteres.";
  return e;
}

// Guarda só os campos do destino escolhido
export function normalizeDestino(d) {
  const base = { status: d.status, at: new Date(d.at).toISOString(), notes: String(d.notes ?? "").trim() };
  if (d.status === "DEVOLVIDO") {
    return { ...base, driver: String(d.driver).trim(), truckModel: String(d.truckModel).trim(), plate: maskPlate(d.plate), gta: { number: normalizeGta(d.gta) } };
  }
  if (d.status === "VENDIDO") return { ...base, value: d.value, buyer: String(d.buyer).trim() };
  return base;
}
