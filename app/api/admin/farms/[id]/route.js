import { fail, json, readJson, requireUser, serverError } from "../../../../../lib/api";
import { updateFarm } from "../../../../../lib/db";
import { logEvent } from "../../../../../lib/logs";
import { STAFF } from "../../../../../lib/roles";
import { farmInput } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Edita o cadastro da fazenda (titular, telefone, nome, nome fantasia, CNPJ). O Criador tem rota própria.
// Leilões finalizados não mudam: continuam com o cadastro de quando foram finalizados.
export async function PUT(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  const { data, error } = farmInput(await readJson(request));
  if (error) return fail(error, 400);
  try {
    const r = await updateFarm((await params).id, data);
    const changed = Object.keys(data).filter((k) => (r.previous[k] ?? "") !== (data[k] ?? ""));
    await logEvent({
      type: "farm.update", request, user,
      message: `${user.name} editou a fazenda ${r.renamed ? `${r.previous.farmName} → ${data.farmName}` : data.farmName}`,
      meta: { farmId: r.farm.id, fields: changed, renamed: r.renamed, moved: r.moved, keptFinished: r.keptFinished },
    });
    return json({ farm: r.farm, renamed: r.renamed, moved: r.moved, keptFinished: r.keptFinished });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
