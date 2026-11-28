import { fail, json, requireUser } from "../../../../lib/api";
import { infraMetrics } from "../../../../lib/infra";
import { TI_ONLY } from "../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Métricas, saúde do banco e configuração (só TI). Se o banco cair, responde 503 com o motivo.
export async function GET(request) {
  const { denied } = await requireUser(request, TI_ONLY);
  if (denied) return denied;
  try {
    return json(await infraMetrics());
  } catch (e) {
    return fail(`Banco de dados indisponível: ${e.message}`, 503);
  }
}
