import { setLotPista } from "../../../../../../lib/db";
import { normalizePista, validatePista } from "../../../../../../lib/pista";
import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { OFFICE } from "../../../../../../lib/roles";

export const dynamic = "force-dynamic";

// Resultado do lote na pista: situação, valor, comprador, prazo, proposta e valor pretendido
export async function PUT(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (["buyer", "term", "status"].some((k) => b[k] != null && typeof b[k] !== "string")) return fail("Dados inválidos: comprador, prazo e situação devem ser texto.", 400);
  if (["value", "proposal", "ownerAsk"].some((k) => b[k] != null && b[k] !== "" && typeof b[k] !== "number" && !(typeof b[k] === "string" && /^\d+$/.test(b[k])))) {
    return fail("Dados inválidos: os valores devem ser números.", 400);
  }
  const toCents = (v) => (v == null || v === "" ? null : Number(v));
  const data = {
    status: b?.status,
    value: toCents(b?.value),
    buyer: String(b?.buyer ?? ""),
    term: String(b?.term ?? ""),
    proposal: toCents(b?.proposal),
    ownerAsk: toCents(b?.ownerAsk),
  };

  const errors = validatePista(data);
  const first = Object.values(errors)[0];
  if (first) return fail(first, 400);

  try {
    const lot = await setLotPista(id, normalizePista(data));
    // valores da pista são só do escritório, mas o log é visto só pelo TI
    const p = lot.pista ?? {};
    await logEvent({
      type: "pista.result", request, user,
      message: `${user.name} registrou o lote ${lot.lot} como ${p.status ?? "—"}`,
      meta: { lotId: id, lot: lot.lot, farm: lot.farm, status: p.status ?? null, valueCents: p.value ?? null, buyer: p.buyer || null },
    });
    return json(lot);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
