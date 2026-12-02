import { json, requireTab, serverError } from "../../../../lib/api";
import { listSellers } from "../../../../lib/users";
import { OFFICE } from "../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vendedores (usuários Pista ativos): o escritório (TI e Administrativo) escolhe ou corrige o vendedor do lote
export async function GET(request) {
  const { denied } = await requireTab(request, ["pista"], OFFICE);
  if (denied) return denied;
  try {
    return json(await listSellers());
  } catch (e) {
    return serverError(e);
  }
}
