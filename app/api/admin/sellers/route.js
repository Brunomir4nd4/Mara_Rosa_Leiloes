import { json, requireTab, serverError } from "../../../../lib/api";
import { listSellers } from "../../../../lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vendedores (usuários Pista ativos): quem registra o resultado na Pista escolhe ou corrige o vendedor do lote
export async function GET(request) {
  const { denied } = await requireTab(request, ["pista"]);
  if (denied) return denied;
  try {
    return json(await listSellers());
  } catch (e) {
    return serverError(e);
  }
}
