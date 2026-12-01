import { json, requireTab, serverError } from "../../../../lib/api";
import { DATA_TABS } from "../../../../lib/roles";
import { listCriadores } from "../../../../lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Criadores ativos (para o select que vincula um refugo ao dono). Só a equipe.
export async function GET(request) {
  const { denied } = await requireTab(request, DATA_TABS);
  if (denied) return denied;
  try {
    return json(await listCriadores());
  } catch (e) {
    return serverError(e);
  }
}
