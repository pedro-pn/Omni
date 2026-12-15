import { createLowlight } from "lowlight";
import arduino from "highlight.js/lib/languages/arduino";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import dart from "highlight.js/lib/languages/dart";
import delphi from "highlight.js/lib/languages/delphi";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import excel from "highlight.js/lib/languages/excel";
import go from "highlight.js/lib/languages/go";
import http from "highlight.js/lib/languages/http";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import lua from "highlight.js/lib/languages/lua";
import markdown from "highlight.js/lib/languages/markdown";
import matlab from "highlight.js/lib/languages/matlab";
import nginx from "highlight.js/lib/languages/nginx";
import php from "highlight.js/lib/languages/php";
import plaintext from "highlight.js/lib/languages/plaintext";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import vbnet from "highlight.js/lib/languages/vbnet";
import vbscript from "highlight.js/lib/languages/vbscript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

/**
 * Cores do código nas mensagens: o highlight.js pelo lowlight, que devolve a árvore (a tela desenha com
 * React, sem HTML pronto). Módulo carregado só quando aparece um bloco com linguagem
 * (`import()` em TextoFormatado.tsx). As linguagens são as de LINGUAGENS_DE_CODIGO (@omni/core).
 */
const lowlight = createLowlight({
  arduino, bash, c, cpp, csharp, css, dart, delphi, diff, dockerfile, dos, excel, go, http, ini, java, javascript, json, kotlin, lua,
  markdown, matlab, nginx, php, plaintext, powershell, python, r, ruby, rust, sql, swift, typescript, vbnet, vbscript, xml, yaml,
});

export type PedacoDeCodigo = string | { classe: string; filhos: PedacoDeCodigo[] };

type No = { type: string; value?: string; properties?: { className?: unknown }; children?: No[] };
const pedacos = (nos: No[]): PedacoDeCodigo[] =>
  nos.flatMap((n): PedacoDeCodigo[] => {
    if (n.type === "text") return [n.value ?? ""];
    const classe = Array.isArray(n.properties?.className) ? n.properties.className.join(" ") : "";
    return [{ classe, filhos: pedacos(n.children ?? []) }];
  });

/** O código em pedaços com a classe de cor; null para linguagem que não está na lista. */
export function colorirCodigo(codigo: string, linguagem: string): PedacoDeCodigo[] | null {
  return lowlight.registered(linguagem) ? pedacos(lowlight.highlight(linguagem, codigo).children as No[]) : null;
}
