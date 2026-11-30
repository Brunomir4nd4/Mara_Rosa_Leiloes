import { splitRefugo } from "../../../../../../lib/db";
import { removeLotVideo } from "../../../../../../lib/blob";
import { REFUGO_REASONS, label } from "../../../../../../lib/catalog";
import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";
import { entryForRole } from "../../../../../../lib/refugo-destino";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Separa refugo de um registro de gado normal: { quantity, reason, notes }.
// A equipe do recinto (TI, Administrativo e Curral), com o leilão em andamento e antes da pista do lote.
export async function POST(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (b.notes != null && typeof b.notes !== "string") return fail("Dados inválidos: as observações devem ser texto.", 400);
  const quantity = Number(b.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) return fail("Informe quantas cabeças vão para o refugo.", 400);
  if (!REFUGO_REASONS.includes(b.reason)) return fail("Informe o motivo do refugo.", 400);
  const notes = (b.notes ?? "").trim();
  if (b.reason === "OUTRO" && notes.length < 3) return fail("Descreva o problema em Observações.", 400);
  if (notes.length > 500) return fail("Observações com no máximo 500 caracteres.", 400);

  try {
    const r = await splitRefugo(id, { quantity, reason: b.reason, notes }, { id: user.id, name: user.name });
    // lote que ficou vazio foi desvinculado: o vídeo dele não tem mais dono
    if (r.removedLot?.video) {
      try { await removeLotVideo(r.removedLot.video); } catch (err) { console.error("Separar refugo: não foi possível apagar o vídeo do lote", r.removedLot.lot, "-", err?.message); }
    }
    const from = r.refugo.separatedFrom?.lot ? ` do lote ${r.refugo.separatedFrom.lot}` : "";
    await logEvent({
      type: "entry.refugo_split", request, user,
      message: `${user.name} separou ${quantity} cabeça(s) como refugo${from} (fazenda ${r.refugo.farm}, ${label(b.reason)})`,
      meta: {
        entryId: id, refugoId: r.refugo.id, quantity, reason: b.reason, farm: r.refugo.farm,
        lot: r.refugo.separatedFrom?.lot ?? null, lotRemoved: Boolean(r.removedLot), whole: r.all,
      },
    });
    return json({ ...r, refugo: entryForRole(r.refugo, user.role), entry: entryForRole(r.entry, user.role) });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
