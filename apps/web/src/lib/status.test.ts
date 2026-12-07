import { describe, expect, it } from "vitest";

import { montarAgenda } from "./nomes-whatsapp.ts";
import { agruparStatus, type LinhaDeStatus } from "./status.ts";

const N = "00000000-0000-4000-8000-000000000001";
let seq = 0;
const linha = (x: Partial<LinhaDeStatus> & { minuto: number }): LinhaDeStatus => ({
  id: `s${++seq}`,
  numberId: N,
  fromMe: false,
  authorJid: null,
  authorName: null,
  kind: "texto",
  body: "oi",
  background: null,
  postedAt: new Date(Date.UTC(2026, 11, 7, 10, x.minuto)),
  seenAt: null,
  ...x,
});

describe("status agrupados por quem postou", () => {
  it("os meus à parte; contatos com não vistos primeiro; a conversa pelo número ou pelo @lid", () => {
    const linhas = [
      linha({ minuto: 1, fromMe: true }),
      linha({ minuto: 2, authorJid: "5547900000011@s.whatsapp.net", authorName: "Ana", seenAt: new Date() }),
      linha({ minuto: 3, authorJid: "123456789012345@lid", authorName: "Bruno" }),
      // A Ana de novo, agora pelo @lid: a conversa liga os dois e fica um grupo só.
      linha({ minuto: 4, authorJid: "999999999999999@lid", authorName: "Ana" }),
      linha({ minuto: 5, authorJid: "5547900000013@s.whatsapp.net", authorName: "Sem conversa", seenAt: new Date() }),
    ];
    const conversas = [
      { id: "c-ana", numberId: N, jid: "5547900000011@s.whatsapp.net", lid: "999999999999999@lid" },
      { id: "c-bruno", numberId: N, jid: "123456789012345@lid", lid: null },
      // Mesma pessoa em outro número do Omni: não se mistura.
      { id: "c-outro", numberId: "00000000-0000-4000-8000-000000000002", jid: "5547900000013@s.whatsapp.net", lid: null },
    ];
    const { meus, contatos } = agruparStatus(linhas, conversas, montarAgenda([{ jid: "5547900000011@s.whatsapp.net", lid: null, phone: "5547900000011", savedName: "Ana Salva" }]));
    expect(meus).toMatchObject({ chave: "eu", meu: true, naoVistos: 0, conversaId: null, status: [{ visto: true }] });
    expect(contatos.map((g) => [g.nome, g.conversaId, g.status.length, g.naoVistos])).toEqual([
      // Não vistos primeiro, o mais recente antes.
      ["Ana Salva", "c-ana", 2, 1],
      ["~ Bruno", "c-bruno", 1, 1],
      ["Sem conversa", null, 1, 0],
    ]);
  });

  it("status de contato sem autor fica de fora", () => {
    expect(agruparStatus([linha({ minuto: 1 })], [], null)).toEqual({ meus: null, contatos: [] });
  });
});
