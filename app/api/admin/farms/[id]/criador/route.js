import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { setFarmCriador } from "../../../../../../lib/db";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";
import { getUser } from "../../../../../../lib/users";

export const runtime = "nodejs";

// Define o Criador dono da fazenda ({ criadorId }) ou remove ({ criadorId: null }). Só a equipe.
// Os refugos da fazenda nos leilões em andamento passam para ele (ou ficam sem dono); finalizados não mudam.
export async function PUT(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b) || !("criadorId" in b)) return fail("Informe o criador.", 400);
  if (b.criadorId != null && typeof b.criadorId !== "string") return fail("Criador inválido.", 400);
  try {
    let criador = null;
    if (b.criadorId) {
      const u = await getUser(b.criadorId);
      if (!u || u.role !== "CRIADOR" || !u.active) return fail("Criador não encontrado ou inativo.", 400);
      criador = { id: u._id.toString(), name: u.name };
    }
    const result = await setFarmCriador(id, criador);
    const farmName = result.farm.farmName;
    await logEvent({
      type: "farm.criador", request, user,
      message: criador ? `${user.name} vinculou o Criador ${criador.name} à fazenda ${farmName}` : `${user.name} desvinculou o Criador da fazenda ${farmName}`,
      meta: { farmId: id, farm: farmName, criadorId: criador?.id ?? null, criador: criador?.name ?? null, refugosMoved: result.changed },
    });
    return json(result);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
