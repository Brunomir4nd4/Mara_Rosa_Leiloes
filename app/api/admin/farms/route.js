import { addFarm, listFarms } from "../../../../lib/db";
import { farmInput } from "./shared";
import { fail, json, readJson, requireAdmin, requireUser, serverError } from "../../../../lib/api";
import { logEvent } from "../../../../lib/logs";
import { STAFF } from "../../../../lib/roles";
import { getUser } from "../../../../lib/users";

export const dynamic = "force-dynamic";


export async function GET(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    return json(await listFarms());
  } catch (e) {
    return serverError(e);
  }
}

export async function POST(request) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const b = await readJson(request);
  const { data: input, error } = farmInput(b);
  if (error) return fail(error, 400);
  const data = { ...input, criadorId: null, criadorName: null };
  // Criador (usuário do vendedor) dono desta fazenda — os refugos dela já saem vinculados a ele
  if (b.criadorId) {
    const u = typeof b.criadorId === "string" ? await getUser(b.criadorId).catch(() => null) : null;
    if (!u || u.role !== "CRIADOR" || !u.active) return fail("Criador não encontrado ou inativo.", 400);
    data.criadorId = u._id.toString();
    data.criadorName = u.name;
  }

  try {
    const farm = await addFarm(data);
    await logEvent({ type: "farm.create", request, user, message: `${user.name} cadastrou a fazenda ${data.farmName}`, meta: { farmId: farm.id, farm: data.farmName, criador: data.criadorName } });
    return json(farm, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
