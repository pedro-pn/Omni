// Sem a flag "u": a expressão olha cada unidade do UTF-16, e acha a metade sem o par.
const METADE_SOLTA = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/**
 * Corta um texto em `max` unidades sem partir um emoji (par de "surrogates" do UTF-16) e sem o
 * caractere nulo. O `.slice` comum deixa meio emoji no fim; o `JSON.stringify` escreve essa
 * metade como "\ud83d" e o Postgres recusa no jsonb (22P02, "invalid input syntax for type
 * json"): o lote inteiro falhava no worker (03/12/2026). O nulo o Postgres não aceita em texto.
 */
export function cortarTexto(texto: string, max: number): string {
  let t = texto.includes("\u0000") ? texto.replaceAll("\u0000", "") : texto;
  if (t.length > max) {
    const ultimo = t.charCodeAt(max - 1);
    // O último que fica é a primeira metade de um par: corta antes dele.
    t = t.slice(0, ultimo >= 0xd800 && ultimo <= 0xdbff ? max - 1 : max);
  }
  // Metade solta que já veio assim: vira "�" (como o Postgres grava em texto).
  return t.replace(METADE_SOLTA, "�");
}
