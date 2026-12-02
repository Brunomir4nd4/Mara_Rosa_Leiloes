import { json, requireTab, serverError } from "../../../lib/api";
import { listRefugos } from "../../../lib/db";
import { SALE_ROLES } from "../../../lib/refugo-destino";
import { STAFF } from "../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Refugos: a equipe (TI, Administrativo e Curral) vê todos; os demais (Criador ou Pista com a aba Refugos)
// veem só os vinculados a eles (informação sigilosa), sem os dados internos da equipe.
export async function GET(request) {
  const { user, denied } = await requireTab(request, ["refugos"]);
  if (denied) return denied;
  try {
    const staff = STAFF.includes(user.role);
    const list = await listRefugos(staff ? null : user.id);
    // destino: o Criador vê a situação, a data e (na venda) o valor; o Curral não vê valor nem comprador
    const destinoFor = (d) => {
      if (!d) return undefined;
      if (!staff) return { status: d.status, at: d.at, ...(d.status === "VENDIDO" ? { value: d.value } : {}) };
      if (!SALE_ROLES.includes(user.role)) { const { value, buyer, ...rest } = d; return rest; }
      return d;
    };
    const withDestino = (e) => (e.destino ? { ...e, destino: destinoFor(e.destino) } : e);
    // para o Criador, nada de dados internos da equipe (caminhão, GTA e quem da equipe separou o refugo)
    const forCriador = ({ driver, truckModel, plate, gta, separatedFrom, ...e }) =>
      withDestino({ ...e, ...(separatedFrom ? { separatedFrom: { lot: separatedFrom.lot, at: separatedFrom.at } } : {}) });
    return json(staff ? list.map(withDestino) : list.map(forCriador));
  } catch (e) {
    return serverError(e);
  }
}
