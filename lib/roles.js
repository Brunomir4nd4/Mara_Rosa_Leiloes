// Funções dos usuários do painel e o que cada uma acessa (usado na tela e no servidor).

// Funções da equipe (usuários do painel, criados na aba Admin → Usuários)
export const ROLES = ["TI", "ADMINISTRATIVO", "CURRAL", "PISTA", "CRIADOR"];
// Cliente: comprador que se cadastra sozinho pelo site (/cadastro). Não entra no painel nem no chat.
export const CLIENT_ROLE = "CLIENTE";
export const ALL_ROLES = [...ROLES, CLIENT_ROLE];

export const ROLE_INFO = {
  TI: {
    label: "TI",
    desc: "Acesso total: todas as abas, Relatório de vendas e Administração, inclusive Infra e logs (métricas, saúde do sistema e registro de eventos).",
    tabs: ["farm", "cattle", "lots", "pista", "pickup", "refugos", "vendas", "chat", "admin"],
  },
  ADMINISTRATIVO: {
    label: "Administrativo",
    desc: "Todas as abas, Relatório de vendas e Administração. Não vê Infra e logs e não cria nem altera usuários de TI.",
    tabs: ["farm", "cattle", "lots", "pista", "pickup", "refugos", "vendas", "chat", "admin"],
  },
  CURRAL: {
    label: "Curral",
    desc: "Fazenda, Desembarque, Lotes e Refugos. Sem Pista, Retirada, Relatório de vendas e Administração.",
    tabs: ["farm", "cattle", "lots", "refugos", "chat"],
  },
  PISTA: {
    label: "Pista",
    desc: "Vendedor de pista. Na aba Pista, registra no próprio nome os lotes arrematados que vendeu e o canal (WhatsApp, YouTube ou Pessoal). Vê valor e comprador, mas não altera o resultado do lote.",
    tabs: ["pista", "chat"],
  },
  CRIADOR: {
    label: "Criador",
    desc: "Vendedor/produtor. Vê apenas os refugos vinculados a ele, com fotos e vídeos. Não acessa as outras abas.",
    tabs: ["refugos", "chat"],
  },
  CLIENTE: {
    label: "Cliente",
    desc: "Comprador que se cadastrou pelo site. Acessa o catálogo de lotes; não entra no painel.",
    tabs: [],
  },
};

// Grupos usados para proteger rotas da API
export const OFFICE = ["TI", "ADMINISTRATIVO"]; // pista, retirada, relatórios, administração, vídeos
export const TI_ONLY = ["TI"]; // infra, métricas, logs, cadastros e acessos
export const STAFF = ["TI", "ADMINISTRATIVO", "CURRAL"]; // equipe: tudo do recinto e todos os refugos
export const EVERYONE = ROLES; // todos do painel (equipe + Criador). Cliente NÃO entra aqui.
export const ANY_SIGNED_IN = ALL_ROLES; // qualquer sessão válida, inclusive Cliente (ex.: /api/auth/me)

// ---------- Abas por usuário ----------
// Todas as abas do painel, na ordem do menu.
export const ALL_TABS = ["farm", "cattle", "lots", "pista", "pickup", "refugos", "vendas", "chat", "admin"];
export const TAB_LABELS = {
  farm: "Fazenda", cattle: "Desembarque", lots: "Lotes", pista: "Pista", pickup: "Retirada",
  refugos: "Refugos", vendas: "Vendas", chat: "Chat", admin: "Admin",
};
// Abas que usam os dados do leilão (fazendas, leilões, desembarque e lotes)
export const DATA_TABS = ["farm", "cattle", "lots", "pista", "pickup", "admin"];
// Abas que mostram os dados completos (titular, CPF, telefone, GTA, anexos, motivo e observação do refugo).
// Quem tem só Pista e/ou Admin (vídeos) recebe uma visão reduzida: a composição dos lotes, sem dados pessoais nem refugos.
export const FULL_DATA_TABS = ["farm", "cattle", "lots", "pickup"];
export const seesFullData = (user) =>
  ["TI", "ADMINISTRATIVO"].includes(user?.role) || FULL_DATA_TABS.some((t) => user?.tabs?.includes(t));
// Lista de Criadores (para vincular fazenda e refugo): quem vê os dados completos ou a equipe na aba Refugos
export const canListCriadores = (user) =>
  seesFullData(user) || (["TI", "ADMINISTRATIVO", "CURRAL"].includes(user?.role) && Boolean(user?.tabs?.includes("refugos")));
// Abas que, dadas a quem é de fora do escritório (Criador e Pista), abrem dados de todas as fazendas:
// titulares, CPF e telefone, refugos e anexos de outros Criadores, valores e compradores. O quadro avisa antes de salvar.
export const SENSITIVE_TABS = ["farm", "cattle", "lots", "pista", "pickup", "vendas"];
export const EXTERNAL_ROLES = ["CRIADOR", "PISTA"];
// Toda aba pode ser dada a qualquer usuário do painel. Na aba Admin, quem não é TI nem Administrativo
// vê só os Vídeos do catálogo (Usuários e Abas por usuário continuam do escritório).
export const allowedTabs = (role) => (role === CLIENT_ROLE || !ROLE_INFO[role] ? [] : ALL_TABS);

// Só Curral, Pista e Criador têm abas personalizadas; TI e Administrativo veem sempre todas (ninguém muda).
export const FIXED_TABS_ROLES = ["TI", "ADMINISTRATIVO"];

// Abas que o usuário vê: as personalizadas pelo escritório (campo `tabs` do cadastro) ou,
// sem escolha, o padrão da função.
export function tabsOf(user) {
  const def = ROLE_INFO[user?.role]?.tabs ?? [];
  if (FIXED_TABS_ROLES.includes(user?.role) || !Array.isArray(user?.tabs)) return def;
  const ok = allowedTabs(user.role);
  return ALL_TABS.filter((t) => user.tabs.includes(t) && ok.includes(t));
}
export const hasCustomTabs = (user) => !FIXED_TABS_ROLES.includes(user?.role) && Array.isArray(user?.tabs);

// Quem escolhe as abas de quem: TI e Administrativo escolhem as do Curral, da Pista e do Criador.
// As abas da TI e do Administrativo não mudam (nem pela TI).
export const canManageTabs = (actorRole, targetRole) =>
  ["TI", "ADMINISTRATIVO"].includes(actorRole) && ["CURRAL", "PISTA", "CRIADOR"].includes(targetRole);

export const canSeeTab = (user, tab) => tabsOf(user).includes(tab);

// Quem pode criar/alterar um usuário com determinada função (aba Admin → Usuários).
// Clientes não são criados nem editados ali: eles se cadastram sozinhos e o TI cuida deles em "Cadastros e acessos".
export const canManageRole = (actorRole, targetRole) =>
  targetRole !== CLIENT_ROLE && (actorRole === "TI" || (actorRole === "ADMINISTRATIVO" && targetRole !== "TI"));
