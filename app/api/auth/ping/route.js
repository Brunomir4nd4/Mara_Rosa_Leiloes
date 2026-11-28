import { NextResponse } from "next/server";
import { getRequestUser } from "../../../../lib/auth";
import { SESSION_COOKIE } from "../../../../lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Ainda estou aqui": o catálogo chama a cada 2 min enquanto está aberto e visível.
// Marca a sessão como em uso (lastSeenAt, para o TI ver quem está acessando agora) e renova o cookie.
// Sem cookie não toca no banco. Nunca devolve dados.
export async function POST(request) {
  if (request.cookies.get(SESSION_COOKIE)?.value) {
    try { await getRequestUser(request); } catch {}
  }
  return new NextResponse(null, { status: 204 });
}
