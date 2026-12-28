import type { Modulo } from "@omni/core";

/**
 * Avisos de novidade (04/12/2026): quando o Omni ganha uma função que vale mostrar, o aviso aparece
 * ao abrir o Omni uma vez por conta, não por aparelho (0115, `novidades_vistas`), e só até `ate`:
 * quem não abriu o Omni no prazo não vê depois. Conta como visto assim que aparece. Novidade nova
 * entra no começo da lista, com a imagem em public/novidades/ (sem dado real: o repositório é público).
 *
 * Várias de uma vez (09/12/2026): as que a pessoa ainda não viu aparecem juntas, num diálogo só, uma
 * ao lado da outra (passa para o lado), em vez de uma depois da outra. Enquanto houver novidade no ar,
 * o botão Novidades do trilho mostra todas de novo.
 */
export type Novidade = {
  /** Letras minúsculas, números e hífen (CHECK no banco). */
  id: string;
  titulo: string;
  texto: string;
  imagem: { src: string; largura: number; altura: number; alt: string };
  /** Até quando aparece (exclusivo, ISO com fuso). */
  ate: string;
  /** Só para quem tem o módulo liberado. */
  modulo?: Modulo;
  /** Só no computador (função de mouse): no celular não aparece nem conta como vista. */
  soComputador?: boolean;
};

// As da versão 2026.12.23: de 23/12 a 29/12/2026, até a meia-noite de 30/12 em Brasília.
const ATE_30_12 = "2026-12-30T00:00:00-03:00";
// As da versão 2026.12.22: de 22/12 a 28/12/2026, até a meia-noite de 29/12 em Brasília.
const ATE_29_12 = "2026-12-29T00:00:00-03:00";
// As da versão 2026.12.18: de 18/12 a 24/12/2026, até a meia-noite de 25/12 em Brasília.
const ATE_25_12 = "2026-12-25T00:00:00-03:00";
// As da versão 2026.12.09: de 09/12 a 15/12/2026, até a meia-noite de 16/12 em Brasília.
const ATE_16_12 = "2026-12-16T00:00:00-03:00";

export const NOVIDADES: Novidade[] = [
  {
    id: "gatilhos-do-whatsapp",
    titulo: "O WhatsApp chama o seu robô",
    texto: "Usa o Grok Bot ou o OpenBot? Escolha as conversas e os grupos em que uma mensagem nova chama a sua rotina, sem ela precisar conferir de tempos em tempos. Fica no menu do perfil, em API e automações.",
    imagem: {
      src: "/novidades/gatilhos-do-whatsapp.gif",
      largura: 720,
      altura: 476,
      alt: "Em API e automações, um gatilho novo recebe a URL e a chave do webhook, três grupos são escolhidos e o gatilho aparece ligado.",
    },
    ate: ATE_30_12,
    modulo: "whatsapp",
  },
  {
    id: "bloquear-e-apagar-conversa",
    titulo: "Bloqueie ou apague com o botão direito",
    texto: "Clique com o botão direito numa conversa do WhatsApp para bloquear o contato ou apagar a conversa. Apagar vale também no seu celular e não tem volta; o Omni pergunta antes.",
    imagem: {
      src: "/novidades/bloquear-e-apagar-conversa.gif",
      largura: 720,
      altura: 476,
      alt: "O botão direito numa conversa abre o menu com Bloquear contato e Apagar conversa; Apagar conversa pergunta antes e a conversa sai da lista.",
    },
    ate: ATE_30_12,
    modulo: "whatsapp",
    soComputador: true,
  },
  {
    id: "email-com-formatacao",
    titulo: "E-mails com formatação completa",
    texto: "Ao escrever um e-mail, use a barra em cima da mensagem: fonte, tamanho, cores, alinhamento, listas, espaçamento, links e tabelas. O e-mail chega para a pessoa como você o vê na tela.",
    imagem: {
      src: "/novidades/email-com-formatacao.gif",
      largura: 720,
      altura: 476,
      alt: "Na caixa da mensagem, a barra de formatação cria um título, põe uma palavra em negrito e outra com realce amarelo, insere uma tabela de três colunas e pinta uma célula de verde.",
    },
    ate: ATE_29_12,
    modulo: "emails",
  },
  {
    id: "miniatura-das-imagens",
    titulo: "Imagens em miniatura no e-mail",
    texto: "As imagens anexadas aparecem em miniatura: toque numa para ver grande antes de enviar. O botão ao lado do X leva a imagem para o meio do texto; copiar e colar uma imagem na mensagem também funciona.",
    imagem: {
      src: "/novidades/miniatura-das-imagens.gif",
      largura: 720,
      altura: 476,
      alt: "Duas fotos anexadas aparecem em miniatura; um toque abre a primeira em tela cheia e o botão Pôr na mensagem leva a segunda para o meio do texto.",
    },
    ate: ATE_29_12,
    modulo: "emails",
  },
  {
    id: "rascunho-automatico",
    titulo: "O rascunho do e-mail se salva sozinho",
    texto: "Pode trocar de aba, recarregar ou fechar o Omni no meio de um e-mail: o texto, as imagens e os anexos ficam guardados neste aparelho. Os rascunhos aparecem no alto da lista, em Tudo e em E-mail; toque para continuar.",
    imagem: {
      src: "/novidades/rascunho-automatico.gif",
      largura: 720,
      altura: 476,
      alt: "Um e-mail começado mostra Rascunho salvo; ao ir para Tarefas e voltar, o rascunho está no alto da lista e um toque o abre de onde parou.",
    },
    ate: ATE_29_12,
    modulo: "emails",
  },
  {
    id: "figurinhas-com-som",
    titulo: "Figurinhas com som",
    texto: "As figurinhas com som do WhatsApp agora chegam no Omni: toque no alto-falante para ouvir. No painel de figurinhas, a pasta Com som junta as suas, que continuam em Todas, e o + cria uma nova de um vídeo ou de uma imagem com som gravado na hora.",
    imagem: {
      src: "/novidades/figurinhas-com-som.gif",
      largura: 720,
      altura: 476,
      alt: "Numa conversa, um toque no alto-falante da figurinha Bom dia toca o som; no painel de figurinhas, a pasta Com som mostra quatro figurinhas e um toque envia a kkkk; o + da pasta abre Nova figurinha com som, com De um vídeo e Imagem e som.",
    },
    // De 18/12 a 24/12/2026: até a meia-noite de 25/12 em Brasília.
    ate: ATE_25_12,
    modulo: "whatsapp",
  },
  {
    id: "sugestao-de-emoji",
    titulo: "Emoji sugerido ao escrever",
    texto: "Escreva obrigado, parabéns, kkk ou joinha e o Omni sugere o emoji num balão, como o teclado do celular. Toque nele ou aperte Tab para trocar a palavra; Enter continua enviando. Com dois-pontos e duas letras, pesquise qualquer emoji.",
    imagem: {
      src: "/novidades/sugestao-de-emoji.gif",
      largura: 720,
      altura: 476,
      alt: "Na caixa de escrever, ao digitar muito obrigado aparece um balão com as mãos juntas; com Tab, a palavra vira o emoji e Enter envia; depois, kkk sugere carinhas rindo e :cora mostra corações, escolhidos com a seta.",
    },
    ate: ATE_25_12,
  },
  {
    id: "formatacao-de-texto",
    titulo: "Mensagens com formatação",
    texto: "Negrito, itálico, listas, citações, tabelas e código com as cores da linguagem agora aparecem formatados nas conversas, no Interno e no Gerencial. Escreva com as marcas da imagem ou selecione o texto: a barra de formatação abre em cima da caixa.",
    // Imagem parada (as outras são GIFs): todas as marcas à vista de uma vez, desenhadas pelo TextoFormatado. O dobro do tamanho.
    imagem: {
      src: "/novidades/formatacao-de-texto.png",
      largura: 720,
      altura: 476,
      alt: "As marcas e como cada uma aparece. No WhatsApp e no Omni: asteriscos para negrito, sublinhados para itálico, tis para riscado, crases para código, hífen para lista, 1. para lista numerada e > para citação. Só no Omni: dois sublinhados de cada lado para sublinhado, # para título, - [x] para tarefa, três crases com a linguagem para código com cores e barras para tabela.",
    },
    // De 15/12 a 21/12/2026: até a meia-noite de 22/12 em Brasília.
    ate: "2026-12-22T00:00:00-03:00",
  },
  {
    id: "contatos-do-cliente",
    titulo: "Contatos do cliente na missão",
    texto: "Abra uma missão e toque em Contatos: as pessoas do cliente, do Prisma e dos e-mails e grupos da missão, com Conversar no WhatsApp e E-mail. Marque vários para mandar um e-mail para todos ou a mesma mensagem no WhatsApp para até 5 que já conversam com você.",
    imagem: {
      src: "/novidades/contatos-do-cliente.gif",
      largura: 720,
      altura: 476,
      alt: "Numa missão aberta no grupo do WhatsApp, um toque na aba Contatos mostra os contatos do cliente, cada um com o papel, telefone, e-mail e os botões Conversar e E-mail; marcados três, aparecem E-mail para 2 e WhatsApp para 2.",
    },
    // De 11/12 a 17/12/2026: até a meia-noite de 18/12 em Brasília.
    ate: "2026-12-18T00:00:00-03:00",
    modulo: "missoes",
  },
  {
    id: "selecionar-arrastando",
    titulo: "Selecione mensagens arrastando",
    texto: "Clique numa mensagem e arraste até outra: as do caminho ficam selecionadas, para encaminhar, copiar, favoritar ou apagar de uma vez. Perto da borda, a conversa rola sozinha; Esc desfaz a seleção.",
    imagem: {
      src: "/novidades/selecionar-arrastando.gif",
      largura: 720,
      altura: 476,
      alt: "Numa conversa, o mouse é pressionado sobre uma mensagem e arrastado até a quarta abaixo; as quatro ficam marcadas e a barra mostra 4 selecionadas; com Encaminhar, elas vão para o grupo Equipe de campo.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
    soComputador: true,
  },
  {
    id: "qualquer-arquivo",
    titulo: "Envie qualquer tipo de arquivo",
    texto: "ZIP, RAR, 7z, DWG, APK e todo arquivo que o WhatsApp aceita agora saem pelo Omni, como documento e com o nome do arquivo. Foto, vídeo e áudio continuam aparecendo no balão. Até 2 GB por arquivo.",
    imagem: {
      src: "/novidades/qualquer-arquivo.gif",
      largura: 720,
      altura: 476,
      alt: "No clipe da conversa, Fotos e documentos abre a janela do computador; escolhidos um ZIP, um RAR e um DWG, a prévia mostra o ZIP saindo como documento; com a legenda Arquivos da obra, os três vão para a conversa como documentos.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
  },
  {
    id: "responder-com-o-botao-do-meio",
    titulo: "Responda com o botão do meio do mouse",
    texto: "Clique com a rodinha do mouse sobre uma mensagem: a resposta já começa citando ela. Escreva e tecle Enter.",
    imagem: {
      src: "/novidades/responder-com-o-botao-do-meio.gif",
      largura: 720,
      altura: 476,
      alt: "Numa conversa, um clique com a rodinha do mouse sobre a mensagem abre a resposta citando a mensagem; o texto é escrito e, com Enter, sai como resposta.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
    soComputador: true,
  },
  {
    id: "editar-com-a-seta-para-cima",
    titulo: "Edite a última mensagem com a seta ↑",
    texto: "Com a caixa de escrever vazia, tecle ↑: a sua última mensagem volta para a caixa, para corrigir ali mesmo. Enter salva e Esc cancela. O Editar do menu da mensagem também usa a caixa.",
    imagem: {
      src: "/novidades/editar-com-a-seta-para-cima.gif",
      largura: 720,
      altura: 476,
      alt: "Com a caixa de escrever vazia, a seta para cima traz a última mensagem enviada para a caixa, com a faixa Editando mensagem; o horário é trocado e, com Enter, a mensagem fica como Editada.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
    soComputador: true,
  },
  {
    id: "audios-em-sequencia",
    titulo: "Áudios seguidos tocam em sequência",
    texto: "Toque no primeiro de vários áudios seguidos: quando um termina, o próximo começa sozinho, até o último.",
    imagem: {
      src: "/novidades/audios-em-sequencia.gif",
      largura: 720,
      altura: 476,
      alt: "Numa conversa com três áudios seguidos, um toque no primeiro faz ele tocar; quando termina, o segundo começa sozinho, e depois o terceiro.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
  },
  {
    id: "player-de-audio",
    titulo: "O áudio segue tocando pelo Omni",
    texto: "Enquanto um áudio toca, um balão fica na tela em qualquer conversa ou página: pausar, velocidade, tempo, próximo áudio e fechar. O nome leva de volta à mensagem, e dá para arrastar o balão.",
    imagem: {
      src: "/novidades/player-de-audio.gif",
      largura: 720,
      altura: 476,
      alt: "Um áudio começa a tocar e aparece um balão no canto da tela; o balão continua ao abrir outra conversa e a tela de Chamadas; nele a velocidade passa a 2×, o áudio é pausado e retomado, o nome volta à mensagem e o X fecha.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
  },
  {
    id: "gifs-nas-conversas",
    titulo: "GIFs nas conversas",
    texto: "No botão de figurinhas, abra GIFs (ou tecle Ctrl+Alt+G), pesquise e toque no GIF: ele vai animado, como no WhatsApp.",
    imagem: {
      src: "/novidades/gifs-nas-conversas.gif",
      largura: 720,
      altura: 476,
      alt: "Na caixa de escrever, o botão de figurinhas abre o painel; na aba GIFs, a pesquisa obrigado mostra os GIFs, e um toque num deles manda o GIF animado para a conversa.",
    },
    ate: ATE_16_12,
    modulo: "whatsapp",
  },
  {
    id: "assinatura-do-outlook",
    titulo: "Sua assinatura do Outlook nos e-mails",
    texto: "Ao escrever um e-mail, toque em Importar do Outlook e escolha a pasta de assinaturas do computador. A assinatura vai em cada e-mail que você envia pelo Omni, com foto, logo e links, como no Outlook.",
    imagem: {
      src: "/novidades/assinatura-do-outlook.gif",
      largura: 720,
      altura: 476,
      alt: "Num e-mail novo, um toque em Importar do Outlook abre o diálogo; escolhida a pasta de assinaturas do Outlook, aparecem as assinaturas; escolhida uma, a prévia mostra foto, logo, contatos e redes; com Usar esta assinatura, ela aparece embaixo do e-mail, com Incluir assinatura marcado.",
    },
    // 7 dias a partir da publicação (08/12/2026): até a meia-noite de 15/12 em Brasília.
    ate: "2026-12-15T00:00:00-03:00",
    modulo: "emails",
    // A pasta de assinaturas do Outlook fica no computador.
    soComputador: true,
  },
  {
    id: "status-no-trilho",
    titulo: "Status do WhatsApp no trilho",
    texto: "Os status dos seus contatos agora ficam no Status do trilho (no celular, na barra de baixo), com um ponto verde quando há novos. Quem postou status ganha o anel verde na foto; depois de visto, ele fica mais claro.",
    imagem: {
      src: "/novidades/status-no-trilho.gif",
      largura: 720,
      altura: 476,
      alt: "Na lista de conversas, as fotos de quem postou status têm um anel verde. Um toque em Status no trilho abre a lista de status; tocando num contato, os status passam em tela cheia; depois de vistos, o anel da foto fica mais claro.",
    },
    // De 07/12 a 13/12/2026: até a meia-noite de 14/12 em Brasília.
    ate: "2026-12-14T00:00:00-03:00",
    modulo: "whatsapp",
  },
  {
    id: "arrastar-para-conversa",
    titulo: "Arraste arquivos para cima de uma conversa",
    texto: "Solte uma foto ou um documento sobre uma conversa da lista: ela abre já com a prévia do envio. Escreva a legenda, edite a foto se quiser e envie.",
    imagem: {
      src: "/novidades/arrastar-para-conversa.gif",
      largura: 720,
      altura: 476,
      alt: "Um arquivo é arrastado para cima de uma conversa na lista; a conversa abre com a prévia do envio, a legenda é escrita e a foto é enviada.",
    },
    // De 04/12 a 08/12/2026: até a meia-noite de 09/12 em Brasília.
    ate: "2026-12-09T00:00:00-03:00",
    modulo: "whatsapp",
    soComputador: true,
  },
];

/** As novidades no ar agora (no prazo e com o módulo liberado), na ordem da lista: o botão Novidades. */
export function novidadesNoAr(p: { modulos: readonly Modulo[]; agora: Date; novidades?: readonly Novidade[] }): Novidade[] {
  return (p.novidades ?? NOVIDADES).filter((n) => p.agora.getTime() < Date.parse(n.ate) && (!n.modulo || p.modulos.includes(n.modulo)));
}

/** As que aparecem sozinhas ao abrir o Omni: as no ar que a pessoa ainda não viu. */
export function novidadesParaMostrar(p: { vistas: Iterable<string>; modulos: readonly Modulo[]; agora: Date; novidades?: readonly Novidade[] }): Novidade[] {
  const vistas = new Set(p.vistas);
  return novidadesNoAr(p).filter((n) => !vistas.has(n.id));
}

/** Neste aparelho: a novidade só de computador fica de fora no celular (nem aparece, nem conta como vista). */
export const paraEsteAparelho = (lista: readonly Novidade[], computador: boolean) => lista.filter((n) => computador || !n.soComputador);

export const novidadeExiste = (id: string) => NOVIDADES.some((n) => n.id === id);
