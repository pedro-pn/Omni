import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

/**
 * Publicar sem derrubar ligação (02/12/2026): deploy/ligacoes.sh conta as ligações em andamento pelo
 * banco e o publicar.sh espera por ele antes de trocar o web, a Evolution e o serviço de voz. Aqui o
 * script roda de verdade, com um "docker" falso na frente do PATH (nada de Docker no teste).
 */
const RAIZ = join(import.meta.dirname, "..", "..", "..", "..");
const SCRIPT = join(RAIZ, "deploy", "ligacoes.sh");
const pastas: string[] = [];
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

/** Roda o script com o serviço de voz no ar (ou não) e as contagens que o banco vai responder, em ordem. */
function rodar(args: string[], { voz = true, contagens = [] as string[] } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "omni-ligacoes-"));
  pastas.push(pasta);
  const fila = join(pasta, "contagens");
  const chamadas = join(pasta, "chamadas");
  writeFileSync(fila, contagens.map((c) => `${c}\n`).join(""));
  writeFileSync(chamadas, "");
  writeFileSync(
    join(pasta, "docker"),
    `#!/bin/sh
echo "$*" >> "${chamadas}"
case "$*" in
  *" ps -q voz"*) ${voz ? "echo 3f2a9c" : "true"}; exit 0 ;;
  *"exec -T postgres psql"*)
    n="$(head -n 1 "${fila}")"; tail -n +2 "${fila}" > "${fila}.t"; mv "${fila}.t" "${fila}"
    [ "$n" = erro ] && exit 1
    echo "$n"; exit 0 ;;
esac
exit 1
`,
  );
  chmodSync(join(pasta, "docker"), 0o755);
  const r = spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    // O "docker" falso primeiro; o resto, só as ferramentas do sistema (sh, date, head, tail, tr).
    env: { PATH: `${pasta}:/usr/local/bin:/usr/bin:/bin`, HOME: pasta, OMNI_DIR: RAIZ },
    timeout: 20_000,
  });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr, docker: readFileSync(chamadas, "utf8") };
}

describe("deploy/ligacoes.sh", () => {
  it("sem o serviço de voz no ar não há ligação pelo Omni (nem consulta o banco)", () => {
    const r = rodar(["producao", "--esperar", "5"], { voz: false });
    expect(r.codigo).toBe(0);
    expect(r.saida).toContain("nenhuma ligação pelo Omni");
    expect(r.docker).not.toContain("psql");
  });

  it("conta só pelo projeto do ambiente e só ligação sem fim das últimas 6 h", () => {
    const r = rodar(["staging"], { contagens: ["0"] });
    expect(r.codigo).toBe(0);
    expect(r.saida).toContain("nenhuma ligação em andamento");
    expect(r.docker).toContain("-p omni-staging ");
    expect(r.docker).toContain("--env-file deploy/.env.staging");
    expect(r.docker).toMatch(/ended_at IS NULL AND state <> 'encerrada' AND created_at > now\(\) - interval '6 hours'/);
  });

  it("sem --esperar: diz quantas e sai 1 quando há ligação", () => {
    const r = rodar(["producao"], { contagens: ["2"] });
    expect(r.codigo).toBe(1);
    expect(r.saida).toContain("2 ligações em andamento");
  });

  it("com --esperar: espera até terminarem e segue", () => {
    const r = rodar(["producao", "--esperar", "5", "--intervalo", "0"], { contagens: ["1", "1", "0"] });
    expect(r.codigo).toBe(0);
    expect(r.saida).toContain("1 ligação em andamento: esperando terminar (até 5 min");
    expect(r.saida).toContain("as ligações terminaram");
    expect(r.docker.match(/psql/g)).toHaveLength(3);
  });

  it("o tempo acaba com ligação em andamento: sai 1; banco que não responde: sai 2", () => {
    const tempo = rodar(["producao", "--esperar", "0"], { contagens: ["1"] });
    expect(tempo.codigo).toBe(1);
    expect(tempo.erro).toContain("1 ligação ainda em andamento depois de 0 min");
    const banco = rodar(["producao", "--esperar", "5"], { contagens: ["erro"] });
    expect(banco.codigo).toBe(2);
    expect(banco.erro).toContain("não deu para conferir");
  });

  it("recusa opção ou número inválido", () => {
    expect(rodar(["producao", "--esperar", "dez"]).codigo).toBe(2);
    expect(rodar(["producao", "--qualquer"]).codigo).toBe(2);
    expect(rodar(["teste"]).codigo).toBe(2);
  });
});

describe("deploy/publicar.sh espera as ligações", () => {
  const publicar = readFileSync(join(RAIZ, "deploy", "publicar.sh"), "utf8");
  it("antes de trocar o web e o worker (depois do build) e de novo antes da Evolution e do serviço de voz", () => {
    const build = publicar.indexOf("$COMPOSE build migrate web worker");
    const espera = publicar.indexOf('esperar_ligacoes "trocar o web e o worker');
    const troca = publicar.indexOf("$COMPOSE up -d --wait || voltar");
    expect(build).toBeGreaterThan(0);
    expect(espera).toBeGreaterThan(build);
    expect(troca).toBeGreaterThan(espera);
    const whatsapp = publicar.slice(publicar.indexOf("atualizar_whatsapp() {"));
    expect(whatsapp.indexOf('esperar_ligacoes "trocar${EXTRAS}"')).toBeGreaterThan(0);
    expect(whatsapp.indexOf('esperar_ligacoes "trocar${EXTRAS}"')).toBeLessThan(whatsapp.indexOf("$COMPOSE $PERFIS up -d --no-deps $EXTRAS"));
  });
  it("chama o script de ligações com o tempo pedido e aceita pular só de propósito", () => {
    expect(publicar).toContain('sh deploy/ligacoes.sh "$AMBIENTE" --esperar "$ESPERA_LIGACOES_MIN"');
    expect(publicar).toContain("--sem-esperar-ligacoes) ESPERAR_LIGACOES=nao");
    expect(publicar).toContain('--esperar-ligacoes=*) ESPERA_LIGACOES_MIN="${arg#*=}"');
  });
});
