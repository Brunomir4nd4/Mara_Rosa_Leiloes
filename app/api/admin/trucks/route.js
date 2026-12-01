import { listTrucks } from "../../../../lib/db";
import { json, requireUser, serverError } from "../../../../lib/api";
import { OFFICE, STAFF } from "../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Caminhões já usados (placa + último motorista e modelo), para sugerir ao digitar.
// Curral: só os do Desembarque; TI e Administrativo: também os dos compradores (Retirada).
export async function GET(request) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  try {
    return json(await listTrucks({ withPickups: OFFICE.includes(user.role) }));
  } catch (e) {
    return serverError(e);
  }
}
