import { claimLotSale, setLotPista, setLotSale } from "../../../../../../lib/db";
import { CHANNELS, channelLabel, normalizePista, validatePista } from "../../../../../../lib/pista";
import { fail, json, readJson, requireTab, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { listSellers } from "../../../../../../lib/users";
import { OFFICE } from "../../../../../../lib/roles";
import { lotForUser } from "../../../../../../lib/visibility";

export const dynamic = "force-dynamic";

const failOrError = (e) => (e.status ? fail(e.message, e.status) : serverError(e));

// Resultado do lote na pista: situação, valor, comprador, prazo, proposta, valor pretendido, vendedor e canal
export async function PUT(request, { params }) {
  const { user, denied } = await requireTab(request, ["pista"]);
  if (denied) return denied;

  const { id } = await params;
  const b = await readJson(request);
  if (!b || typeof b !== "object" || Array.isArray(b)) return fail("Dados inválidos.", 400);
  if (b.channel != null && !CHANNELS.includes(b.channel)) return fail("Canal inválido: escolha WhatsApp, YouTube ou Pessoal.", 400);

  // Usuário Pista (vendedor): registra o lote arrematado no próprio nome, com o canal da venda
  if (user.role === "PISTA") {
    if (!b.channel) return fail("Escolha o canal da venda: WhatsApp, YouTube ou Pessoal.", 400);
    try {
      const lot = await claimLotSale(id, { id: user.id, name: user.name }, b.channel);
      await logEvent({
        type: "pista.seller", request, user,
        message: `${user.name} registrou a venda do lote ${lot.lot} (${channelLabel(lot.pista.channel)})`,
        meta: { lotId: id, lot: lot.lot, farm: lot.farm, channel: lot.pista.channel },
      });
      return json(lotForUser(lot, user)); // sem proposta nem o valor pedido pelo dono
    } catch (e) {
      return failOrError(e);
    }
  }

  // vendedor e canal: só TI e Administrativo definem ou corrigem (Curral ou Criador com a aba Pista registram só o resultado)
  const office = OFFICE.includes(user.role);
  if (!office && (b.saleOnly === true || "sellerId" in b || "channel" in b)) return fail("Só TI e Administrativo definem o vendedor e o canal do lote.", 403);

  // Escritório na "Fila dos vendedores": só vendedor e canal (sellerId null = sem vendedor).
  // expectedSellerId: o vendedor que a tela mostrava; se mudou nesse meio-tempo (ex.: o vendedor acabou de registrar), 409.
  if (b.saleOnly === true) {
    try {
      let seller = null;
      if (b.sellerId) {
        seller = (await listSellers()).find((s) => s.id === String(b.sellerId));
        if (!seller) return fail("Vendedor não encontrado ou desativado.", 400);
      }
      const expected = "expectedSellerId" in b ? (b.expectedSellerId ? String(b.expectedSellerId) : null) : undefined;
      const lot = await setLotSale(id, seller, b.channel ?? null, expected);
      await logEvent({
        type: "pista.seller", request, user,
        message: `${user.name} definiu o vendedor do lote ${lot.lot}: ${seller?.name ?? "sem vendedor"}${lot.pista.channel ? ` (${channelLabel(lot.pista.channel)})` : ""}`,
        meta: { lotId: id, lot: lot.lot, farm: lot.farm, seller: seller?.name ?? null, channel: lot.pista.channel ?? null },
      });
      return json(lot);
    } catch (e) {
      return failOrError(e);
    }
  }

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
    channel: b?.channel ?? null,
    seller: null,
  };

  // Vendedor e canal só mudam se vierem no pedido; sem eles, ficam os que estão no banco
  const keep = { seller: !("sellerId" in b), channel: !("channel" in b) };
  if (!keep.seller && b.sellerId) {
    try {
      const seller = (await listSellers()).find((s) => s.id === String(b.sellerId));
      if (!seller) return fail("Vendedor não encontrado ou desativado.", 400);
      data.seller = seller;
      data.sellerAt = new Date().toISOString();
    } catch (e) {
      return serverError(e);
    }
  }

  const errors = validatePista(data);
  const first = Object.values(errors)[0];
  if (first) return fail(first, 400);

  try {
    const lot = await setLotPista(id, normalizePista(data), keep);
    // valores da pista são só do escritório, mas o log é visto só pelo TI
    const p = lot.pista ?? {};
    await logEvent({
      type: "pista.result", request, user,
      message: `${user.name} registrou o lote ${lot.lot} como ${p.status ?? "—"}`,
      meta: {
        lotId: id, lot: lot.lot, farm: lot.farm, status: p.status ?? null, valueCents: p.value ?? null, buyer: p.buyer || null,
        channel: p.channel ?? null, seller: p.seller?.name ?? null,
      },
    });
    return json(lotForUser(lot, user));
  } catch (e) {
    return failOrError(e);
  }
}
