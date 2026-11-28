import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { setEntryOwner } from "../../../../../../lib/db";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";
import { getUser } from "../../../../../../lib/users";

export const runtime = "nodejs";

// Troca o Criador dono de um refugo ({ ownerId }) ou desvincula ({ ownerId: null }). Só a equipe.
// O dono padrão vem do cadastro da fazenda; aqui a equipe corrige um refugo específico.
// Só vale para registros do tipo REFUGO (os outros não têm dono).
export async function PUT(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b) || !("ownerId" in b)) return fail("Informe o criador.", 400);
  if (b.ownerId != null && typeof b.ownerId !== "string") return fail("Criador inválido.", 400);
  try {
    let owner = null;
    if (b.ownerId) {
      const u = await getUser(b.ownerId);
      if (!u || u.role !== "CRIADOR" || !u.active) return fail("Criador não encontrado ou inativo.", 400);
      owner = { id: u._id.toString(), name: u.name };
    }
    const entry = await setEntryOwner(id, owner);
    await logEvent({
      type: "refugo.owner", request, user,
      message: owner ? `${user.name} passou um refugo da fazenda ${entry.farm} para ${owner.name}` : `${user.name} desvinculou o Criador de um refugo da fazenda ${entry.farm}`,
      meta: { entryId: id, farm: entry.farm, quantity: entry.quantity, ownerId: owner?.id ?? null, owner: owner?.name ?? null },
    });
    return json(entry);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
