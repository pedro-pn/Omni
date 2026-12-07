# App nativo do Omni (Android e iOS): planejamento

- **Data:** 07/12/2026
- **Situação:** proposta; tecnologia, recorte e distribuição escolhidos em 07/12/2026; falta a prova técnica (A0) e as decisões do §15
- **Decisão de arquitetura:** [ADR 0006](../adr/0006-app-nativo.md)
- **O que entra no app, função por função:** [`escopo.tsv`](escopo.tsv); etapas em [`etapas.tsv`](etapas.tsv) (o GitHub mostra os dois como tabela). O acompanhamento ao vivo fica numa página fora do repositório; estes arquivos são o registro.

## 1. Resumo

| Tema | Decisão |
|---|---|
| **App** | Nativo, em React Native com Expo: telas nativas do iOS e do Android num código só, em TypeScript, como o Omni. Ligações, notificações e compartilhamento têm partes em Swift e Kotlin. |
| **Para quem** | Só os colaboradores: menos de 100 pessoas, menos de 20 com iPhone, a maioria em celular pessoal, sem MDM. |
| **Distribuição** | Sem lojas. No iPhone, Ad Hoc pela conta Apple da empresa. No Android, APK verificado, baixado no próprio Omni (§7). |
| **Primeira versão (V1)** | Caixa, WhatsApp, Missões (Resumo, Interno/Gerencial, WhatsApp, Tarefas), Tarefas, sino, ligações e e-mail. Administração, Revisão semanal, Gestão e editor de imagem ficam no navegador. |
| **Escopo** | 97 funções levantadas: **70 entram na V1** (54 já existem no web e são refeitas em nativo, 16 são novas), **18 ficam para depois** e **9 ficam no navegador** ([`escopo.tsv`](escopo.tsv)). |
| **Prazo** | Cerca de 40 semanas (9 a 10 meses) para uma pessoa com Claude Code. O piloto começa por volta da semana 20, com caixa, WhatsApp e notificações. |
| **Custos fixos** | Apple Developer Program: US$ 99 por ano. Android Developer Console (conta de organização do Google, distribuição completa): US$ 25, uma vez. Build na nuvem: grátis até 15 builds por sistema por mês, ou US$ 19 por mês. Mac recomendado a partir das ligações. Aparelhos de teste. |

## 2. Por que um app nativo

| Limite do navegador e da PWA | No app |
|---|---|
| A ligação não toca com a tela bloqueada nem com o Omni fechado. A linha só fica viva enquanto há um `/api/eventos?receber=1` aberto (`manterLinha`, `apps/web/src/server/eventos.ts`) | CallKit (iOS) e Telecom (Android) com push de VoIP. O worker mantém a linha |
| O celular corta o microfone quando o Omni vai para o fundo ("Ativar áudio") | Áudio nativo, com a sessão de chamada do sistema |
| No iPhone, o push só funciona com o ícone na Tela de Início (`lib/tela-iphone.ts`) | Push nativo (APNs/FCM) |
| A sessão vence em 12 h (`SESSION_TTL_HOURS`) e o login Microsoft se repete | Credencial do aparelho que renova a sessão (§5) |
| Listas longas e conversas pesam no navegador do celular | Listas nativas (FlashList), gestos e animações nativos |
| Não recebe arquivo de outro app | Compartilhar de qualquer app para uma conversa ou missão |

## 3. Arquitetura

```
 Celular (app Omni, React Native)                 Servidor do Omni (o mesmo de hoje)
┌─────────────────────────────────────┐          ┌─────────────────────────────────────────┐
│ Telas nativas (Expo Router)         │          │ web                                     │
│ TanStack Query + banco local cifrado│── HTTPS ─▶  /api/app/v1/<ação>  (token Bearer)     │
│ Regras de packages/core             │  Bearer  │    └─ mesmas funções que o web chama:   │
│ Contrato tipado (packages/app-api)  │          │       withPerson (RLS), exigirModulo,   │
│                                     │◀── SSE ──┤       limites, erros para a tela        │
│ Módulos nativos (Swift + Kotlin)    │          │  /auth/app/*  (login, renovar, aparelho)│
│   Ligações: CallKit/Telecom + áudio │── WSS ──▶│  /omni/audio  (áudio das ligações)      │
│   Notificações: decifra e mostra    │◀ APNs/FCM┤ worker: push cifrado, VoIP, linha viva  │
│   Compartilhar: recebe arquivos     │          │ atualizações do app (assinadas)         │
└─────────────────────────────────────┘          └─────────────────────────────────────────┘
```

**Princípios:**

1. **Uma regra, duas portas.**
   - Hoje cada tela chama uma *server function* (`apps/web/src/lib/*-fns.ts`; são 286).
   - A lógica de cada função usada pelo app passa a uma função comum (`apps/web/src/server/acoes/`). A server function do web e a API do app chamam essa mesma função.
   - Não há segunda implementação de regra nem de permissão.
2. **Contrato compartilhado e versionado.**
   - `packages/app-api` traz os esquemas Zod (entrada e saída) de cada ação que o app usa. O servidor valida e o app tem os tipos.
   - Mudança é só acréscimo: campo novo é opcional e ação nova não quebra a antiga.
   - O app informa a versão dele. A `/api/saude` publica a versão mínima aceita, e o app abaixo dela pede para atualizar.
3. **Regras puras num lugar só.**
   - O app usa `packages/core` como o web: calendário útil, parsers e recorrência das tarefas, `telefoneCanonico`, etapas da missão.
   - As regras puras de `apps/web/src/lib` que o app precisa vão para `packages/core`, com os testes: `caixa-unica.ts`, `nomes-whatsapp.ts`, `mencoes-escrever.ts`, `anexos.ts`, `arquivo-grande.ts`, `rascunhos.ts`, `presenca.ts`, `status.ts`, `fim-da-ligacao.ts`, `tom-de-chamada.ts`.
4. **Mesma identidade visual.**
   - Os tokens de `identidade-visual/design-system/tokens.json` viram o tema do app: cores claro/escuro, tipografia, raios e espaços.
   - Os logos vêm só dos arquivos de `apps/web/public/marca/`, nunca recriados com fonte.
   - Na carga, o símbolo `filtrovali-simbolo-carregando`, como o `<Carregando />`.
   - Confirmar e avisar com o diálogo do Omni.
   - Textos em português, frases curtas, verbos nos botões.
5. **O app guarda só o necessário, sem segredo fora do cofre** (§6).

**Tecnologia:**

| Para quê | Escolha |
|---|---|
| Base | Expo, no SDK estável do momento (hoje o 58, com a New Architecture); TypeScript estrito; workspace `apps/mobile` no monorepo |
| Navegação e telas | Expo Router; FlashList para listas longas (conversas, mensagens, tarefas); Reanimated e Gesture Handler (deslizar para arquivar/ler, como no web) |
| Dados | TanStack Query (o mesmo do web), com cache em banco local; `expo-sqlite` cifrado (SQLCipher) para conversas, histórico do WhatsApp e rascunhos |
| Tempo real | SSE de `/api/eventos` com token (o React Native não tem `EventSource`: biblioteca ou módulo leve); reconecta ao voltar do fundo |
| Segredos | `expo-secure-store` (Keychain/Keystore, só neste aparelho, sem backup) |
| Mídia | `expo-image` (fotos com o token e cache), `expo-video`, `expo-audio` (gravar e ouvir voz, 1,5×/2×), `expo-image-picker`, `expo-document-picker`, `expo-sharing` |
| Corpo do e-mail | Visualizador HTML isolado (WebView sem acesso ao app, só para o corpo, com a mesma limpeza e o mesmo proxy de imagens do web) |
| Notificações | `expo-notifications` para os tokens; extensão de notificação própria no iOS e serviço próprio no Android para decifrar (§9) |
| Ligações | Módulo próprio (Swift + Kotlin): CallKit/PushKit, Core-Telecom e áudio. O `react-native-callkeep` está sem manutenção ativa, e o crítico não depende dele (§8) |
| Atualização | `expo-updates` com servidor próprio e assinatura (a assinatura no serviço da Expo só existe nos planos pagos maiores) |
| Build | EAS Build na nuvem: compila e assina o iOS sem Mac |

## 4. API do app (servidor)

- **Ações:** `POST /api/app/v1/<ação>` com JSON. A ação tem o nome da função e o esquema de `packages/app-api`.
- **Arquivos:** as rotas que já existem (mídia do WhatsApp, fotos, anexos, upload em partes de até 500 MB, PDFs) passam a aceitar o token. Os registros continuam iguais (`arquivo.baixado`).
- **Identificação:** `Authorization: Bearer <sessão>`. É a mesma sessão de hoje (12 h, só o SHA-256 no banco), sem cookie.
  - `personIdFromRequest` aceita o token nas rotas do app.
  - O termo de uso continua barrando quem não aceitou a versão atual.
- **CSRF:** pedido com token e sem cookie não sofre CSRF. A rota entra em `DE_SERVIDOR` (`server/csrf.ts`).
- **Limites e erros:**
  - os mesmos nomes de `LIMITES_FUNCOES`, com o limite por pessoa e por aparelho;
  - só `ErroParaTela` e mensagens de validação chegam ao app;
  - o resto vira mensagem genérica e entra em `system_errors`.
- **Documentação e testes:**
  - rotas novas em `server/rotas-publicas.ts` (o teste cobra) e em `docs/producao/rotas-publicas.md`;
  - o contrato do app publicado em `apps/web/public/openapi.json`, como o da `/api/v1`;
  - cada ação tem teste de permissão (RLS) como as do web.
- **Tamanho:** a V1 usa cerca de 120 das 286 funções. A API cresce por etapa, só com o que a etapa usa.

## 5. Login, sessão e aparelho

**Conta Microsoft:**
1. O app gera um verificador (PKCE) e abre no navegador do sistema `https://<APP_ORIGIN>/auth/microsoft?app=<desafio>`. Isso usa `ASWebAuthenticationSession` no iOS e Custom Tabs no Android, pelo `expo-web-browser`. Valem o MFA do Acesso Condicional, o Authenticator e a passkey.
2. O redirect URI do Entra não muda (`/auth/callback`). O callback reconhece o fluxo do app e cria um código de uso único: 60 s, só o SHA-256 no banco, ligado ao desafio.
3. O callback devolve ao app pelo esquema `omni://` ou por Universal/App Link.
4. O app troca o código e o verificador em `POST /auth/app/troca` e recebe duas coisas:
   - a **credencial do aparelho**, guardada no Keychain/Keystore;
   - uma sessão de 12 h.

**Conta interna:** usuário e senha numa tela nativa (`POST /auth/app/interno`). Valem as mesmas regras do `/auth/interno`: 5 erros bloqueiam por 15 min, com os mesmos limites por IP. Criar a senha e recuperar continuam no navegador, pelo link.

**Renovação:**
- O app chama `POST /auth/app/renovar` ao abrir e antes de a sessão vencer.
- A credencial é **rotativa**. Uma credencial já trocada que reapareça revoga o aparelho, porque indica cópia.

**Validade (decisão no §15):**
- **Recomendado para conta Microsoft:** vale enquanto o Entra confirmar a conta, com teto de 90 dias.
  - O login passa a pedir `offline_access`, e o refresh token do Entra fica cifrado no banco, como em `prisma_credentials`. Cada renovação o usa.
  - Conta bloqueada ou Acesso Condicional pedindo login de novo tiram o aparelho.
  - Hoje o job `entra-pessoas` só olha a atribuição ao app, de hora em hora.
- **Conta interna:** 30 dias sem uso derrubam a credencial.

**Revogação:**
- sair do Omni;
- pessoa desativada (Administração ou Entra);
- "Gerar link de senha";
- Meu perfil → **Aparelhos**;
- Administração → Pessoas → aparelhos.

**Banco:** migration nova com `app_devices`, uma linha por instalação.
- Campos:
  - pessoa, plataforma, modelo, versão do sistema e do app;
  - hash da credencial atual e da anterior;
  - refresh token do Entra cifrado;
  - tokens de push e de VoIP, com a chave pública de push;
  - parte do servidor na chave local (§6);
  - "receber ligações", "não perturbe";
  - criado, último uso, revogado.
- Regras:
  - RLS e teste em `rls.test.ts`;
  - funções `app.*` com `GRANT` explícito;
  - entra em `app.meus_dados()` e em `app.aplicar_retencao`: sai 30 dias depois de revogado.

## 6. Celular pessoal, sem MDM

- **Uso voluntário.** Quem não quiser instalar continua no navegador. Nenhuma função exige o app.
- **O que o app pede, e quando:**
  - notificações;
  - microfone (voz e ligações);
  - câmera e fotos só quando a pessoa escolhe enviar;
  - localização só ao enviar uma localização;
  - ligações (Telecom, no Android).
- **O que o app nunca pede:**
  - os contatos do celular (a agenda do WhatsApp vem do servidor);
  - localização em segundo plano;
  - a lista de apps;
  - dados do aparelho além de modelo, sistema e versão.
- **O que fica no aparelho:**
  - o banco local cifrado (conversas recentes, histórico do WhatsApp, rascunhos);
  - o cache das fotos e dos anexos abertos;
  - as chaves no Keychain/Keystore, sem backup.
  - Sair do Omni apaga tudo.
- **Chave dividida.** A chave do banco local junta um segredo guardado no aparelho e uma parte que o servidor entrega a cada renovação.
  - Aparelho desconectado (saída da empresa, celular perdido, pessoa desativada) não recebe mais a parte do servidor.
  - Os dados do Omni ficam ilegíveis, mesmo sem rede, e são apagados quando o app abrir.
  - O app só apaga o que é do Omni, nunca o resto do celular.
- **Fora do horário:**
  - "Não perturbe" por pessoa, com o horário útil do `BusinessCalendar` como sugestão;
  - ligações no celular só com "Receber ligações no celular" ligado;
  - a pessoa escolhe se a notificação mostra o conteúdo com a tela bloqueada.
- **Termo de uso:** nova versão (`TERMOS.versao`) explicando:
  - o app em celular pessoal;
  - o que ele guarda;
  - o que a empresa pode apagar (só os dados do Omni);
  - as notificações e as ligações.
- **Pedir ao RH e ao jurídico** a avaliação do uso de celular pessoal e dos avisos fora da jornada.

## 7. Distribuição privada

**iPhone (Ad Hoc, até 100 iPhones por ano; previstos menos de 20):**
1. **Conta:** Apple Developer Program da Filtrovali como organização (D-U-N-S, US$ 99 por ano).
2. **Cadastro:** na página **Instalar o app** do Omni, a pessoa abre no iPhone o link de cadastro (`eas device:create`). Ele instala um perfil que só informa à conta da empresa o identificador do aparelho (UDID).
3. **Build:** o CI gera um build novo com o aparelho incluído.
4. **Instalação:** a pessoa instala pelo link e liga o **Modo de Desenvolvedor** (Ajustes › Privacidade e Segurança), exigido pelo iOS 16+ para apps Ad Hoc. O iPhone reinicia.
5. **Atualização:** as telas se atualizam sozinhas. Só uma mudança nativa pede reinstalar pelo link. Uma vez por ano, a autorização vence: build novo e reinstalar.

Um aparelho removido só libera a vaga na renovação anual.

**Piloto no iPhone:** o TestFlight interno dispensa o cadastro e o Modo de Desenvolvedor (até 100 pessoas, cada versão vale 90 dias). A licença da Apple trata o TestFlight como teste, então ele fica só para o piloto.

**Android (sem a Play Store):**
1. **Conta:** Android Developer Console, a conta do Google para quem distribui só fora da Play Store, com **distribuição completa** (US$ 25, D-U-N-S, site confirmado no Google Search Console). Ela verifica a empresa e registra o pacote e a chave de assinatura. A distribuição limitada, grátis, só alcança 50 aparelhos. A verificação vale no Brasil desde 30/09/2026 para instalações pelas lojas participantes; o APK instalado direto ainda não é conferido, e a regra chega a todos os aparelhos em 2027. Registrar desde o início evita que o app pare de instalar quando ela chegar ao APK. O app não é publicado na Play Store.
2. **Download:** APK assinado na página **Instalar o app** do Omni, só com login, com QR code.
3. **Instalação:** a pessoa permite uma vez que o navegador instale apps.
4. **Atualização:** as telas pelo servidor de atualização. Para um binário novo, o app avisa, baixa e pede para instalar.
5. **Ressalva:** celular sem os serviços do Google (Huawei recente) não recebe o push do FCM. Fica no navegador ou sem notificação.

**Build e chaves:**
- EAS Build na nuvem: compila e assina sem Mac.
- As chaves de assinatura ficam no EAS (com 2FA) ou só conosco, nos segredos do GitHub (decisão no §15).
- Nada disso vai para o repositório, que é público. O workflow de build roda só na `master` e nas tags, num ambiente protegido.

**Atualizações das telas:**
- Servidor próprio no Omni: manifesto por rota e arquivos estáticos pelo Caddy.
- Cada pacote é assinado com uma chave guardada fora do repositório, e o app só aceita pacote assinado.
- A `runtimeVersion` liga o pacote de telas à versão nativa.

## 8. Ligações nativas

**Hoje:**
- A tela abre o microfone, e o worklet converte para 16 kHz.
- O áudio vai por WebSocket em `/omni/audio?ticket=…`: PCM em quadros de 1920 bytes (60 ms), mais o estado em JSON.
- O ticket vale 30 s, para um uso só.
- A sessão de controle se renova a cada 5 s; sem renovação por 20 s, a linha cai.

**Ligação recebida:**
1. O serviço de voz manda o evento novo **`oferta`** para `/api/chamadas/eventos`. Hoje só vão início e fim.
2. O worker manda o push de VoIP: PushKit no iOS, FCM de alta prioridade só com dados no Android. O nome de quem liga vai cifrado.
3. **iOS:** o módulo informa o CallKit **na hora**, antes de qualquer rede. Se não fizer isso, o iOS encerra o app e pode parar de entregar. **Android:** Core-Telecom (modo próprio), com a notificação de chamada em tela cheia.
4. **Atender:**
   - o módulo renova a sessão se precisar;
   - pede o ticket;
   - abre o WebSocket com o mesmo protocolo do worklet;
   - usa a sessão de áudio de chamada do sistema (`.voiceChat` / `MODE_IN_COMMUNICATION`, cancelamento de eco do sistema);
   - manda `answer`.
5. Recusar ou encerrar pela tela do sistema manda `reject` ou `hangup`. Se quem ligou desistir, um push `cancelada` fecha a tela.

**Ligação feita pelo app:** o mesmo módulo, registrada como ligação de saída no CallKit/Telecom. Ela continua com a tela bloqueada, e o tom de chamada (425 Hz, 1 s ligado e 4 s desligado) é nativo.

**Servidor:**
- A "linha sempre pronta" sai da memória do web (`linhasVivas`) e vai para o worker: um job mantém a linha de quem tem aparelho com "Receber ligações no celular".
- A prova técnica mede quanto isso pesa no serviço de voz e na Evolution.

**Dois lugares ao mesmo tempo:** computador e celular tocam juntos, e quem atender primeiro fica com a linha.

**Gravação:** continua a confirmação do aviso **em cada ligação**. Quem atende pela tela bloqueada começa **sem gravar** e liga a gravação na tela da ligação, pelo comando `record`, que já existe.

**Android:**
- `MANAGE_OWN_CALLS`, `RECORD_AUDIO`, `POST_NOTIFICATIONS` e `USE_FULL_SCREEN_INTENT`;
- serviço em primeiro plano `phoneCall`/`microphone`.

Fora da Play Store não há declaração a preencher, mas o usuário pode precisar liberar a tela cheia nas configurações. O app confere e explica.

## 9. Notificações nativas

- **Mesmo funil do worker.** `enviarPush` (`apps/worker/src/push/enviar.ts`) já filtra por preferência, módulo e tipo. Ele ganha os enviadores **APNs** (HTTP/2, chave `.p8`) e **FCM HTTP v1** ao lado do Web Push.
- **Conteúdo cifrado, como promete a ROPA:**
  - o app gera o par de chaves do Web Push (P-256 + segredo) e registra a parte pública;
  - o worker cifra como já faz (RFC 8291, `aes128gcm`, biblioteca `web-push`);
  - Apple e Google só veem "Omni: nova notificação";
  - quem decifra é a extensão de notificação do iOS e o serviço próprio do Android. A Notifee foi arquivada; o serviço próprio é simples.
- **"Não perturbe":** o worker respeita o horário e "receber ligações" de cada aparelho.
- **Tocar abre o lugar certo:** a missão, a conversa, a tarefa ou o e-mail, com a mesma regra do `sw.js` (só caminhos do Omni).
- **Agrupamento:** por conversa, pela `tag`.
- **App aberto:** com o app em primeiro plano, a notificação do sistema sai sem som, e o app toca o dele.
- **Sons:**
  - um script renderiza em arquivo cada som de `SITUACOES` (`lib/som.ts`), e o app empacota os arquivos;
  - no iOS, o nome do som vai na carga;
  - no Android, um canal por situação e som (o som fica preso ao canal).

## 10. Segurança e LGPD

- **Credencial e tokens:** só no Keychain/Keystore, nunca em `AsyncStorage`. O token de sessão fica só na memória e no cofre.
- **Banco local:** cifrado, com a chave dividida (§6). O cache de mídia é apagado ao sair.
- **Mesmas regras do web, sem exceção:** API pelas mesmas funções, RLS, `exigirModulo`, limites, termo de uso, registros de download e de envio para fora (alertas de risco).
- **Links que o app abre:** só caminhos do Omni. Endereço de fora vai para o navegador do sistema.
- **Corpo do e-mail:** visualizador isolado, sem ponte com o app, com a mesma política do quadro do web.
- **LGPD:**
  - **ROPA:**
    - notificações nativas por APNs/FCM, cifradas;
    - dados do aparelho (modelo, sistema, tokens, identificador do iPhone na conta Apple);
    - prazo de 30 dias depois de revogado.
  - **RIPD:** atualizado para o celular pessoal.
  - **Baixar meus dados:** passa a incluir os aparelhos.
- **Repositório público:**
  - nada de chave de assinatura, `.p8`, `google-services.json` ou chave de atualização no git;
  - variáveis novas do worker e do web entram em `docs/variaveis.md` (o teste cobra).

## 11. Etapas

Tamanho: P ≈ 1–2 semanas · M ≈ 3–4 · G ≈ 5–8 (uma pessoa com Claude Code; a régua do PLANEJAMENTO §8). As funções de cada etapa estão em [`escopo.tsv`](escopo.tsv), na coluna `etapa`.

| Etapa | O que entrega | Tamanho | Semanas | Pronta quando |
|---|---|---|---|---|
| **A0 Prova técnica** | App Expo mínimo com: login Microsoft pelo navegador do sistema; uma ação da API com token; SSE; push cifrado nos dois sistemas; CallKit com áudio nativo no `/omni/audio` com o iPhone bloqueado; instalação Ad Hoc num iPhone pessoal e APK verificado num Android. Contas Apple e Google pedidas (o D-U-N-S leva semanas) | P | 1–2 | A ADR 0006 sai de "proposta" |
| **A1 API e servidor** | `/api/app/v1` e `packages/app-api`; funções comuns das etapas A2–A3; `/auth/app/*` e `app_devices`; Aparelhos em Meu perfil e na Administração; push APNs/FCM no worker; servidor de atualização assinado; versão mínima | G | 3–8 | Testes de permissão de cada ação verdes; push cifrado chega aos dois sistemas |
| **A2 Base do app** | Navegação, tema e componentes da identidade visual; login e termo; banco local cifrado e chave dividida; tempo real; sino; notificações e sons; links; módulos liberados; erros no registro do Omni; página **Instalar o app** | M | 9–12 | O app abre, entra, recebe aviso e abre o lugar certo |
| **A3 Caixa e WhatsApp** | Caixa (Tudo e filtros); conversas e grupos; mensagens, mídia até 500 MB, voz, reações, menções, presença, recibos; histórico no aparelho; rascunhos | G | 13–20 | **Piloto** começa: o grupo piloto usa o WhatsApp pelo app no dia a dia |
| **A4 Missões e Tarefas** | Missões (lista, Resumo, Interno/Gerencial com arquivos e IA, grupo, tarefas da missão); Tarefas (captura rápida, listas, repetição, comentários, subtarefas, anexos, lembretes) | G | 21–26 | Líder de projetos acompanha uma missão só pelo app por uma semana |
| **A5 E-mail** | Caixa pessoal, leitura isolada, responder e novo com anexos, lido/excluir, e-mail na conversa | M | 27–30 | Primeira versão para todos pode sair aqui, sem as ligações (§15) |
| **A6 Ligações** | Oferta e push de VoIP; CallKit/PushKit e Core-Telecom; áudio nativo; ligação feita; linha mantida pelo worker; gravação; histórico e resumo | G | 31–37 | Atender com a tela bloqueada nos dois sistemas; 10 ligações seguidas sem queda, em Wi-Fi e 4G |
| **A7 Compartilhar e acabamento** | Compartilhar de outro app; bloqueio com Face ID/digital; contador no ícone; acessibilidade; medir e ajustar o desempenho | M | 38–40 | Foto da galeria chega ao grupo da missão em 3 toques |
| **A8 Distribuição** | Contas (desde a A0), guia de instalação, cadastro dos iPhones, piloto e liberação para todos | Contínuo | 1–40 | Todos que quiserem com o app instalado |

A ordem de A5 e A6 pode trocar se as ligações forem mais urgentes que o e-mail (§15).

## 12. Estrutura no repositório

```
apps/mobile/                  workspace novo (Expo)
  app/                        telas (Expo Router)
  src/                        componentes, tema, dados (consultas, banco local), tempo real
  modules/omni-ligacoes/      Swift + Kotlin: CallKit/PushKit, Core-Telecom, áudio
  modules/omni-notificacoes/  extensão do iOS e serviço do Android que decifram
  modules/omni-compartilhar/  extensão de compartilhamento e ACTION_SEND
packages/app-api/             contrato: esquemas Zod e tipos de cada ação do app
packages/core/                + regras puras que hoje estão em apps/web/src/lib
apps/web/src/server/acoes/    funções comuns ao web e à API do app
apps/web/src/routes/api/app/  /api/app/v1 e o servidor de atualização
apps/web/src/routes/auth/app/ troca, renovar, interno
apps/worker/src/push/         + apns.ts, fcm.ts
apps/worker/src/chamadas/     + linhas.ts (linha mantida para quem tem o app)
packages/db/migrations/       + NNNN_app_aparelhos.sql
docs/app-nativo/              este plano, escopo.tsv, etapas.tsv, instalar.md, testes.md
```

- **Identificadores:** `br.com.filtrovali.omni` (produção) e `br.com.filtrovali.omni.staging` (staging), instaláveis lado a lado.
- **Aparelhos:** proposta de piso iOS 16 e Android 8 (API 26, por causa do Core-Telecom). O piso real vem do levantamento dos celulares da equipe.
- **Equipamento:**
  - Mac com Xcode a partir da A6, para depurar CallKit e áudio (o build não precisa dele);
  - pelo menos um iPhone e dois Android, sendo um Samsung (a economia de bateria de cada fabricante muda a entrega do push).

## 13. Testes

- **Servidor:** cada ação da API com teste de permissão no Postgres real, como as do web. `npm test` e `npm run e2e` seguem valendo para o web.
- **Regras:** as que vão para `packages/core` levam os testes que já têm.
- **App:** testes de componente (Jest + Testing Library) e fluxos Maestro no emulador Android, no CI em Linux.
- **iOS:** build pelo EAS na `master` e nas tags.
- **Aparelho real** (`docs/app-nativo/testes.md`, a cada versão nativa):
  - push com o app fechado;
  - atender bloqueado, recusar, quem ligou desistiu;
  - 10 minutos de ligação no fundo;
  - trocar Wi-Fi por 4G;
  - aparelho desconectado apagando os dados;
  - atualização das telas.

## 14. Riscos

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Escopo grande para uma pessoa (40 semanas) | Alta | Alto | Recorte fechado em `escopo.tsv`; "Depois" explícito; piloto na semana 20 com o que mais se usa |
| O web muda toda semana e o app fica para trás | Certa | Médio | Uma regra, duas portas (§3); cada função nova entra em `escopo.tsv` dizendo se vai para o app; contrato só cresce |
| Modo de Desenvolvedor e cadastro do iPhone afastarem quem usa iPhone | Média | Médio | Guia com imagens na página **Instalar o app**; TestFlight interno no piloto |
| Dado da empresa em celular pessoal sem MDM | Certa | Alto | Banco cifrado, chave dividida, apagar ao desconectar, guardar pouco (§6) |
| Push de VoIP sem chamada no CallKit faz o iOS parar de entregar | Baixa | Alto | O módulo informa o CallKit antes de qualquer rede; push de cancelamento |
| Linha mantida o dia todo pesa no serviço de voz e na Evolution | Média | Médio | Medir na A0; só para quem liga "Receber ligações no celular" |
| Economia de bateria dos fabricantes Android | Média | Médio | FCM de alta prioridade, teste em Samsung e Xiaomi, orientação na instalação |
| Bibliotecas do React Native sem manutenção | Média | Médio | O crítico (ligações, notificações) em módulo próprio; o resto, só bibliotecas do Expo ou muito usadas |
| A Apple mudar o Ad Hoc ou o Modo de Desenvolvedor | Baixa | Alto | TestFlight interno como ponte; reavaliar o Enterprise se a equipe passar de 100 |
| Sem Mac na A6 | Média | Médio | Decidir até a A5 (§15) |
| Banimento do número pela Meta | Média | Alto | Não muda com o app (ADR 0004) |

## 15. Decisões pendentes

| # | Decisão | Opções | Recomendação | Até |
|---|---|---|---|---|
| 1 | Validade da sessão no celular | Enquanto o Entra confirmar, com teto de 90 dias; ou 30 dias fixos | Enquanto o Entra confirmar, com teto de 90 dias | A1 |
| 2 | Contas Apple e Google e o D-U-N-S | Quem pede e quem guarda o acesso | — | A0 |
| 3 | Chaves de assinatura | No EAS (com 2FA) ou só nos segredos do GitHub | No EAS: menos trabalho | A1 |
| 4 | Ordem das etapas e primeira versão para todos | E-mail (A5) antes das ligações (A6) ou o contrário; liberar na semana ~30 ou ~37 | — | — |
| 5 | Uso de celular pessoal e avisos fora da jornada | RH e jurídico avaliam; "Não perturbe" padrão | — | A2 |
| 6 | Gravação ao atender bloqueado | Começar sem gravar e ligar na tela da ligação | Começar sem gravar | A6 |
| 7 | Mac para a A6 | Comprar um Mac mini ou alugar Mac na nuvem | — | A5 |
| 8 | Piso de aparelhos | Levantar os celulares da equipe | Proposta: iOS 16 e Android 8 | A0 |

## 16. Fontes (consultadas em 07/12/2026)

- **Expo:** [SDK 58](https://expo.dev/changelog/sdk-58) · [distribuição interna (Ad Hoc)](https://docs.expo.dev/build/internal-distribution/) · [Modo de Desenvolvedor no iOS](https://docs.expo.dev/guides/ios-developer-mode/) · [preços do EAS](https://expo.dev/pricing) · [assinatura das atualizações](https://docs.expo.dev/eas-update/code-signing/) · [protocolo de atualização](https://docs.expo.dev/technical-specs/expo-updates-1/)
- **Apple:** [cadastro de aparelhos e limite de 100](https://developer.apple.com/help/account/devices/devices-overview) · [Enterprise Program](https://developer.apple.com/programs/enterprise/enroll/) · [mudanças do iOS no Brasil (06/2026)](https://www.apple.com/newsroom/2026/06/apple-announces-changes-to-ios-in-brazil/)
- **Google:** [verificação de desenvolvedor do Android](https://developer.android.com/developer-verification/guides) · [distribuição completa](https://developer.android.com/developer-verification/guides/full-distribution) · [perguntas frequentes](https://developer.android.com/developer-verification/guides/faq)
- **Bibliotecas:** [alternativas ao react-native-callkeep em 2026](https://swmansion.com/blog/react-native-callkeep-alternative-2026/) · [MSAL no iOS: navegador do sistema](https://learn.microsoft.com/entra/msal/objc/customize-webviews)
