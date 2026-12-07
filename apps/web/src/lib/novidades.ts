import type { Modulo } from "@omni/core";

/**
 * Avisos de novidade (04/12/2026): quando o Omni ganha uma função que vale mostrar, o aviso aparece
 * ao abrir o Omni uma vez por conta, não por aparelho (0115, `novidades_vistas`), e só até `ate`:
 * quem não abriu o Omni no prazo não vê depois. Conta como visto assim que aparece. Novidade nova
 * entra no começo da lista, com a imagem em public/novidades/ (sem dado real: o repositório é público).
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

export const NOVIDADES: Novidade[] = [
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

/** A novidade a mostrar agora: a primeira no prazo, com o módulo liberado e que a pessoa ainda não viu. */
export function novidadeParaMostrar(p: { vistas: Iterable<string>; modulos: readonly Modulo[]; agora: Date; novidades?: readonly Novidade[] }): Novidade | null {
  const vistas = new Set(p.vistas);
  return (
    (p.novidades ?? NOVIDADES).find(
      (n) => !vistas.has(n.id) && p.agora.getTime() < Date.parse(n.ate) && (!n.modulo || p.modulos.includes(n.modulo)),
    ) ?? null
  );
}

export const novidadeExiste = (id: string) => NOVIDADES.some((n) => n.id === id);
