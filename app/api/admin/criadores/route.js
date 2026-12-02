import { json, requireAccess, serverError } from "../../../../lib/api";
import { canListCriadores } from "../../../../lib/roles";
import { listCriadores } from "../../../../lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Criadores ativos (para o select que vincula a fazenda e o refugo ao dono).
// Quem tem Fazenda, Desembarque, Lotes ou Retirada, ou a equipe na aba Refugos.
export async function GET(request) {
  const { denied } = await requireAccess(request, canListCriadores, "lista de Criadores");
  if (denied) return denied;
  try {
    return json(await listCriadores());
  } catch (e) {
    return serverError(e);
  }
}
