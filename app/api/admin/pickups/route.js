import { addPickup, listPickups, resolveAuction } from "../../../../lib/db";

import { arrivalError } from "../../../../lib/datetime";
import { gtaError, normalizeGta, normalizeTransport, transportErrors } from "../../../../lib/transport";
import { fail, json, readJson, requireUser, serverError } from "../../../../lib/api";
import { logEvent } from "../../../../lib/logs";
import { lotForRole } from "../../../../lib/visibility";
import { OFFICE } from "../../../../lib/roles";

export const dynamic = "force-dynamic";

const auctionParam = (request) => new URL(request.url).searchParams.get("auction") || null;

// Retiradas do gado arrematado (comprador busca no recinto). Só o escritório (TI e Administrativo):
// o Curral não tem mais a aba Retirada.
export async function GET(request) {
  const { denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  try {
    const auction = await resolveAuction(auctionParam(request));
    return json(await listPickups(auction._id.toString()));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

export async function POST(request) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (["lotId", "pickedAt", "driver", "truckModel", "plate", "gta", "notes"].some((k) => b[k] != null && typeof b[k] !== "string")) {
    return fail("Dados inválidos: os campos devem ser texto.", 400);
  }
  const quantity = Number(b.quantity);
  if (!b.lotId) return fail("Escolha o lote.", 400);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return fail("Quantidade deve ser um número inteiro maior que zero.", 400);

  const picked = b.pickedAt ? new Date(b.pickedAt) : new Date();
  const dateError = arrivalError(picked, new Date(), "da retirada");
  if (dateError) return fail(dateError, 400);

  const tErr = Object.values(transportErrors(b))[0];
  if (tErr) return fail(tErr, 400);
  // GTA da viagem: número obrigatório (o anexo, opcional, vai depois por /api/admin/pickups/[id]/gta)
  const gErr = gtaError(b.gta);
  if (gErr) return fail(gErr, 400);
  const notes = (b.notes ?? "").trim();
  if (notes.length > 300) return fail("Observações com no máximo 300 caracteres.", 400);

  try {
    const r = await addPickup({ lotId: b.lotId, quantity, pickedAt: picked.toISOString(), ...normalizeTransport(b), gta: normalizeGta(b.gta), notes });
    await logEvent({
      type: "pickup.create", request, user,
      message: `${user.name} registrou a retirada de ${quantity} cabeça(s) do lote ${r.pickup.lot}`,
      meta: { pickupId: r.pickup.id, lotId: r.pickup.lotId, lot: r.pickup.lot, quantity, buyer: r.pickup.buyer || null, gta: r.pickup.gta.number },
    });
    return json({ ...r, lot: lotForRole(r.lot, user.role) }, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}