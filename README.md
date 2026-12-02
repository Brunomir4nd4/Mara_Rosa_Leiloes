# Mara_Rosa_Leiloes

Catálogo público de lotes + painel do leiloeiro com login por CPF e senha (Next.js + React + MongoDB, JavaScript).

```bash
cp .env.example .env.local   # preencha AUTH_SECRET, ADMIN_ACCOUNTS e MONGODB_URI
npm install
npm run dev
```

Para conferir a conexão com o banco: `GET /api/health`.

> Atenção: variáveis definidas no sistema operacional têm prioridade sobre o `.env.local`.
> Se a sua máquina já tiver uma `MONGODB_URI` global (de outro projeto), o Next.js vai usá-la.

## Contas do painel

Cada leiloeiro entra com CPF + senha. A senha nunca fica em texto puro: guardamos só o hash (scrypt).

- A sessão fica registrada no banco (coleção `sessions`): **Sair** encerra de verdade, e tirar um CPF de `ADMIN_ACCOUNTS` corta o acesso na hora.
- A sessão dura 8 horas sem uso: enquanto a pessoa usa o painel, ela é renovada sozinha. Trocar a própria senha encerra as outras sessões dela.
- Limite de tentativas de login, guardado no banco (`login_attempts`): 8 falhas a cada 15 min bloqueiam o par **CPF + IP**. Muitas falhas no mesmo CPF (de qualquer lugar) ou no mesmo IP não bloqueiam — só deixam a resposta mais lenta (até alguns segundos), para ninguém travar a conta de outra pessoa nem o Wi-Fi do leilão. O IP só é confiável atrás da Vercel.

```bash
npm run hash-senha   # pede CPF e senha e imprime a linha para o ADMIN_ACCOUNTS
```

Cole a linha em `ADMIN_ACCOUNTS` no `.env.local` (várias contas separadas por vírgula) e reinicie o servidor.
Essas são as **contas do sistema** (função TI): garantem acesso mesmo com o banco vazio. Os demais usuários são criados no painel.

### Usuários e funções (aba Admin)

| Função | Abas | Observações |
| --- | --- | --- |
| **TI** | Todas, inclusive Vendas e Admin (com **Infra e logs** e **Cadastros e acessos**) | Cria e altera qualquer usuário |
| **Administrativo** | Todas, inclusive Vendas e Admin (sem Infra e logs nem Cadastros e acessos) | Não cria nem altera usuários de TI |
| **Curral** | Fazenda, Desembarque, Lotes e Refugos (+ Chat) | Sem Pista, Retirada, Vendas, relatórios, Admin e valores do leilão |
| **Pista** | Só Pista (+ Chat) | Vendedor de pista (um login por vendedor): na aba Pista vê a **fila dos vendedores** e registra no próprio nome os lotes arrematados que vendeu, com o canal. Vê valor e comprador; não altera o resultado do lote |
| **Criador** | Só Refugos (+ Chat) | Vendedor/produtor: vê apenas os refugos vinculados a ele (fotos e vídeos inclusive) |
| **Cliente** | Nenhuma (não entra no painel) | Comprador que se cadastrou pelo site em `/cadastro`. Acessa o catálogo; não aparece em Admin → Usuários nem no chat |

- **Abas por usuário** (Admin → Abas por usuário, TI e Administrativo): a tabela acima é o padrão de cada função. Num quadro com os usuários nas linhas e as abas nas colunas, dá para dar ou tirar qualquer aba de um usuário de **Curral**, **Pista** ou **Criador**; cada clique salva na hora, o contorno amarelo marca o que foge do padrão e **Padrão** volta ao normal. As abas da TI e do Administrativo não mudam (nem pela TI). Curral ou Criador com a aba Admin veem lá só os **Vídeos do catálogo**. Quem tem só Pista e/ou Admin recebe uma visão reduzida: a composição dos lotes e o nome da fazenda, sem titular, CPF, telefone, GTA, anexos nem refugos (os dados completos vêm com Fazenda, Desembarque, Lotes ou Retirada). Dar ao Criador ou à Pista uma aba com dados de todas as fazendas (Fazenda, Desembarque, Lotes, Pista, Retirada ou Vendas) pede confirmação no quadro. O servidor confere as abas em cada rota (aba tirada = dados bloqueados; aba dada = dados liberados, ex.: Curral com Pista vê e salva os valores da Pista) e o painel atualiza o menu ao trocar de aba ou voltar para a janela. Mudar a função volta as abas ao padrão da nova função. Quem tem abas personalizadas ganha o selo *Abas personalizadas* em Admin → Usuários.
- A função é conferida no servidor a cada requisição: mudar a função ou desativar alguém vale na hora (desativar e trocar a senha de outra pessoa encerra as sessões dela).
- Ninguém desativa o próprio usuário nem muda a própria função, e sempre fica pelo menos um TI ativo.
- **Refugos no catálogo**: só os **lotes de refugo** do quadro aparecem, para todos, com a etiqueta **Refugo** e **sem o nome da fazenda**, motivo, fotos, vídeo ou destino — e só os refugos ainda no recinto. Refugo **separado** de um lote só aparece se for vinculado a um lote de refugo (aí entra nele); senão, fica só na aba Refugos.
- **Número do refugo** (aba Refugos): refugo separado de um lote recebe o número do lote de origem + letra, na ordem em que foi separado (lote 1 → **1A**, **1B**, **1C**…); se o lote mudar de número no quadro, a letra acompanha (1 → 3: **3A**). Refugo que está num lote de refugo (do desembarque ou separado e vinculado depois) usa o número desse lote, sem letra; sem lote nem lote de origem, "Sem lote".
- **Refugos são sigilosos** na aba Refugos. Cada refugo sai vinculado ao Criador cadastrado na fazenda (aba Fazenda; o Desembarque só mostra quem é), e o Criador fica **fixo** no refugo (a aba Refugos só mostra; para corrigir, troque o Criador da fazenda na aba Fazenda — todos os refugos dela em leilões em andamento passam para o novo Criador; os de leilões finalizados não mudam); cada Criador vê só os seus, e os anexos de outros ficam bloqueados para ele.
- **Separar refugo**: um gado registrado como normal pode virar refugo depois (ex.: animal mancando visto no curral). No Desembarque (coluna Tipo) ou no detalhe do lote, **Separar refugo** pede quem vai para o refugo (sexo/tipo e idade, com a categoria calculada; em vacas paridas, a vaca ou só a cria, que não tira cabeças do lote), quantas cabeças, motivo, observação e, opcionalmente, fotos e vídeos (enviados para o refugo logo depois de separar): as cabeças viram um registro de refugo (mesma viagem e GTA, Criador da fazenda) e saem do lote — se o lote ficar vazio, é desvinculado. Só com o leilão em andamento e antes da pista do lote.
- **Destino do refugo**: na aba Refugos, cada refugo tem um destino — **No recinto** (padrão), **Devolvido ao vendedor** (data, caminhão e GTA da volta), **Vendido à parte** (data, valor e comprador; só TI e Administrativo, porque tem valores) ou **Abatido/morte** (data e descrição). O Criador vê o destino (e o valor, na venda). Vendas de refugo aparecem num quadro próprio no relatório de vendas, fora do Total vendido. Ao finalizar, o aviso conta os refugos ainda sem destino (depois não dá mais para registrar).
- Os vídeos do catálogo são enviados por lote em **Admin → Vídeos do catálogo** (MP4/WEBM/MOV, até 1 GB, sem recompressão).

### Leilões (vários, separados por data)

- Cada leilão tem **nome, data, local e quantidade de lotes**, e os seus próprios lotes **1, 2, 3…** (a numeração recomeça a cada leilão). Desembarque, lotes e retiradas ficam amarrados ao leilão (`auctionId`).
- A **barra do leilão** no topo de Desembarque, Lotes, Pista e Retirada mostra o leilão aberto e troca entre **Em andamento** e **Finalizados** (a escolha fica salva no navegador).
- O leilão **nasce no Desembarque**: só lá TI e Administrativo criam e editam. As outras telas só mostram e trocam o leilão.
- **Não há botão de finalizar**: criar o próximo leilão (Desembarque → **Novo leilão**) finaliza o que está em andamento, na mesma transação, depois de uma confirmação que lista o leilão e os refugos ainda sem destino.
- **Finalizado não volta atrás**: não reabre nem aceita alteração (desembarque, lotes, quantidade de lotes, pista, retirada, vídeos, anexos, GTA e dono de refugo — tudo bloqueado também no servidor, com 409). Fica só para consulta: catálogo, vídeos e relatórios.
- **Catálogo**: o cliente escolhe o leilão pela data (`/catalogo?leilao=<id>`); sem escolha, abre o leilão em andamento mais próximo.
- **Catálogo ao vivo**: com o leilão em andamento, a faixa **Ao vivo** mostra o último lote que saiu da pista (com o status), o próximo e o andamento, e o **Histórico da pista** lista todos os lotes em sequência com o status de cada um (clicar abre o lote). Os cartões ganham o selo **Arrematado**, **Não arrematado** ou **Próximo na pista**. A página consulta `/api/catalogo/status` a cada 5 s (pausa com a aba do navegador escondida). O público vê só número e status: **Defendido aparece como Não arrematado**, e valores, comprador, vendedor e canal nunca vão para o catálogo. Leilão finalizado mostra o mesmo quadro como **Resultado**, sem consultar.
- Migração automática: os dados de antes (um leilão só) viraram o primeiro leilão, uma única vez (marca em `settings`).

### Relatório de vendas (aba Vendas)

- Resultado dos leilões vindo da Pista, com filtros por **período** (calendário próprio e atalhos Hoje / 7 dias / 30 dias / Este ano), **leilão**, **fazenda**, **comprador**, **raça** e **situação**.
- Total vendido, lotes e cabeças vendidas, média por cabeça e por lote, vendas por lote, por comprador, por fazenda, por dia de leilão, **por vendedor** e **por canal de venda** (lotes sem registro entram em "Sem vendedor" / "Sem canal"). Cada venda mostra o vendedor e o canal.
- **Visualizar relatório** e **Exportar PDF** abrem `/painel/vendas` com os mesmos filtros, no mesmo padrão visual do relatório de pista. A data da venda é a data do leilão.
- Só TI e Administrativo (tem valores e compradores).

### Infra e logs (Admin, só TI)

- Saúde do sistema (banco e tempo de resposta), sessões ativas, pessoas online, falhas de login, bloqueios e acessos negados, erros das últimas 24 h e gráfico de eventos por hora.
- Aplicação (ambiente, servidor, versões, memória, tempo no ar), banco (tamanho, coleções, índices), arquivos por tipo, uso do sistema e configuração do servidor (só mostra **se** cada variável existe, nunca o valor).
- **Registro de eventos** (coleção `logs`, apagado sozinho após 90 dias): logins, falhas, bloqueios, acessos negados, usuários, fazendas, desembarque, lotes, pista, retirada, leilões, arquivos, grupos do chat e erros do servidor. Filtros por nível, categoria e texto; exportar CSV. Nunca grava senha, token ou conteúdo de mensagem.

### Cadastro de clientes

Qualquer pessoa pode criar uma conta em **`/cadastro`** (link "Cadastre-se como cliente" no login). Todo cadastro pelo site ganha a função **Cliente** — não dá para escolher outra.
- Campos: nome completo, CPF (validado), telefone/WhatsApp, e-mail (opcional), senha (mínimo de 8) com confirmação e o consentimento LGPD (obrigatório; a data fica em `consentAt`).
- Depois do cadastro a pessoa já entra e vai para o catálogo. O login é o mesmo da equipe (CPF + senha): cliente vai para `/catalogo`; se tentar abrir `/painel`, volta ao catálogo. Toda a API do painel responde 403 para cliente.
- Recusa CPF já cadastrado e CPFs das contas do sistema (`.env`). Limite de **5 cadastros por hora por IP** (coleção `signup_attempts`, apagada sozinha). Eventos no log: `user.signup`, `user.signup_duplicate`, `auth.signup_blocked` (sem senha).
- Todo login (equipe e clientes) grava no usuário `lastLoginAt`, `lastLoginIp` e `loginCount`. A sessão guarda IP, navegador e `lastSeenAt` (atualizado no máximo 1x por minuto; o catálogo avisa a cada 2 min enquanto está aberto).
- **Admin → Cadastros e acessos** (só TI): clientes cadastrados, novos em 7 dias, quem está acessando agora (sessão com atividade nos últimos 5 min) e logins de hoje; lista de clientes com busca e filtros, WhatsApp, último acesso e IP, e as ações desativar/reativar (desativar encerra as sessões) e encerrar sessões; lista de todos que estão acessando agora (equipe e clientes).

### Chat interno

Aba **Chat** para todos os usuários (inclusive Criador), no estilo WhatsApp e em tela cheia:
- Grupo **Geral** com toda a equipe, **grupos** e conversas individuais com qualquer usuário ativo (nome e função aparecem nas mensagens).
- **Grupos**: só TI e Administrativo criam e editam (nome, foto, adicionar/remover participantes). Qualquer participante pode sair. As mudanças aparecem como mensagens do sistema ("Ana criou o grupo…").
- Texto, fotos (reduzidas no navegador para até 1920 px) e vídeos (até 100 MB; na Vercel cada envio aceita ~4,5 MB).
- **Responder** (citação da mensagem; clicar leva até a original), **encaminhar** para até 5 conversas (marca "Encaminhada"), copiar e apagar a própria mensagem. Menu pela setinha, botão direito ou toque longo no celular.
- **Status no padrão WhatsApp**: ✓ enviada, ✓✓ cinza entregue a todos, ✓✓ azul lida por todos. Em **Dados da mensagem** o autor vê quem leu e quem recebeu, com horário.
- Online/offline e "visto por último", "digitando…", não lidas no menu, no título da aba e numa bolinha vermelha no ícone da aba (favicon).
- **Notificações do navegador** (botão "Ativar notificações" no chat) e um som curto quando chega mensagem nova com o painel aberto em outra aba ou seção. Clicar na notificação abre a conversa. Exige HTTPS (ou localhost).
- Conversas e seus arquivos são vistos só pelos participantes (`/api/chat/file` confere o acesso, inclusive em mensagens encaminhadas e na foto do grupo; a rota de mídia administrativa não entrega arquivos do chat).
- Atualização por consulta periódica (lista a cada 6 s, conversa aberta a cada 2,5 s). Coleções: `chats`, `messages` (entrega/leitura por pessoa em `dlv`/`rd`), `chat_presence`.

### Assistente Mara Rosa Leilões

O botão do emblema no canto do painel abre o assistente: perguntas prontas e perguntas livres sobre a plataforma.
- Responde com base no conhecimento da própria plataforma (`lib/assistant-brain.js` e `lib/assistant-knowledge.js`), sem API externa e sem enviar dados para fora.
- Considera a função de quem pergunta (ex.: explica que o Curral não acessa a Pista). Assuntos fora da plataforma recebem uma mensagem padrão que orienta o que ele sabe fazer.
- Para ensinar algo novo, acrescente um assunto em `INTENTS` (palavras-chave + resposta).

## Rotas

| Rota | Acesso | O que faz |
| --- | --- | --- |
| `/` | público | Leva ao login (ou ao painel, se já houver sessão) |
| `/catalogo` | público | Catálogo de lotes por leilão (`?leilao=<id>`) com filtros (sexo, categoria, qualidade, raça) |
| `/login` | público | Login por CPF + senha (equipe e clientes) |
| `/cadastro` | público | Cadastro de cliente (comprador); já entra e vai ao catálogo |
| `/painel` | logado | Fazenda, Desembarque, Lotes, Pista, Retirada e Admin, conforme a função (tema claro/escuro e cor de destaque no menu) |
| `/painel/relatorio` | TI e Administrativo | Relatório de pista de um leilão (`?auction=<id>`; visualizar / baixar PDF) |
| `/painel/vendas` | TI e Administrativo | Relatório de vendas com filtros (visualizar / baixar PDF) |
| `/api/admin/auctions` | equipe (criar/editar: TI e Administrativo) | Leilões; `POST` cria e finaliza o(s) em andamento; `PATCH /api/admin/auctions/:id` só edita (finalizado não muda mais) |
| `/api/admin/sales` | TI e Administrativo | Dados do relatório de vendas |
| `/api/admin/infra`, `/api/admin/logs` | só TI | Métricas, saúde e registro de eventos |
| `/api/admin/*` | logado | API do painel (fazendas, desembarques, lotes, pista, quantidade de lotes) |
| `/api/catalogo/status` | público | Status de cada lote na pista para o catálogo ao vivo (`?leilao=<id>`; só número e status) |
| `/api/health` | público | Verifica a conexão com o MongoDB |

## Fluxo do painel

1. **Fazenda** – cadastra a fazenda, o titular e o **Criador** (usuário do vendedor), que é **obrigatório**: toda fazenda tem um Criador, que pode ser trocado no cartão da fazenda mas nunca removido (`POST /api/admin/farms` e `PUT /api/admin/farms/:id/criador` exigem `criadorId` de um Criador ativo, conferido na transação). Fazendas antigas sem Criador, ou com o Criador desativado, ficam marcadas na lista e contam no número **Sem criador** do topo; os refugos delas ficam sem dono até definir. Um Criador com fazendas não pode ser desativado nem mudar de função (409) até trocar o Criador delas. O cadastro pode ser **editado** no cartão da fazenda (`PUT /api/admin/farms/:id`): a mudança vale para os leilões em andamento (se o nome mudar, desembarque, lotes e retiradas deles passam a usar o novo), e os **leilões finalizados continuam com o cadastro de quando foram finalizados** (nome antigo nos registros e uma cópia do cadastro das fazendas guardada no leilão, `farmsSnapshot`).
0. **Leilão** – no Desembarque, TI ou Administrativo cria o leilão (nome, data, quantidade de lotes). Todas as etapas abaixo são do leilão escolhido na barra do topo.
2. **Desembarque** – registra o gado que chegou de cada fazenda (sem número de lote), no leilão em andamento escolhido. A categoria (bezerros, garrotes, novilhas…) é calculada pelo sexo + idade.
3. **Lotes** – quadro de lotes do leilão (40 por padrão, ajustável no painel até 500; cada leilão começa do lote 1). Clique em um lote disponível, escolha a fazenda e marque os registros do desembarque dela. Só lotes vinculados aparecem no catálogo público. Para **mudar o número** de um lote, arraste-o no quadro para outro número (ou use "Mudar o número do lote" no detalhe, no celular): número livre = o lote vai para ele; número ocupado = os dois trocam. Só o número muda — fazenda, gado, pista, vídeo e retiradas continuam com cada lote (`POST /api/admin/lots/:id/move`; bloqueado em leilão finalizado).
4. **Pista** – durante o leilão, registra o resultado de cada lote (arrematado, defendido, não arrematado) com valor, comprador, prazo, proposta e valor pretendido. Prazos sugeridos: **À vista, 3, 7, 15 e 30 dias** (o campo aceita outro prazo digitado). Lotes de refugo não entram na pista.
   - **Vendedor e canal da venda**: ao salvar um lote como Arrematado, ele cai na **fila dos vendedores**. Cada vendedor (usuário Pista) vê a fila "Arrematados aguardando vendedor" (atualiza a cada 5 s, com valor, comprador e prazo) e, se foi ele que vendeu, clica no canal — **Canal · WhatsApp**, **Canal · YouTube** ou **Pessoal** — e o lote fica no nome dele (o nome vem do login). Vale o primeiro: lote já registrado por outro vendedor é recusado com o nome de quem registrou. Em **Meus arremates** ele vê o que registrou e o total, e pode trocar o canal.
   - **Escritório**: na aba Pista, TI e Administrativo trocam entre **Resultado dos lotes** e **Fila dos vendedores** (com a quantidade de lotes sem vendedor). Na fila, cada lote tem a lista de vendedores e os canais com **Salvar** para definir ou corrigir. Salvar o resultado do lote nunca apaga o vendedor e o canal já registrados; voltar o lote para outra situação limpa os dois. Guardado em `lots.pista.seller` (`{ id, name }`), `lots.pista.channel` e `lots.pista.sellerAt`; lista de vendedores em `GET /api/admin/sellers`.
5. **Retirada** – o comprador busca o gado arrematado (pode ser em várias viagens). Saldo do lote = cabeças do desembarque − retiradas; nunca fica negativo. Registra data/hora e o caminhão de saída.

O desembarque guarda também o caminhão que trouxe o gado (motorista, modelo e placa).

**GTA (Guia de Trânsito Animal)** – no Desembarque e na Retirada o **Nº da GTA é obrigatório** (4 a 30 caracteres: letras, números, espaço e `. - /`) e o **anexo é opcional** (PDF, JPG, PNG ou WEBP, até 10 MB). O anexo pode ser enviado, trocado ou removido depois, na lista do desembarque ou no histórico da retirada (`POST`/`DELETE /api/admin/entries/:id/gta` e `/api/admin/pickups/:id/gta`; arquivos `gta-<uuid>` no GridFS). A GTA do desembarque é vista pela equipe (TI, Administrativo e Curral); a da retirada, só por TI e Administrativo; o Criador nunca vê. Em leilão finalizado não muda mais.

6. **Vendas** – relatório de vendas dos leilões (filtros e PDF). 7. **Finalizar** – acontece ao criar o próximo leilão no Desembarque (confira antes Pista e Retirada): o leilão anterior vira só consulta.

**Relatório de vendas (PDF)** – em "Por comprador" e "Por fazenda vendedora" a coluna Lotes mostra os números dos lotes (com o dia, quando o relatório cobre mais de um leilão); "Por dia de leilão" é um gráfico de barras com o total vendido em cada dia.

**Caminhões** – placa, motorista e modelo sugerem o que já foi usado (`GET /api/admin/trucks`); escolher uma placa já usada completa o motorista e o modelo.

## Dados (MongoDB)

> **Transações:** as operações de leilão que mexem em vários documentos (finalizar, trocar/mudar número de lote, mudar a quantidade de lotes, vincular/desvincular, desembarque, resultado da pista e retiradas) rodam em **transação** do MongoDB. O **Atlas já é replica set** e suporta. Num MongoDB local *standalone* o sistema funciona, mas sem transação (avisa no log). Para ter o mesmo comportamento da produção no local, rode o MongoDB como replica set de um nó: `mongod --replSet rs0` (ou `replication: replSetName: rs0` no `mongod.cfg`) e, uma vez, `rs.initiate()` no `mongosh`.

Coleções: `auctions` (leilões), `farms`, `entries` (desembarque), `lots` (com o resultado da pista; número único por leilão), `settings` (marcas de migração), `logs` (registro de eventos, 90 dias), `users` (equipe e clientes), `pickups` (retiradas), `sessions`, `login_attempts`, `signup_attempts` e o bucket GridFS `media` (fotos e vídeos).

- O catálogo nunca recebe CPF, CNPJ, titular, comprador ou valores: só os dados do lote e o nome da fazenda (no lote de refugo, nem a fazenda nem o motivo).
- Fotos e vídeos ficam no próprio MongoDB (GridFS), não no disco do servidor. Anexos do desembarque são privados (só com login).
- Quem usava a versão antiga (arquivo `data/db.json`) pode importar os dados uma vez: `npm run importar-dados-locais`.
- Arquivos que ficaram no disco (`data/media`, `data/videos`) vão para o banco com: `npm run migrar-arquivos`.

> **Vercel:** cada requisição tem limite de ~4,5 MB. O vídeo do lote vai direto do navegador para o Vercel Blob
> (exige um Blob store conectado ao projeto: `BLOB_READ_WRITE_TOKEN`; sem ele, como no localhost, o vídeo vai para o MongoDB).
> Mídia do desembarque e do chat ainda passa pelo limite.
