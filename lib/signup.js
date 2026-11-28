// Validação do cadastro de cliente (/cadastro). Usada no navegador e no servidor (mesmas regras e mensagens).
import { isValidCpf } from "./cpf";
import { isValidPhone } from "./phone";

export const PASSWORD_MIN = 8;
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const cleanName = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
export const onlyDigits = (v) => String(v ?? "").replace(/\D/g, "");
export const cleanEmail = (v) => String(v ?? "").trim().toLowerCase();

// Devolve { campo: mensagem } só com os campos com problema (objeto vazio = tudo certo)
export function signupErrors({ name, cpf, phone, email, password, confirm, consent }) {
  const e = {};
  const n = cleanName(name);
  if (!n) e.name = "Digite seu nome completo.";
  else if (n.length < 5 || !/\S+\s+\S+/.test(n)) e.name = "Digite nome e sobrenome, como no documento.";
  else if (n.length > 80) e.name = "Nome muito longo (máximo de 80 caracteres).";

  const c = onlyDigits(cpf);
  if (!c) e.cpf = "Informe seu CPF.";
  else if (!isValidCpf(c)) e.cpf = "CPF inválido. Confira os 11 números.";

  const p = onlyDigits(phone);
  if (!p) e.phone = "Informe um telefone para contato.";
  else if (!isValidPhone(p)) e.phone = "Telefone inválido. Use DDD + número, ex.: (62) 99999-9999.";

  const m = cleanEmail(email);
  if (m && (m.length > 120 || !EMAIL_RX.test(m))) e.email = "E-mail inválido. Confira ou deixe em branco.";

  const pw = typeof password === "string" ? password : "";
  if (!pw) e.password = "Crie uma senha.";
  else if (pw.length < PASSWORD_MIN) e.password = `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
  else if (pw.length > 200) e.password = "Senha muito longa (máximo de 200 caracteres).";
  else if (c && pw.replace(/\D/g, "") === c && /^\d+$/.test(pw)) e.password = "Não use o próprio CPF como senha.";

  if (confirm !== undefined && !e.password && confirm !== pw) e.confirm = "As senhas não são iguais. Digite de novo.";

  if (consent !== true) e.consent = "Para criar a conta, marque que concorda com o uso dos seus dados.";
  return e;
}
