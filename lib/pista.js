// Regras da Pista (resultado do lote no leilão). Usado no painel e na API — sem dependências de Node.
// Valores em centavos (inteiros) para não ter erro de arredondamento.

export const PISTA_STATUS = ["AGUARDANDO", "ARREMATADO", "DEFENDIDO", "NAO_ARREMATADO"];

export const STATUS_INFO = {
  AGUARDANDO: { label: "Aguardando pista", short: "Aguardando", hint: "O lote ainda não entrou na pista." },
  ARREMATADO: { label: "Arrematado", short: "Arrematado", hint: "Vendido: informe valor, comprador e prazo." },
  DEFENDIDO: { label: "Defendido", short: "Defendido", hint: "O dono não aceitou a proposta e manteve o lote." },
  NAO_ARREMATADO: { label: "Não arrematado", short: "Não arrematado", hint: "Saiu da pista sem venda (sem lance suficiente)." },
};

// Status que o público vê no catálogo (ao vivo). "Defendido" aparece como "Não arrematado":
// a recusa do dono e os valores ficam só no painel.
export const PUBLIC_STATUS_INFO = {
  AGUARDANDO: { label: "Aguardando pista" },
  ARREMATADO: { label: "Arrematado" },
  NAO_ARREMATADO: { label: "Não arrematado" },
};
export const publicStatus = (s) => (s === "ARREMATADO" ? "ARREMATADO" : s === "DEFENDIDO" || s === "NAO_ARREMATADO" ? "NAO_ARREMATADO" : "AGUARDANDO");

// Prazos de pagamento sugeridos para leilão (sem parcelamento; o campo também aceita texto livre)
export const TERMS = ["À vista", "3 dias", "7 dias", "15 dias", "30 dias"];

export const MAX_CENTS = 100_000_000_00; // R$ 100 milhões

// Vendedor (usuário Pista) e canal de venda do lote arrematado: o vendedor registra o próprio nome
// e o canal na fila dele (aba Pista); o escritório pode corrigir. WhatsApp e YouTube contam como "Canal".
export const CHANNELS = ["WHATSAPP", "YOUTUBE", "PESSOAL"];
export const CHANNEL_INFO = {
  WHATSAPP: { label: "WhatsApp", group: "Canal" },
  YOUTUBE: { label: "YouTube", group: "Canal" },
  PESSOAL: { label: "Pessoal", group: "Pessoal" },
};
export const channelLabel = (c) => {
  const info = CHANNEL_INFO[c];
  if (!info) return "";
  return info.group === "Canal" ? `Canal · ${info.label}` : info.label;
};

export const EMPTY_PISTA = { status: "AGUARDANDO", value: null, buyer: "", term: "", proposal: null, ownerAsk: null, channel: null, seller: null };

export function brl(cents) {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const isMoney = (v) => Number.isInteger(v) && v > 0 && v <= MAX_CENTS;

// Devolve { campo: mensagem } — vazio quando está tudo certo
export function validatePista(p) {
  const e = {};
  if (!PISTA_STATUS.includes(p.status)) e.status = "Escolha a situação do lote.";
  const money = (key, required, msg) => {
    const v = p[key];
    if (v == null || v === 0) { if (required) e[key] = msg; return; }
    if (!isMoney(v)) e[key] = "Valor inválido.";
  };

  if (p.status === "ARREMATADO") {
    money("value", true, "Informe o valor do lote arrematado.");
    if ((p.buyer ?? "").trim().length < 3) e.buyer = "Informe o nome do comprador.";
    if (!(p.term ?? "").trim()) e.term = "Informe o prazo de pagamento.";
    money("ownerAsk", false);
  } else if (p.status === "DEFENDIDO") {
    money("proposal", true, "Informe a maior proposta recebida.");
    money("ownerAsk", true, "Informe o valor que o dono queria.");
    if (!e.proposal && !e.ownerAsk && p.proposal >= p.ownerAsk) {
      e.proposal = "A proposta atingiu o valor pretendido. Se o dono aceitou, marque como Arrematado.";
    }
  } else if (p.status === "NAO_ARREMATADO") {
    money("proposal", false);
    money("ownerAsk", false);
  } else {
    money("ownerAsk", false);
  }
  if (p.channel != null && !CHANNELS.includes(p.channel)) e.channel = "Canal inválido.";
  if ((p.buyer ?? "").length > 120) e.buyer = "Nome muito longo (máx. 120 caracteres).";
  if ((p.term ?? "").length > 60) e.term = "Prazo muito longo (máx. 60 caracteres).";
  return e;
}

// Guarda só os campos que fazem sentido para a situação escolhida.
// seller ({ id, name }) e sellerAt vêm já conferidos pela API; vendedor e canal só existem em lote arrematado.
export function normalizePista(p) {
  const cents = (v) => (Number.isInteger(v) && v > 0 ? v : null);
  const base = { status: p.status, value: null, buyer: "", term: "", proposal: null, ownerAsk: cents(p.ownerAsk), channel: null, seller: null };
  if (p.status === "ARREMATADO") {
    const channel = CHANNELS.includes(p.channel) ? p.channel : null;
    const seller = p.seller?.id ? { id: p.seller.id, name: p.seller.name } : null;
    return {
      ...base, value: cents(p.value), buyer: p.buyer.trim(), term: p.term.trim(), channel, seller,
      ...(seller && p.sellerAt ? { sellerAt: p.sellerAt } : {}),
    };
  }
  if (p.status === "DEFENDIDO" || p.status === "NAO_ARREMATADO") return { ...base, proposal: cents(p.proposal) };
  return base;
}
