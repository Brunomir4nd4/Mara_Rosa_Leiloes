// O que cada usuário pode ver de um lote.
// Quem não é do escritório (TI e Administrativo) nem tem a aba Pista não vê valor, proposta nem o valor pedido pelo dono.
import { OFFICE } from "./roles";

export function lotForUser(lot, user) {
  if (!lot || OFFICE.includes(user?.role) || user?.tabs?.includes("pista") || !lot.pista) return lot;
  const { status, buyer, term } = lot.pista;
  return { ...lot, pista: { status, buyer, term } };
}
