import { NextResponse } from "next/server";
import { isValidCpf } from "../../../../lib/cpf";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "../../../../lib/session";
import { fail, readJson, serverError } from "../../../../lib/api";
import { DUMMY_HASH, verifyPassword } from "../../../../lib/password";
import { findLoginUser, recordLogin } from "../../../../lib/users";
import { CLIENT_ROLE } from "../../../../lib/roles";
import { allowLoginAttempt, clearLoginAttempts, clientIp, createSession } from "../../../../lib/auth";
import { logEvent } from "../../../../lib/logs";

export const runtime = "nodejs";

// CPF mascarado para o log: só os 2 últimos dígitos
const maskCpf = (cpf) => `***.***.***-${cpf.slice(-2)}`;

export async function POST(request) {
  const body = await readJson(request);
  const cpf = typeof body?.cpf === "string" ? body.cpf.replace(/\D/g, "") : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!isValidCpf(cpf)) return fail("CPF inválido. Confira os 11 números e tente de novo.", 400);
  if (!password) return fail("Digite sua senha.", 400);

  try {
    // limite de tentativas guardado no banco (vale entre servidores e reinícios): bloqueia por CPF+IP, atrasa por CPF e por IP
    const ip = clientIp(request);
    const attempt = await allowLoginAttempt(ip, cpf);
    const failed = async (reason) => {
      await logEvent({ type: "auth.login_failed", level: "warn", request, message: `Login recusado para o CPF ${maskCpf(cpf)}`, meta: { cpf: maskCpf(cpf), reason } });
      return fail("CPF ou senha incorretos.", 401); // a reserva já conta como falha
    };
    if (!attempt.ok) {
      await logEvent({ type: "auth.login_blocked", level: "warn", request, message: `Login bloqueado por excesso de tentativas (CPF ${maskCpf(cpf)})`, meta: { cpf: maskCpf(cpf) } });
      return fail("Muitas tentativas. Aguarde 15 minutos e tente de novo.", 429);
    }
    if (password.length > 200) return failed("senha longa demais");

    // Mesma mensagem e mesmo tempo de resposta para CPF sem conta e senha errada:
    // assim não dá para descobrir quais CPFs têm acesso.
    // usuário desativado conta como "sem conta"
    const user = await findLoginUser(cpf);
    const stored = user?.passwordHash;
    const ok = await verifyPassword(password, stored ?? DUMMY_HASH);
    if (!stored || !ok) return failed(stored ? "senha incorreta" : "sem conta ativa");

    const client = user.role === CLIENT_ROLE;
    const token = await createSession(cpf, { ip, ua: request.headers.get("user-agent"), client });
    await clearLoginAttempts(cpf, ip, attempt.rid);
    // último acesso, IP e nº de acessos: uma única atualização atômica, sem segurar a resposta
    recordLogin(user, ip).catch((e) => console.error("Falha ao registrar o acesso:", e.message));
    await logEvent({ type: "auth.login", request, user, message: `${user.system ? "Conta do sistema" : user.name} entrou ${client ? "no site (cliente)" : "no painel"}` });
    // para onde ir depois do login: cliente vai ao catálogo; a equipe, ao painel
    const res = NextResponse.json({ ok: true, role: user.role, next: client ? "/catalogo" : "/painel" });
    res.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
    return res;
  } catch (e) {
    if (/AUTH_SECRET/.test(e.message)) {
      console.error(e);
      return fail("Login indisponível: servidor sem configuração de sessão.", 500);
    }
    return serverError(e);
  }
}
