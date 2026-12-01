import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { setFarmCriador } from "../../../../../../lib/db";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";

export const runtime = "nodejs";

// Troca o Criador dono da fazenda ({ criadorId }). Toda fazenda tem um Criador: não dá para remover. Só a equipe.
// Os refugos da fazenda nos leilões em andamento passam para ele; finalizados não mudam.
export async function PUT(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (typeof b.criadorId !== "string" || !b.criadorId) return fail("A fazenda precisa ter um criador. Escolha outro para trocar.", 400);
  try {
    const result = await setFarmCriador(id, b.criadorId);
    const { farmName, criadorId, criadorName } = result.farm;
    await logEvent({
      type: "farm.criador", request, user,
      message: `${user.name} vinculou o Criador ${criadorName} à fazenda ${farmName}`,
      meta: { farmId: id, farm: farmName, criadorId, criador: criadorName, refugosMoved: result.changed },
    });
    return json(result);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
