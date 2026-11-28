// Validação dos dados da fazenda (cadastro e edição)
import { isValidCpf, formatCpf } from "../../../../lib/cpf";
import { isValidCnpj, maskCnpj } from "../../../../lib/cnpj";
import { isValidPhone, maskPhone } from "../../../../lib/phone";

const MAX_NAME = 120;
const FIELDS = ["cpf", "ownerName", "phone", "farmName", "tradeName", "cnpj"];

// Devolve { data } (campos formatados) ou { error }
export function farmInput(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "Dados inválidos." };
  // todos os campos precisam ser texto (um objeto não pode virar "[object Object]")
  if (FIELDS.some((k) => b[k] != null && typeof b[k] !== "string")) return { error: "Dados inválidos: os campos devem ser texto." };
  const raw = Object.fromEntries(FIELDS.map((k) => [k, (b[k] ?? "").trim()]));

  // Valida o valor como chegou, ANTES da máscara (a máscara corta caracteres a mais)
  if (!/^[\d.\-\s]*$/.test(raw.cpf) || !isValidCpf(raw.cpf)) return { error: "CPF do titular inválido." };
  if (!raw.ownerName || !raw.farmName) return { error: "Preencha o nome do titular e o nome da fazenda." };
  if (!/^[\d()\-\s+]*$/.test(raw.phone) || !isValidPhone(raw.phone)) return { error: "Telefone inválido. Use DDD + número, ex.: (62) 99999-9999." };
  if (raw.cnpj && (!/^[\dA-Za-z.\-/\s]*$/.test(raw.cnpj) || !isValidCnpj(raw.cnpj))) return { error: "CNPJ inválido." };
  if ([raw.ownerName, raw.farmName, raw.tradeName].some((v) => v.length > MAX_NAME)) return { error: `Os nomes podem ter no máximo ${MAX_NAME} caracteres.` };

  return {
    data: {
      cpf: formatCpf(raw.cpf),
      ownerName: raw.ownerName,
      phone: maskPhone(raw.phone),
      farmName: raw.farmName,
      tradeName: raw.tradeName,
      cnpj: raw.cnpj ? maskCnpj(raw.cnpj) : "",
    },
  };
}
