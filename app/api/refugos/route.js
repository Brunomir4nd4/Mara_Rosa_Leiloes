import { json, requireUser, serverError } from "../../../lib/api";
import { listRefugos } from "../../../lib/db";
import { EVERYONE } from "../../../lib/roles";
import { SALE_ROLES } from "../../../lib/refugo-destino";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Refugos: a equipe vê todos; o Criador vê só os vinculados a ele (informação sigilosa).
export async function GET(request) {
  const { user, denied } = await requireUser(request, EVERYONE);
  if (denied) return denied;
  try {
    const list = await listRefugos(user.role === "CRIADOR" ? user.id : null);
    // destino: o Criador vê a situação, a data e (na venda) o valor; o Curral não vê valor nem comprador
    const destinoFor = (d) => {
      if (!d) return undefined;
      if (user.role === "CRIADOR") return { status: d.status, at: d.at, ...(d.status === "VENDIDO" ? { value: d.value } : {}) };
      if (!SALE_ROLES.includes(user.role)) { const { value, buyer, ...rest } = d; return rest; }
      return d;
    };
    const withDestino = (e) => (e.destino ? { ...e, destino: destinoFor(e.destino) } : e);
    // para o Criador, nada de dados internos da equipe (caminhão, GTA e quem da equipe separou o refugo)
    const forCriador = ({ driver, truckModel, plate, gta, separatedFrom, ...e }) =>
      withDestino({ ...e, ...(separatedFrom ? { separatedFrom: { lot: separatedFrom.lot, at: separatedFrom.at } } : {}) });
    return json(user.role === "CRIADOR" ? list.map(forCriador) : list.map(withDestino));
  } catch (e) {
    return serverError(e);
  }
}
