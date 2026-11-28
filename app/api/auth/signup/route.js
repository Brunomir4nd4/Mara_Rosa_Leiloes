import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "../../../../lib/session";
import { fail, json, readJson, serverError } from "../../../../lib/api";
import { allowSignupAttempt, clientIp, createSession } from "../../../../lib/auth";
import { createClient, recordLogin } from "../../../../lib/users";
import { cleanEmail, cleanName, onlyDigits, signupErrors } from "../../../../lib/signup";
import { logEvent } from "../../../../lib/logs";

export const runtime = "nodejs";

const maskCpf = (cpf) => `***.***.***-${cpf.slice(-2)}`;

// Cadastro público de CLIENTE (comprador). Ninguém escolhe a função aqui: todo cadastro pelo site é Cliente.
// Depois de criar, já entra (cria a sessão como o login) e vai para o catálogo.
export async function POST(request) {
  const b = await readJson(request);
  if (!b || typeof b !== "object") return fail("Dados inválidos.", 400);
  const input = {
    name: b.name, cpf: b.cpf, phone: b.phone, email: b.email,
    password: typeof b.password === "string" ? b.password : "",
    confirm: typeof b.confirm === "string" ? b.confirm : undefined,
    consent: b.consent === true,
  };
  const fields = signupErrors(input);
  if (Object.keys(fields).length) return json({ error: Object.values(fields)[0], fields }, 400);

  const name = cleanName(input.name);
  const cpf = onlyDigits(input.cpf);
  const phone = onlyDigits(input.phone);
  const email = cleanEmail(input.email);

  try {
    const ip = clientIp(request);
    // limite por IP: evita robôs criando contas em massa (e testando CPFs)
    if (!(await allowSignupAttempt(ip))) {
      await logEvent({ type: "auth.signup_blocked", level: "warn", request, message: "Cadastro recusado: muitas tentativas do mesmo IP" });
      return fail("Muitos cadastros feitos a partir desta rede. Aguarde 1 hora e tente de novo.", 429);
    }

    let user;
    try {
      user = await createClient({ name, cpf, phone, email, password: input.password });
    } catch (e) {
      if (e.status === 409) {
        await logEvent({ type: "user.signup_duplicate", level: "warn", request, message: `Cadastro recusado: CPF ${maskCpf(cpf)} já tem conta`, meta: { cpf: maskCpf(cpf) } });
        // resposta neutra: não diz se o CPF é de cliente, da equipe ou do TI; espera um tempo parecido com o de um cadastro
        await new Promise((r) => setTimeout(r, 250 + Math.random() * 350));
        const msg = "Não foi possível concluir o cadastro com esses dados. Se você já tem conta, entre com sua senha. Se precisar de ajuda, fale com a equipe da Mara Rosa Leilões.";
        return json({ error: msg }, 409);
      }
      throw e;
    }

    // já entra: mesma sessão do login, marcada como de cliente
    const token = await createSession(cpf, { ip, ua: request.headers.get("user-agent"), client: true });
    recordLogin(user, ip).catch((e) => console.error("Falha ao registrar o acesso:", e.message));
    await logEvent({
      type: "user.signup", request, user: { id: user.id, name: user.name, role: user.role },
      message: `${user.name} se cadastrou como cliente`,
      meta: { targetId: user.id, cpf: maskCpf(cpf), email: Boolean(email) },
    });
    const res = NextResponse.json({ ok: true, name: user.name, next: "/catalogo" }, { status: 201 });
    res.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
    return res;
  } catch (e) {
    if (/AUTH_SECRET/.test(e.message)) {
      console.error(e);
      return fail("Cadastro indisponível no momento. Tente mais tarde.", 500);
    }
    return serverError(e);
  }
}
