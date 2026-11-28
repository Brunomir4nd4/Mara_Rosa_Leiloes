import { NextResponse } from "next/server";
import { SESSION_COOKIE, isClientSid, verifySessionToken } from "./lib/session";

// Protege as páginas do painel. As rotas /api/admin checam a sessão por conta própria
// (o middleware não roda nelas para não limitar o tamanho do upload de vídeo).
export async function middleware(request) {
  const { pathname, search } = request.nextUrl;
  // aqui só a assinatura (rápido, roda no edge); a sessão no banco é conferida pelas rotas e páginas com dados
  const token = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const session = Boolean(token?.sid);
  // Cliente (cadastro pelo site): a sessão dele é marcada no id. Não entra no painel; o lugar dele é o catálogo.
  const client = session && isClientSid(token.sid);

  if (pathname.startsWith("/painel") && !session) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (pathname.startsWith("/painel") && client) {
    return NextResponse.redirect(new URL("/catalogo", request.url));
  }
  // equipe já logada vai direto ao painel. O cliente logado pode abrir /login (a tela mostra "Você já entrou" e o botão Sair).
  if ((pathname === "/login" || pathname === "/cadastro") && session && !client) {
    return NextResponse.redirect(new URL("/painel", request.url));
  }
  if (pathname === "/cadastro" && client) {
    return NextResponse.redirect(new URL("/catalogo", request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/painel/:path*", "/login", "/cadastro"] };
