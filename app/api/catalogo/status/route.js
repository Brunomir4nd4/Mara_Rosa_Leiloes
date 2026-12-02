import { NextResponse } from "next/server";
import { listPublicLotStatus, resolveAuction } from "../../../../lib/db";
import { fail, serverError } from "../../../../lib/api";

export const dynamic = "force-dynamic";

// Em dia de leilão, cada visitante do catálogo pergunta a cada 5 s. Para não chegar tudo no banco:
// - a CDN da Vercel guarda a resposta por 3 s (e serve a anterior por mais 5 s enquanto busca a nova);
// - cada instância do servidor guarda o último resultado de cada leilão por 3 s.
const TTL_MS = 3000;
const MAX_KEYS = 50; // ?leilao= vem do visitante: limita o que fica guardado na memória
const memo = new Map(); // leilão pedido → { at, body }

async function load(id) {
  const key = id ?? "";
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.body;
  const auction = await resolveAuction(id);
  const lots = await listPublicLotStatus(auction._id);
  const body = { auction: { id: auction._id.toString(), status: auction.status }, lots };
  if (!memo.has(key) && memo.size >= MAX_KEYS) memo.clear();
  memo.set(key, { at: Date.now(), body });
  return body;
}

// Catálogo ao vivo (público, sem login): status de cada lote do leilão na pista.
// ?leilao=<id> (sem: o leilão padrão). Só número e status — nada de valores, comprador ou canal.
export async function GET(request) {
  try {
    const id = new URL(request.url).searchParams.get("leilao") || null;
    return NextResponse.json(await load(id), {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=3, stale-while-revalidate=5" },
    });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
