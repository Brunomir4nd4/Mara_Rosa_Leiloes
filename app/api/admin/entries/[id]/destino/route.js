import { getEntry, setRefugoDestino } from "../../../../../../lib/db";
import { DESTINO_INFO, SALE_ROLES, entryForRole, normalizeDestino, validateDestino } from "../../../../../../lib/refugo-destino";
import { fail, json, readJson, requireTab, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEXT = ["at", "notes", "driver", "truckModel", "plate", "gta", "buyer"];

// Confere o refugo e se a pessoa pode mexer no destino atual (venda: só TI e Administrativo)
async function load(id, user) {
  const entry = await getEntry(id);
  if (!entry) return { error: fail("Refugo não encontrado.", 404) };
  if (entry.kind !== "REFUGO") return { error: fail("Só refugos têm destino.", 400) };
  if (entry.destino?.status === "VENDIDO" && !SALE_ROLES.includes(user.role)) {
    return { error: fail("Este refugo foi vendido à parte. Só TI e Administrativo alteram uma venda.", 403) };
  }
  return { entry };
}

// Registra (ou troca) o destino: { status, at, notes, driver, truckModel, plate, gta, value, buyer }
export async function PUT(request, { params }) {
  const { user, denied } = await requireTab(request, ["refugos"], STAFF);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (TEXT.some((k) => b[k] != null && typeof b[k] !== "string")) return fail("Dados inválidos: os campos devem ser texto.", 400);
  if (b.value != null && typeof b.value !== "number") return fail("Valor inválido.", 400);
  // venda tem valor e comprador: o Curral não vê valores
  if (b.status === "VENDIDO" && !SALE_ROLES.includes(user.role)) return fail("Só TI e Administrativo registram venda de refugo.", 403);
  try {
    const { entry, error } = await load(id, user);
    if (error) return error;
    const errors = validateDestino(b, new Date(), entry.arrivedAt ?? entry.createdAt);
    const first = Object.values(errors)[0];
    if (first) return json({ error: first, fields: errors }, 400);
    const destino = { ...normalizeDestino(b), byId: user.id ?? null, byName: user.name, updatedAt: new Date().toISOString() };
    const updated = await setRefugoDestino(id, destino, { keepSale: !SALE_ROLES.includes(user.role) });
    await logEvent({
      type: "refugo.destino", request, user,
      message: `${user.name} registrou o destino de ${entry.quantity} cabeça(s) de refugo da fazenda ${entry.farm}: ${DESTINO_INFO[destino.status].label}`,
      meta: { entryId: id, farm: entry.farm, quantity: entry.quantity, status: destino.status, previous: entry.destino?.status ?? "RECINTO" },
    });
    return json(entryForRole(updated, user.role));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

// Volta para "no recinto" (registro feito por engano)
export async function DELETE(request, { params }) {
  const { user, denied } = await requireTab(request, ["refugos"], STAFF);
  if (denied) return denied;
  const { id } = await params;
  try {
    const { entry, error } = await load(id, user);
    if (error) return error;
    const updated = await setRefugoDestino(id, null, { keepSale: !SALE_ROLES.includes(user.role) });
    if (entry.destino) {
      await logEvent({
        type: "refugo.destino", level: "warn", request, user,
        message: `${user.name} desfez o destino do refugo da fazenda ${entry.farm} (${DESTINO_INFO[entry.destino.status]?.label ?? entry.destino.status}): voltou para no recinto`,
        meta: { entryId: id, farm: entry.farm, status: "RECINTO", previous: entry.destino.status },
      });
    }
    return json(entryForRole(updated, user.role));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
