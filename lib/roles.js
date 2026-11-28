// Funções dos usuários do painel e o que cada uma acessa (usado na tela e no servidor).

// Funções da equipe (usuários do painel, criados na aba Admin → Usuários)
export const ROLES = ["TI", "ADMINISTRATIVO", "CURRAL", "CRIADOR"];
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

export const canSeeTab = (role, tab) => Boolean(ROLE_INFO[role]?.tabs.includes(tab));

// Quem pode criar/alterar um usuário com determinada função (aba Admin → Usuários).
// Clientes não são criados nem editados ali: eles se cadastram sozinhos e o TI cuida deles em "Cadastros e acessos".
export const canManageRole = (actorRole, targetRole) =>
  targetRole !== CLIENT_ROLE && (actorRole === "TI" || (actorRole === "ADMINISTRATIVO" && targetRole !== "TI"));
