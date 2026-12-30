/**
 * Sobre o Omni (09/12/2026): a versão que está no ar e o que ela trouxe — funções novas e correções —,
 * com as versões anteriores embaixo. A versão é a data em que entrou no ar (AAAA.MM.DD); o que entra
 * no mesmo dia vai na mesma versão.
 *
 * Toda correção ou função nova entra aqui no mesmo PR, na versão do dia (a primeira da lista; se ainda
 * não existe, crie no começo). Frases curtas, para quem usa o Omni: o que mudou para a pessoa, sem
 * termos técnicos nem nomes de arquivos.
 */
export type Versao = {
  /** AAAA.MM.DD (a data em que entrou no ar). */
  numero: string;
  novidades: string[];
  correcoes: string[];
};

export const VERSOES: Versao[] = [
  {
    numero: "2026.12.30",
    novidades: [
      "Gatilhos do WhatsApp: cada gatilho agora aceita até 100 conversas (antes, 30).",
      "E-mail: os anexos agora podem somar até 25 MB por e-mail (antes, 3 MB).",
    ],
    correcoes: [
      "WhatsApp: quando alguém adiciona você a um grupo, ele aparece na hora nas Conversas, com quem adicionou, e avisa no celular. Antes, o grupo só aparecia quando alguém escrevia nele.",
    ],
  },
  {
    numero: "2026.12.28",
    novidades: [
      "Entrar: o botão da Microsoft agora tem o símbolo e o visual da Microsoft, como no Precifica.",
      "Gatilhos do WhatsApp: agora também chamam o seu robô do OpenBot, além do Grok Bot. Fica no menu do perfil, em API e automações.",
    ],
    correcoes: [
      "Administração: marcar um perfil de alguém mais abaixo na lista de Pessoas deixava a tela toda verde. Corrigido.",
      "WhatsApp: a mensagem de voz encaminhada pelo Omni podia não aparecer no celular nem no WhatsApp Web de quem recebia. Agora ela sai como mensagem de voz, igual à gravada na hora.",
    ],
  },
  {
    numero: "2026.12.23",
    novidades: [
      "WhatsApp: clique com o botão direito numa conversa para bloquear o contato ou apagar a conversa. Também estão nos dados da conversa.",
      "Apagar conversa tira as mensagens do Omni e do seu WhatsApp, em todos os seus aparelhos. A conversa só volta se chegar mensagem nova. Dos grupos, saia pelos dados do grupo.",
      "Gatilhos do WhatsApp: escolha as conversas e os grupos em que uma mensagem nova chama o seu robô do Grok Bot, sem ele precisar conferir de tempos em tempos. Fica no menu do perfil, em API e automações.",
    ],
    correcoes: [
      "Missões: RDOs, etapas e registros da Qualidade do filtroAPP estavam demorando até 30 minutos para aparecer no Omni. Agora voltam a chegar em poucos minutos.",
      "WhatsApp: a foto ou o vídeo de um status ou de uma conversa podia não abrir quando a conexão caía no meio. Agora o Omni tenta de novo sozinho.",
      "WhatsApp: o grupo renomeado no celular ou no WhatsApp Web continuava com o nome antigo no Omni. Agora o nome acompanha, e o grupo passa sozinho para a missão do número novo; o que você ligou à mão continua ligado.",
      "WhatsApp: a mensagem que chegava com a conversa aberta às vezes só aparecia depois de trocar de conversa e voltar. Agora aparece na hora, também depois de uma queda de conexão ou de o computador dormir.",
      "WhatsApp: bloquear um contato dava sempre \"O WhatsApp não aceitou agora. Tente de novo.\". Agora bloqueia e desbloqueia, e o Omni reconhece também quem você bloqueou pelo celular.",
      "WhatsApp: mensagens temporárias vencidas podiam continuar no Omni quando uma delas era um arquivo enviado por ele. Agora somem no prazo.",
      "WhatsApp: postar um status com muitos contatos na agenda podia derrubar a conexão de todos os números e as ligações em andamento por alguns instantes, e o status podia não chegar a todos. Corrigido.",
    ],
  },
  {
    numero: "2026.12.22",
    novidades: [
      "A formatação aparece na própria caixa enquanto você escreve: *negrito*, _itálico_, ~riscado~, `código`, citações e títulos já ficam como vão sair, antes de enviar. As marcas continuam lá, em cinza claro, para você apagar ou ajustar.",
      "E-mail: barra de formatação ao escrever, com fonte, tamanho, cores, realce, alinhamento, listas, recuo, espaçamento, títulos, links, emojis e tabelas (mesclar células, cor, bordas, largura das colunas).",
      "E-mail: as imagens anexadas aparecem em miniatura; toque para ver grande. Dá para pôr a imagem no meio do texto pelo botão da barra ou colando, e mudar o tamanho dela.",
      "E-mail: o rascunho se salva sozinho neste aparelho, com a formatação, as imagens e os anexos. Ele aparece no alto da lista, em Tudo e em E-mail, até você enviar ou descartar.",
    ],
    correcoes: [
      "Tudo: o grupo do WhatsApp de uma missão já encerrada não aparecia em lugar nenhum da lista. Agora ele aparece como conversa, com as mensagens novas; tocar na notificação dele também abre a conversa.",
      "E-mail: trocar de aba, recarregar ou voltar para a lista enquanto escrevia perdia o e-mail. Agora ele fica nos rascunhos.",
      "E-mail: a sua assinatura aparece dentro da mensagem, logo abaixo do texto, enquanto você escreve.",
      "E-mail: o símbolo que gira enquanto a assinatura carrega ficava torto e, no tema escuro, com o F invisível na folha branca.",
    ],
  },
  {
    numero: "2026.12.21",
    novidades: [],
    correcoes: [
      "O Omni pedia para entrar de novo 12 horas depois do login. Agora você continua conectado por 30 dias em cada aparelho, a não ser que toque em Sair.",
    ],
  },
  {
    numero: "2026.12.18",
    novidades: [
      "WhatsApp: figurinhas com som. As que chegam mostram um alto-falante; toque nele para ouvir (o som toca três vezes e para).",
      "Figurinhas: a pasta \"Com som\" junta as suas figurinhas com som, que continuam também em Todas. Crie uma de um vídeo (a animação e o som dele) ou de uma imagem com um som gravado na hora ou escolhido, até 30 segundos.",
      "Figurinhas: guarde uma figurinha com som recebida pelo menu dela, ou adicione som numa das suas pelo menu (⋮). As favoritas com som do celular chegam com o som.",
      "Ao digitar uma palavra que tem emoji (como \"obrigado\", \"kkk\" ou \"bom dia\"), aparece um balão com sugestões: toque para trocar a palavra pelo emoji (Tab pega o primeiro), ou escreva \":\" e o começo do nome para pesquisar.",
    ],
    correcoes: [
      "Ligações: a ligação que tocava no Omni e foi atendida no celular (ou em outro aparelho) virava chamada perdida, com aviso. Agora o Omni para de tocar quando você atende lá, não avisa e mostra \"Atendida em outro aparelho\".",
    ],
  },
  {
    numero: "2026.12.17",
    novidades: [
      "WhatsApp: nos grupos, toque no nome ou na foto de quem escreveu para ver os dados da pessoa ao lado: foto, telefone, recado, Conversar e Adicionar contato.",
      "Ao passar o mouse na foto e no nome no alto da conversa, da missão ou do contato, eles acendem e uma seta aparece: um toque ali abre os dados.",
    ],
    correcoes: [
      "Enviar uma mensagem enquanto o Omni é atualizado mostrava uma tela cheia de código em vermelho. Agora aparece \"O Omni está sendo atualizado. Tente de novo em instantes\", e o texto volta para a caixa. Vale para todas as ações do Omni.",
      "Sem internet, o aviso agora diz que o Omni está sem conexão, em português.",
      "WhatsApp: ao criar uma enquete, o botão Adicionar opção deixa claro que dá para ter mais de duas opções (até 12, o limite do WhatsApp).",
      "WhatsApp: grupos e contatos que ficaram muito tempo sem mensagem nova apareciam sem foto. Agora o Omni busca a foto atual no WhatsApp.",
    ],
  },
  {
    numero: "2026.12.16",
    novidades: [
      "WhatsApp: agora dá para enviar arquivos de até 2 GB, o limite do próprio WhatsApp (antes, 500 MB). Acima de 16 MB, saem como documento, sem perder qualidade.",
      "E-mail: em Itens Enviados, quem também envia por outra caixa (a de um setor, por exemplo) escolhe de qual caixa quer ver: todas, só a sua ou cada uma das outras.",
    ],
    correcoes: [
      "WhatsApp: dá para editar pelo Omni também a mensagem que você escreveu no celular. Antes aparecia \"O WhatsApp não aceitou agora\".",
      "Arquivo grande: se a internet cair por alguns segundos, o envio continua de onde parou.",
      "Arquivo grande: depois de subir, a conversa mostra que ele está sendo entregue ao WhatsApp, e não fica parada em 100%.",
    ],
  },
  {
    numero: "2026.12.15",
    novidades: [
      "Reagir com qualquer emoji: o + na fileira de reações abre todos os emojis, com pesquisa em português (\"coração\", \"parabéns\", \"caminhão\").",
      "As reações que você usou por último aparecem primeiro na fileira, a mais recente na frente.",
      "O botão de emojis da caixa de escrever também tem agora todos os emojis, a pesquisa e o tom de pele. Enter escolhe o primeiro resultado.",
      "As mensagens aparecem formatadas, como no WhatsApp: *negrito*, _itálico_, ~riscado~, `código`, listas e citações. Vale também no Interno e no Gerencial.",
      "O Omni também mostra títulos, tabelas, listas de tarefas, links com nome e sublinhado (__assim__) escritos em markdown.",
      "Código de programação entre ``` aparece num bloco com as cores da linguagem (```C, ```python, ```sql…) e o botão Copiar.",
      "Selecione um trecho do que está escrevendo para abrir a barra de formatação, ou use Ctrl+B (negrito), Ctrl+I (itálico), Ctrl+Shift+X (riscado) e Ctrl+E (código).",
      "Mensagem comprida aparece cortada, com \"Ler mais\".",
      "No Interno e no Gerencial, os links escritos na mensagem agora abrem com um toque.",
    ],
    correcoes: [
      "WhatsApp: a resposta da Meta AI que alguém encaminha para a conversa aparece com o texto e as fontes, e não mais como \"Mensagem que o Omni ainda não mostra\".",
      "WhatsApp: baixar o histórico em dois aparelhos ao mesmo tempo, ou logo depois de conectar, não para mais no meio com \"Não foi possível concluir\".",
      "Postar no status enquanto o WhatsApp reconecta: o aviso diz que ele está reconectando e para tentar de novo em instantes.",
    ],
  },
  {
    numero: "2026.12.14",
    novidades: [
      "Encaminhar e-mail: ao abrir um e-mail, o botão Encaminhar manda o e-mail com os anexos dele para quem você escolher, com a sua mensagem em cima.",
      "Ao escrever um e-mail, Para, Cc e Cco sugerem enquanto você digita, como no Outlook: quem já recebeu e-mail seu aparece primeiro, depois todos os endereços da empresa. Escolha com as setas e Enter ou com um clique.",
      "WhatsApp: mensagens de empresa com botões ou lista de opções (atendimento automático) aparecem como no celular. Toque na opção para responder, e o atendimento entende a resposta.",
    ],
    correcoes: [
      "A opção que você escolhe no celular numa mensagem de empresa aparece na conversa do Omni, e não mais como \"Mensagem que o Omni ainda não mostra\".",
      "Quem conectou o WhatsApp de novo não conseguia enviar no grupo de algumas missões (\"Você não pode responder por este número\"): a missão abre agora no grupo do número conectado.",
      "Quem conectou o WhatsApp de novo via as conversas repetidas, também as do número antigo: agora aparece só a do número conectado.",
      "Conversa que ficou só no número antigo diz que é só para leitura, e não mais que você a acompanha pela missão.",
    ],
  },
  {
    numero: "2026.12.11",
    novidades: [
      "Aba Contatos na missão: cada contato do cliente, do Prisma e dos e-mails e grupos da missão, com Conversar no WhatsApp e E-mail.",
      "Marque vários contatos para mandar um e-mail para todos, ou a mesma mensagem e arquivos no WhatsApp para até 5 que já conversam com você.",
      "Um aviso de novidade mostra onde ficam os contatos do cliente na missão.",
    ],
    correcoes: ["Achou o contato pela busca e mandou a mensagem: a busca se limpa sozinha e a lista volta inteira."],
  },
  {
    numero: "2026.12.09",
    novidades: [
      "Responder com o botão do meio do mouse: clique com a rodinha sobre a mensagem.",
      "Editar na própria caixa de escrever: com a caixa vazia, a seta para cima edita a sua última mensagem. Enter salva, Esc cancela.",
      "Áudios seguidos tocam em sequência, um depois do outro.",
      "O áudio continua tocando enquanto você navega pelo Omni, num balão com pausar, velocidade, tempo, próximo áudio e fechar.",
      "GIFs do GIPHY nas conversas: aba GIFs no botão de figurinhas (ou Ctrl+Alt+G).",
      "Figurinhas com pastas, as Recentes e as favoritas do celular.",
      "Ao conectar o WhatsApp, nomes, fotos e contatos aparecem na hora.",
      "Novidades juntas num diálogo só, o botão Novidades no trilho e esta página Sobre o Omni.",
      "Selecionar mensagens arrastando: clique numa mensagem e arraste até outra. Esc desfaz a seleção.",
      "Qualquer tipo de arquivo sai pelo WhatsApp do Omni (ZIP, RAR, 7z, DWG, APK…), como documento.",
      "Telefones nas mensagens viram link, escritos de qualquer jeito: com +55, com DDD entre parênteses, com 0 na frente, corridos ou sem DDD. Clique no número para abrir a conversa com ele, se tiver WhatsApp.",
    ],
    correcoes: [
      "Marcar com @ e o nome completo: a lista continua aberta depois do espaço do nome, e \"@Nome\" escrito sem escolher na lista também marca a pessoa no WhatsApp.",
      "Status postado para uma agenda grande sai na hora e aparece em Meu status.",
      "ZIP enviado do Windows não é mais recusado.",
      "Encaminhar mensagem de voz e arquivos de qualquer tipo.",
      "A bolinha da barra do áudio aparece inteira no Firefox.",
      "Quando o WhatsApp cai por alguns segundos, o Omni mostra \"Reconectando…\" e volta sozinho, sem dizer que está desconectado.",
      "Mensagem enviada durante uma reconexão do WhatsApp espera ele voltar e sai, em vez de dar erro.",
      "O GIF enviado aparece também na sua conversa, não só na de quem recebe.",
      "Figurinhas e GIFs entram na conversa no toque, sem esperar o WhatsApp.",
      "A foto ou o vídeo do seu status postado pelo Omni abre no Omni, e não só no celular.",
      "Enquanto o Omni é atualizado, aparece um balão discreto avisando, no lugar do erro vermelho no canto da tela.",
      "Depois de uma atualização do Omni, mensagens e avisos voltam a chegar na hora, sem recarregar a página.",
      "Nova conversa aceita número de outro país com + (ex.: +1 555 234-5678) e número com 0 na frente (047 99999-0000).",
      "Clicar numa pessoa marcada num grupo visto pela missão abre a conversa no seu WhatsApp.",
    ],
  },
  {
    numero: "2026.12.07",
    novidades: [
      "Status do WhatsApp no trilho, com o anel verde nas fotos de quem postou.",
      "Apagar o seu status.",
      "Sua assinatura do Outlook nos e-mails enviados pelo Omni.",
      "Trilho em todas as páginas do Omni, também na Administração.",
    ],
    correcoes: [
      "O status postado no celular aparece em Meu status.",
      "O status postado pelo Omni aparece também nos seus aparelhos.",
      "Mensagens e status do WhatsApp chegam sem atraso.",
      "Arquivo que o WhatsApp não tem mais mostra um aviso no balão, sem página de erro.",
      "A foto do Perfil no WhatsApp volta a aparecer.",
      "O motivo da desconexão do WhatsApp aparece em Meu WhatsApp.",
    ],
  },
  {
    numero: "2026.12.04",
    novidades: [
      "Arrastar arquivos para cima de uma conversa da lista.",
      "Avisos de novidade ao abrir o Omni.",
      "Tom de chamada enquanto o contato não atende.",
    ],
    correcoes: [
      "Ligação para conta comercial, com o motivo da recusa e “Não atendida”.",
      "Mídia antiga do WhatsApp, falhas de rede passageiras e figurinhas do celular.",
    ],
  },
  {
    numero: "2026.12.03",
    novidades: [
      "Fundo das conversas por setor, imagem própria e Aplicar em todos os chats.",
      "Filtro Não lidas em Tudo e no E-mail.",
      "Tudo com a barra e o botão direito do WhatsApp, e conversas fixadas.",
      "Áudio recebido e ainda não ouvido aparece destacado.",
    ],
    correcoes: [
      "Tela de manutenção durante a atualização do Omni, no lugar de uma página de erro.",
      "Ligação com vários aparelhos do contato não fica mais em “Conectando”.",
      "Lista de conversas mais rápida.",
      "Texto com emoji cortado não quebra mais a conversa.",
      "Prévias de link e presença sem bater no limite do servidor.",
    ],
  },
  {
    numero: "2026.12.02",
    novidades: [
      "Prévia dos anexos sobre a conversa, com uma legenda por arquivo.",
      "Editor de imagem como o do WhatsApp.",
      "Arquivos de até 500 MB pelo WhatsApp.",
      "Histórico de ligações do celular no Omni.",
      "Missão liberada para quem está no grupo do WhatsApp dela.",
      "Contatos salvos na busca e foto do celular sempre em pé.",
    ],
    correcoes: [
      "O áudio mostra o tempo total antes do play.",
      "A conversa sobe na lista na hora de qualquer envio.",
      "Tiques em todas as mensagens, rascunho no topo e editar a legenda.",
      "Administração acessível no celular.",
      "Missão aberta pelo grupo ou por Tudo vai direto ao WhatsApp.",
      "Nomes, fotos e agenda na hora em que o WhatsApp conecta.",
    ],
  },
  {
    numero: "2026.12.01",
    novidades: [
      "Som de notificação, com opções por situação.",
      "Excluir e-mail, também no cartão da conversa em Tudo.",
      "Reagir ao lado da mensagem ao passar o mouse.",
      "Confirmações e avisos com o visual do Omni.",
      "Desvincular o grupo do WhatsApp de uma missão.",
      "O grupo de uma missão nas Conversas abre a missão inteira.",
      "Fotos nas listas de escolha e Compartilhar contato.",
      "Aviso de versão nova do Omni disponível.",
    ],
    correcoes: [
      "Responder citando uma imagem e marcações nas mensagens de texto.",
      "Marcações com @ mostram o nome da pessoa, também na prévia e na notificação.",
      "Tudo só com os e-mails recebidos.",
      "Link sem “https://” vira link.",
      "Contatos que faltavam na lista do novo grupo.",
    ],
  },
];

export const VERSAO_ATUAL = VERSOES[0]!;

/** "2026.12.09" → "09/12/2026". */
export function dataDaVersao(numero: string): string {
  const [a, m, d] = numero.split(".");
  return `${d}/${m}/${a}`;
}
