// Base de conhecimento do assistente do painel (usada no servidor e na tela).
// Sem dados pessoais: só como a plataforma funciona.

export const PLATFORM_GUIDE = `
# Mara Rosa Leilões — guia do painel

Sistema de leilão de gado. Fluxo: Fazenda → Desembarque → Lotes → Pista → Retirada. O catálogo público (aba "Catálogo de lotes" na tela de login) mostra os lotes vinculados para os clientes, sem dados pessoais nem valores. Com o leilão em andamento, o catálogo acompanha a pista ao vivo (atualiza a cada 5 segundos): faixa "Ao vivo" com o último lote que saiu e o status, o próximo, o andamento e o Histórico da pista com todos os lotes em sequência e o status de cada um (Arrematado, Não arrematado ou aguardando). Defendido aparece como Não arrematado para o público.

## Acesso e funções
- Login por CPF e senha. Usuários são criados na aba Admin.
- TI: todas as abas, Vendas e Admin, inclusive Infra e logs (saúde do sistema, métricas e registro de eventos); cria e altera qualquer usuário.
- Administrativo: todas as abas, Vendas e Admin, menos Infra e logs; não cria nem altera usuários de TI.
- Curral: Fazenda, Desembarque, Lotes e Refugos. Não vê Pista, Retirada, Vendas, Admin nem valores do leilão.
- Pista (vendedor de pista): cada vendedor tem o próprio login. Na aba Pista ele vê a fila "Arrematados aguardando vendedor" (atualiza sozinha a cada 5 segundos): quando o escritório marca um lote como Arrematado, o lote aparece ali com valor, comprador e prazo. O vendedor que fechou a venda clica no canal (Canal · WhatsApp, Canal · YouTube ou Pessoal) e o lote fica registrado no nome dele. Vale o primeiro: se outro vendedor já registrou, aparece o aviso com o nome. Em "Meus arremates" ele vê o que já registrou e o total vendido, e pode trocar o canal. Não altera o resultado do lote.
- Criador: usuário do vendedor/produtor. Vê apenas a aba Refugos, só com os refugos vinculados a ele (fotos, vídeos, motivo e observações). Não vê refugos de outros criadores nem as demais abas.
- Abas por usuário: as abas acima são o padrão de cada função. Em Admin → Abas por usuário, a TI e o Administrativo podem dar ou tirar qualquer aba de um usuário de Curral, Pista ou Criador (cada clique salva na hora; contorno amarelo = diferente do padrão). As abas da TI e do Administrativo não mudam: eles veem sempre todas. Curral ou Criador com a aba Admin veem lá só os Vídeos do catálogo. Quem tem só Pista e/ou Admin vê a composição dos lotes e o nome da fazenda, sem titular, CPF, telefone, GTA, anexos nem refugos. Dar ao Criador ou à Pista uma aba com dados de todas as fazendas pede confirmação. A mudança vale na hora, inclusive no servidor; se a função do usuário mudar, as abas voltam ao padrão da nova função.
- Mudar a função ou desativar alguém vale na hora. Desativar (ou trocar a senha de outra pessoa) encerra as sessões dela.
- Ninguém desativa o próprio usuário nem muda a própria função; sempre fica pelo menos um TI ativo.
- Contas do sistema (definidas no servidor) aparecem com cadeado e não são editadas no painel.

## Fazenda
Cadastro do titular e da propriedade: CPF do titular, nome do titular, telefone/WhatsApp, nome da fazenda (único), nome fantasia e CNPJ (opcionais) e o Criador (usuário do vendedor, obrigatório: toda fazenda tem um Criador). Todo refugo dessa fazenda já sai vinculado a ele; na lista de fazendas dá para trocar o Criador (não dá para deixar sem), e todos os refugos da fazenda nos leilões em andamento passam para o novo Criador (os de leilões finalizados não mudam). Se ainda não houver nenhum Criador, a TI ou o Administrativo cria em Admin → Usuários. Fazendas antigas sem Criador, ou com o Criador desativado, ficam marcadas em laranja na lista: escolha um Criador no cartão. Um Criador que tem fazendas não pode ser desativado nem mudar de função antes de trocar o Criador dessas fazendas. Os números do topo mostram fazendas, sem criador, com desembarque e cabeças.

## Desembarque
Registra o gado que chegou de cada fazenda (sem número de lote).
- Tipo: Gado normal ou Refugo (animal com problema ou doença). No refugo dá para anexar fotos e vídeos para o proprietário.
- Campos: fazenda, data e hora (preenchidas automaticamente, podem ser alteradas), quantidade de cabeças, sexo/tipo, idade em meses, raça e qualidade (Extra, Bom, Regular...). A categoria (bezerros, garrotes, novilhas, vacas, bois...) é calculada pelo sexo e pela idade.
- Caminhão: motorista, modelo e placa (ABC-1234 ou Mercosul ABC1D23), guardados só para consulta. "Usar o último" repete o caminhão anterior.
- Depois de registrar, o gado fica "Sem lote" até ser vinculado na aba Lotes.

## Refugos (informação sigilosa)
- Refugos (animais com problema): no catálogo público só aparecem os lotes de refugo do quadro, com a etiqueta Refugo, sem o nome da fazenda nem o motivo. Refugo separado de um lote só aparece se for vinculado a um lote de refugo.
- Na aba Refugos, o refugo separado de um lote tem o número do lote de origem + letra (1A, 1B…), que acompanha o lote se ele mudar de número; o refugo que está num lote de refugo usa o número desse lote, sem letra.
- A equipe (TI, Administrativo e Curral) vê todos os refugos na aba Refugos. O Criador de cada refugo é fixo: vem da fazenda informada no Desembarque (Criador cadastrado na aba Fazenda). Para corrigir, troque o Criador da fazenda na aba Fazenda: os refugos dela nos leilões em andamento passam para o novo Criador; os de leilões finalizados não mudam.
- Cada Criador vê somente os refugos vinculados a ele; fotos e vídeos de outros refugos ficam bloqueados para ele.
- Destino do refugo: em cada cartão da aba Refugos, a equipe registra o que aconteceu com o animal (**Registrar destino**): Devolvido ao vendedor (data, caminhão da volta e número da GTA), Vendido à parte (data, valor e comprador — só TI e Administrativo) ou Abatido/morte (data e o que aconteceu). Enquanto não tem destino, o refugo aparece como **No recinto**. O Criador vê o destino dos seus animais (e o valor, na venda). Refugos vendidos à parte aparecem na aba Vendas num quadro próprio e não entram no Total vendido.
- Ao criar o próximo leilão (que finaliza o atual), o aviso mostra quantos refugos ainda estão no recinto sem destino: depois de finalizado não dá mais para registrar.
- Para criar um Criador: Admin → Usuários, função Criador. Quem é Criador de alguma fazenda só pode ser desativado (ou mudar de função) depois de trocar o Criador dessas fazendas na aba Fazenda.

## Lotes
Quadro de lotes do leilão (40 por padrão, ajustável até 500 em "Adicionar lotes").
- Clique num lote disponível, escolha a fazenda e marque os registros do desembarque dela para vincular.
- Lotes de refugo recebem apenas registros de refugo e não vão para a Pista.
- Separar refugo: se no curral ou nos lotes alguém percebe um animal com problema num gado normal, use **Separar refugo** no registro (aba Desembarque, coluna Tipo, ou no detalhe do lote, em Composição). Escolha quem vai para o refugo — sexo/tipo e idade (o sistema mostra a categoria: bezerro, bezerra, garrote, novilha, boi, vaca); num registro de vacas paridas dá para separar só a cria (bezerro ou bezerra ao pé), e a vaca continua no lote —, informe quantas cabeças, o motivo e a observação, e anexe fotos e vídeos do animal no próprio popup (opcional). As cabeças viram um refugo (com o Criador da fazenda) e saem do lote; se o lote ficar vazio, ele é desvinculado. Só antes da pista do lote (situação Aguardando) e com o leilão em andamento.
- Desvincular devolve o gado para "Sem lote". Só lotes vinculados aparecem no catálogo.
- Placa, motorista e modelo do caminhão (Desembarque, Retirada e destino do refugo) sugerem o que já foi usado enquanto você digita; escolher uma placa já usada completa o motorista e o modelo.
- Filtros: Todos, Disponíveis, Vinculados, Refugo e busca por número ou fazenda.

## Pista (TI, Administrativo e usuário Pista)
Durante o leilão, registra o resultado de cada lote; os dados do desembarque já vêm preenchidos.
- Vendedor e canal da venda: registrados pelo vendedor (usuário Pista) na fila dele. No resultado do lote arrematado, o escritório vê quem registrou; para corrigir o vendedor ou o canal, usa a "Fila dos vendedores". A listagem mostra "Vendedor · canal" ou "aguardando vendedor".
- Situações: Aguardando pista, Arrematado (valor, comprador e prazo), Defendido (proposta recebida e valor que o dono queria) e Não arrematado.
- "Salvar e próximo lote" avança na ordem; há filtro e busca de lotes e a listagem completa.
- Prazos sugeridos: À vista, 3 dias, 7 dias, 15 dias e 30 dias (dá para digitar outro). O escritório troca entre "Resultado dos lotes" e "Fila dos vendedores"; na fila, define ou corrige o vendedor e o canal de cada lote arrematado e clica em Salvar.
- Lote com retirada registrada não pode sair de Arrematado.
- Relatório de pista pós-leilão: abrir pelo botão de relatório; dá para visualizar e baixar/imprimir em PDF.

## Leilões
Cada leilão tem nome, data e seus próprios lotes (começando do 1). A barra do leilão no topo de Desembarque, Lotes, Pista e Retirada mostra o leilão aberto e troca entre "Em andamento" e "Finalizados".
- O leilão é criado na aba Desembarque (TI e Administrativo): nome, data, quantidade de lotes e local. As outras telas já usam o leilão escolhido.
- Não existe botão de finalizar: o leilão em andamento é finalizado sozinho quando o próximo é criado (Desembarque → Novo leilão, que pede confirmação). Antes, confira se a Pista e a Retirada estão completas. Finalizado não pode ser reaberto nem alterado: fica só para consulta (catálogo, vídeos e relatórios).
- No catálogo, o cliente escolhe o leilão pela data.

## Relatório de vendas (TI e Administrativo)
Aba Vendas: resultado dos leilões vindo da Pista, com filtros por período, leilão, fazenda, comprador, raça e situação. Mostra total vendido, média por cabeça e por lote, vendas por comprador, por fazenda, por vendedor e por canal de venda. "Visualizar relatório" abre no padrão do relatório de pista; "Exportar PDF" abre pronto para salvar.

## Retirada
O comprador busca o gado arrematado, podendo ser em várias viagens.
- Saldo do lote = cabeças do desembarque − retiradas; nunca fica negativo.
- Registro: data e hora, quantidade (até o saldo, botão "Todo o saldo"), caminhão do comprador (motorista, modelo, placa) e observações.
- Números do topo: desembarcadas, arrematadas, retiradas, saldo a retirar e no recinto agora. "Desfazer" devolve a quantidade ao saldo.

## Admin (TI e Administrativo)
- Usuários: criar (nome, CPF, função, senha com confirmação — mínimo 8 caracteres com letras e números), editar, trocar senha, desativar/reativar, filtrar por função.
- Vídeos do catálogo: enviar, trocar ou remover o vídeo de cada lote (MP4 recomendado, também WEBM e MOV, até 1 GB, sem perder qualidade; a resolução — HD, Full HD, 4K — é detectada). Na Vercel cada envio aceita ~4,5 MB; vídeos maiores precisam de storage externo.

## Personalização
- Tema: botão "Tema" no menu (e botão flutuante no login e no catálogo): Escuro, Claro ou Automático, e cor de destaque Amarelo, Verde, Azul ou Roxo. Fica salvo no navegador.
- Foto de perfil: clique no seu nome no topo → "Adicionar foto de perfil". Arraste ou escolha a imagem, ajuste o recorte circular e o zoom e salve. Sem foto, aparece a primeira letra do nome.
- Sair: menu do usuário no topo ou botão Sair no menu lateral.
`.trim();

// Perguntas prontas (aparecem como atalhos no chat). A resposta local é usada se a IA estiver indisponível.
export const QUICK_QUESTIONS = [
  {
    id: "fluxo",
    q: "Qual é o passo a passo de um leilão aqui?",
    a: "O fluxo é: 1) **Fazenda**: cadastre o titular e a propriedade. 2) **Desembarque**: registre o gado que chegou (quantidade, sexo, idade, raça, qualidade e caminhão). 3) **Lotes**: clique num lote disponível e vincule a fazenda com os registros do desembarque. 4) **Pista**: durante o leilão, marque cada lote como Arrematado, Defendido ou Não arrematado. 5) **Retirada**: registre o comprador buscando o gado até zerar o saldo.",
  },
  {
    id: "desembarque",
    q: "Como registro um desembarque?",
    a: "Na aba **Desembarque**, escolha *Gado normal* ou *Refugo*, selecione a fazenda, confira a data e hora (já vêm preenchidas), informe quantidade, sexo/tipo, idade, raça e qualidade, e preencha o caminhão (motorista, modelo e placa). Clique em **Registrar desembarque**. Depois vincule o gado na aba Lotes.",
  },
  {
    id: "lote",
    q: "Como vinculo um lote a uma fazenda?",
    a: "Na aba **Lotes**, clique num lote marcado como disponível, escolha a fazenda e marque os registros do desembarque que vão nesse lote. Confirme com **Vincular**. Lotes de refugo recebem só registros de refugo. Para desfazer, abra o lote e use **Desvincular**. Se um animal do lote tiver problema antes da pista, use **Separar refugo** no registro dentro do lote: as cabeças saem do lote e viram refugo.",
  },
  {
    id: "pista",
    q: "Como registro o resultado na Pista?",
    a: "Na aba **Pista** (TI e Administrativo), selecione o lote, escolha a situação: *Arrematado* (valor, comprador e prazo), *Defendido* (proposta e valor que o dono queria) ou *Não arrematado*. Use **Salvar e próximo lote** para seguir a ordem. O relatório em PDF fica no botão de relatório.",
  },
  {
    id: "retirada",
    q: "Como funciona o saldo da Retirada?",
    a: "O saldo de cada lote arrematado é *cabeças do desembarque − retiradas*. Na aba **Retirada**, abra o lote, informe data e hora, quantidade (ou **Todo o saldo**) e o caminhão do comprador. O saldo nunca fica negativo, e **Desfazer** devolve as cabeças.",
  },
  {
    id: "usuarios",
    q: "Como crio um usuário e escolho a função?",
    a: "Na aba **Admin → Usuários**, preencha nome, CPF, escolha a função (TI, Administrativo ou Curral) e defina a senha (mínimo 8 caracteres, com letras e números). O Curral vê Fazenda, Desembarque, Lotes e Retirada; TI e Administrativo veem tudo. O Administrativo não cria usuários de TI.",
  },
  {
    id: "abas",
    q: "Como escolho quais abas um usuário pode ver?",
    a: "Em **Admin → Abas por usuário** (TI e Administrativo), marque ou desmarque as abas de cada usuário de **Curral**, **Pista** ou **Criador**: cada clique salva na hora e o contorno amarelo mostra o que foge do padrão da função (**Padrão** volta ao normal). As abas da TI e do Administrativo não mudam. Curral ou Criador com a aba **Admin** veem só os Vídeos do catálogo. Dar ao Criador ou à Pista uma aba com dados de todas as fazendas (Fazenda, Desembarque, Lotes, Pista, Retirada ou Vendas) pede confirmação. Quem tem abas personalizadas ganha o selo *Abas personalizadas* em **Admin → Usuários**.",
  },
  {
    id: "refugos",
    q: "Como funciona a aba Refugos e o usuário Criador?",
    a: "No catálogo só aparecem os **lotes de refugo** do quadro, com a etiqueta Refugo e **sem o nome da fazenda** nem o motivo; refugo separado de um lote só aparece se for vinculado a um lote de refugo. Na aba **Refugos**, o refugo separado tem o número do lote de origem + letra (**1A**, **1B**…); num lote de refugo, o número desse lote. A equipe (TI, Administrativo e Curral) vê todos na aba **Refugos**. O **Criador** é obrigatório no cadastro da **Fazenda**: os refugos dela já saem vinculados a ele (no Desembarque aparece quem é). O Criador do refugo é fixo na aba **Refugos**; para corrigir, troque o Criador da fazenda na aba **Fazenda** (vale para os refugos dela nos leilões em andamento; finalizados não mudam). O usuário **Criador** (o vendedor) entra no painel e vê só os refugos vinculados a ele, com fotos e vídeos. Crie o Criador em **Admin → Usuários**.",
  },
  {
    id: "video",
    q: "Como coloco o vídeo de um lote no catálogo?",
    a: "Na aba **Admin → Vídeos do catálogo**, encontre o lote e clique em **Enviar vídeo** (MP4 recomendado, até 1 GB). O arquivo é guardado sem perder qualidade e a resolução aparece no cartão. Na Vercel, cada envio aceita ~4,5 MB.",
  },
  {
    id: "tema",
    q: "Como mudo o tema e minha foto?",
    a: "**Tema**: botão *Tema* no menu lateral — escolha Escuro, Claro ou Automático e a cor de destaque. **Foto**: clique no seu nome no topo → *Adicionar foto de perfil*, ajuste o recorte e salve.",
  },
];

// Resposta local aproximada (sem IA): procura a pergunta pronta mais parecida
const norm = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const KEYS = {
  fluxo: ["passo", "fluxo", "comeco", "funciona o leilao", "etapas"],
  desembarque: ["desembarque", "chegou", "caminhao", "refugo", "registrar gado"],
  lote: ["lote", "vincular", "vinculo", "desvincular", "quadro"],
  pista: ["pista", "arremat", "defendido", "relatorio", "lance", "comprador"],
  retirada: ["retirada", "saldo", "buscar", "retirar"],
  abas: ["aba", "abas", "personaliz", "liberar", "esconder", "tirar aba", "dar aba"],
  usuarios: ["usuario", "funcao", "senha", "curral", "administrativo", "acesso", "permiss"],
  refugos: ["refugo", "criador", "vendedor", "doenca", "sigilo", "dono", "separar", "mancando", "destino", "devolvido", "devolver", "abate", "morte"],
  video: ["video", "catalogo", "resolucao"],
  tema: ["tema", "cor", "escuro", "claro", "foto", "perfil", "avatar"],
};
export function localAnswer(question) {
  const t = norm(question);
  let best = null;
  let score = 0;
  for (const item of QUICK_QUESTIONS) {
    const s = (KEYS[item.id] || []).filter((k) => t.includes(k)).length;
    if (s > score) { score = s; best = item; }
  }
  return best;
}

// ---------- Resposta sem IA: busca no guia da plataforma ----------
const STOP = new Set("a o as os de da do das dos e em no na nos nas um uma uns umas para por com como que qual quais quando onde eu meu minha voce se ao aos the e o é ser fazer faço faz tem ter posso pode consigo isso esse essa este esta".split(" "));
const words = (t) => norm(t).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const stem = (w) => w.replace(/(oes|aes|ais|eis|ns|s|es)$/, "").slice(0, 7);

// seções do guia: título (## ...) + linhas
const SECTIONS = PLATFORM_GUIDE.split(/\n(?=## )/).map((block) => {
  const [first, ...rest] = block.split("\n");
  const title = first.replace(/^#+\s*/, "").trim();
  return { title, lines: rest.map((l) => l.trim()).filter(Boolean) };
}).filter((s) => s.lines.length);

export function smartAnswer(question) {
  const q = words(question).map(stem);
  if (!q.length) return null;
  const quick = localAnswer(question);
  let best = null;
  for (const s of SECTIONS) {
    const titleHits = words(s.title).map(stem).filter((w) => q.includes(w)).length * 3;
    const scored = s.lines.map((l) => ({ l, n: words(l).map(stem).filter((w) => q.includes(w)).length }));
    const total = titleHits + scored.reduce((t, x) => t + x.n, 0);
    if (!best || total > best.total) best = { s, total, scored };
  }
  if (quick && (!best || best.total < 4)) return quick.a;
  if (!best || best.total < 2) return quick?.a ?? null; // pouco relacionado ao guia: não força resposta
  const lines = best.scored.filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 5).map((x) => x.l);
  const body = (lines.length ? lines : best.s.lines.slice(0, 5))
    .map((l) => (l.startsWith("-") ? l : `- ${l}`)).join("\n")
    .replace(/(Fazenda|Desembarque|Lotes|Pista|Retirada|Refugos|Admin)(?=[\s,.;:)])/g, "**$1**");
  return `Sobre **${best.s.title}**:\n${body}`;
}
