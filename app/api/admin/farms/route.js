import { addFarm, listFarms } from "../../../../lib/db";
import { farmInput } from "./shared";
import { fail, json, readJson, requireTab, serverError } from "../../../../lib/api";
import { logEvent } from "../../../../lib/logs";
import { DATA_TABS } from "../../../../lib/roles";
import { farmsForUser } from "../../../../lib/visibility";

export const dynamic = "force-dynamic";


export async function GET(request) {
  const { user, denied } = await requireTab(request, DATA_TABS);
  if (denied) return denied;
  try {
    // só Pista e/ou Admin (vídeos): só o nome da fazenda (sem titular, CPF, telefone e CNPJ)
    return json(farmsForUser(await listFarms(), user));
  } catch (e) {
    return serverError(e);
  }
}

export async function POST(request) {
  const { user, denied } = await requireTab(request, ["farm"]);
  if (denied) return denied;

  const b = await readJson(request);
  const { data: input, error } = farmInput(b);
  if (error) return fail(error, 400);
  // Criador (usuário do vendedor) dono desta fazenda — obrigatório; os refugos dela já saem vinculados a ele.
  // addFarm confere na transação se ele ainda é Criador ativo.
  if (typeof b.criadorId !== "string" || !b.criadorId) return fail("Selecione o criador da fazenda.", 400);

  try {
    const farm = await addFarm(input, b.criadorId);
    await logEvent({ type: "farm.create", request, user, message: `${user.name} cadastrou a fazenda ${farm.farmName}`, meta: { farmId: farm.id, farm: farm.farmName, criador: farm.criadorName } });
    return json(farm, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
