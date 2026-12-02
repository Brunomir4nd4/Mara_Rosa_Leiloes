// O que cada usuário pode ver de um lote, de um registro do desembarque e de uma fazenda.
// Quem não é do escritório (TI e Administrativo) nem tem a aba Pista não vê valor, proposta nem o valor pedido pelo dono.
import { OFFICE, seesFullData } from "./roles";
import { entryForRole } from "./refugo-destino";

export function lotForUser(lot, user) {
  if (!lot || OFFICE.includes(user?.role) || !lot.pista) return lot;
  // vendedor (usuário Pista): valor, comprador, prazo, vendedor e canal; sem proposta nem o valor pedido pelo dono
  if (user?.role === "PISTA") { const { proposal, ownerAsk, ...pista } = lot.pista; return { ...lot, pista }; }
  if (user?.tabs?.includes("pista")) return lot;
  const { status, buyer, term } = lot.pista;
  return { ...lot, pista: { status, buyer, term } };
}

// Visão reduzida (só as abas Pista e/ou Admin): a composição do lote e o nome da fazenda.
// Sem titular, CPF, telefone, caminhão, GTA, anexos, Criador, motivo ou observação; refugos ficam de fora.
const ENTRY_FIELDS = ["id", "auctionId", "lotId", "farm", "kind", "quantity", "sexType", "ageMonths", "breed", "quality"];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

// Registros do desembarque que o usuário pode receber (lista já filtrada e reduzida quando for o caso)
export function entriesForUser(list, user) {
  if (seesFullData(user)) return list.map((e) => entryForRole(e, user.role));
  return list.filter((e) => e.kind !== "REFUGO").map((e) => pick(e, ENTRY_FIELDS));
}

// Fazendas: visão reduzida só com o nome
export const farmsForUser = (list, user) => (seesFullData(user) ? list : list.map((f) => ({ id: f.id, farmName: f.farmName })));

// Lotes: visão reduzida sem os lotes de refugo. Sem a aba Pista, a visão reduzida (ex.: Criador com a aba Admin)
// recebe só a situação do lote na pista: sem comprador e prazo (esses ficam para a Retirada).
export function lotViewForUser(lot, user) {
  if (!lot?.pista || seesFullData(user) || user?.tabs?.includes("pista")) return lotForUser(lot, user);
  return { ...lot, pista: { status: lot.pista.status } };
}
export const lotsForUser = (list, user) =>
  (seesFullData(user) ? list : list.filter((l) => l.kind !== "REFUGO")).map((l) => lotViewForUser(l, user));
