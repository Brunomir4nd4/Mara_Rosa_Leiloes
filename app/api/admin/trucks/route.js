import { listTrucks } from "../../../../lib/db";
import { json, requireAccess, serverError } from "../../../../lib/api";
import { STAFF } from "../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Quem digita um caminhão: Desembarque, Retirada ou a equipe na aba Refugos (devolução do refugo)
const usesTrucks = (u) => u.tabs.includes("cattle") || u.tabs.includes("pickup") || (STAFF.includes(u.role) && u.tabs.includes("refugos"));

// Caminhões já usados (placa + último motorista e modelo), para sugerir ao digitar.
// Os do Desembarque; quem tem a aba Retirada também recebe os dos compradores.
export async function GET(request) {
  const { user, denied } = await requireAccess(request, usesTrucks, "caminhões");
  if (denied) return denied;
  try {
    return json(await listTrucks({ withPickups: user.tabs.includes("pickup") }));
  } catch (e) {
    return serverError(e);
  }
}
