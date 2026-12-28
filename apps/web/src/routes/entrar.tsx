import { caminhoDeVolta } from "@omni/core";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

import { getLoginOptions, getMe } from "../lib/session-fns.ts";

const ERROS: Record<string, string> = {
  "microsoft-recusou": "A Microsoft não autorizou o login.",
  "microsoft-desligado": "O login Microsoft ainda não foi configurado.",
  "login-invalido": "O login expirou. Tente de novo.",
  "conta-desativada": "Sua conta está desativada no Omni. Fale com a diretoria.",
  "dados-invalidos": "Confira o e-mail e o nome.",
  "interno-invalido": "Usuário ou senha não conferem.",
  "interno-bloqueado": "Muitas tentativas erradas. Espere 15 minutos e tente de novo.",
  "falha-login": "Não foi possível entrar. Tente de novo.",
};

export const Route = createFileRoute("/entrar")({
  validateSearch: z.object({
    erro: z.string().max(40).optional(),
    volta: z.string().max(2000).optional(),
    // Depois de criar a senha pelo link (0078): o usuário já preenchido.
    usuario: z.string().max(60).optional(),
    aviso: z.string().max(40).optional(),
  }),
  beforeLoad: async ({ search }) => {
    if (await getMe()) throw redirect({ href: caminhoDeVolta(search.volta) });
  },
  loader: () => getLoginOptions(),
  head: () => ({ meta: [{ title: "Entrar · Omni" }] }),
  component: Entrar,
});

/** Símbolo da Microsoft nas cores oficiais (o mesmo botão do Precifica): não muda com o tema. */
function SimboloMicrosoft() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0">
      <path fill="#f25022" d="M1 1h10v10H1z" />
      <path fill="#7fba00" d="M13 1h10v10H13z" />
      <path fill="#00a4ef" d="M1 13h10v10H1z" />
      <path fill="#ffb900" d="M13 13h10v10H13z" />
    </svg>
  );
}

function Entrar() {
  const options = Route.useLoaderData();
  const { erro, volta: voltaBruta, usuario, aviso } = Route.useSearch();
  const volta = caminhoDeVolta(voltaBruta);
  const mensagem = erro ? (ERROS[erro] ?? ERROS["falha-login"]) : null;

  return (
    <main className="flex min-h-full items-center justify-center bg-floresta px-4 py-10">
      <div className="w-full max-w-sm">
        <img
          src="/marca/filtrovali-logo-horizontal-white.png"
          alt="Filtrovali"
          className="mx-auto mb-8 h-12 w-auto"
        />
        <div className="rounded-lg bg-superficie p-6 shadow-sm">
          <h1 className="text-lg font-semibold">Entrar no Omni</h1>
          <p className="mt-1 text-muted">Use a sua conta Microsoft da Filtrovali ou o usuário que a Administração criou para você.</p>

          {aviso === "senha-criada" && !mensagem && (
            <p role="status" className="mt-4 rounded-md border border-floresta/40 bg-floresta-clara px-3 py-2 text-floresta-texto">
              Senha criada. Entre com o seu usuário e a senha nova.
            </p>
          )}
          {mensagem && (
            <p role="alert" className="mt-4 rounded-md border border-vermelho/40 px-3 py-2 text-vermelho">
              {mensagem}
            </p>
          )}

          {options.microsoft ? (
            <a
              href={volta === "/" ? "/auth/microsoft" : `/auth/microsoft?volta=${encodeURIComponent(volta)}`}
              className="mt-5 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-md border-[1.5px] border-ink bg-superficie px-4 py-2.5 font-semibold text-ink transition-colors hover:bg-superficie-2"
            >
              <SimboloMicrosoft />
              Entrar com a Microsoft
            </a>
          ) : (
            <p className="mt-5 text-muted">O login Microsoft ainda não está configurado neste ambiente.</p>
          )}

          <form method="post" action="/auth/interno" className="mt-6 border-t border-linha pt-5">
            <input type="hidden" name="volta" value={volta} />
            <p className="text-sm font-medium">Sem conta Microsoft</p>
            <label className="mt-3 block">
              <span className="text-sm font-medium">Usuário</span>
              <input
                name="login"
                required
                defaultValue={usuario ?? ""}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 w-full rounded-md border border-linha bg-superficie-2 px-3 py-2"
              />
            </label>
            <label className="mt-3 block">
              <span className="text-sm font-medium">Senha</span>
              <input
                name="senha"
                type="password"
                required
                autoFocus={Boolean(usuario)}
                autoComplete="current-password"
                className="mt-1 w-full rounded-md border border-linha bg-superficie-2 px-3 py-2"
              />
            </label>
            <button
              type="submit"
              className="mt-4 w-full rounded-md border border-floresta px-4 py-2 font-medium text-floresta-texto hover:bg-floresta-clara"
            >
              Entrar com usuário e senha
            </button>
            <a href={usuario ? `/recuperar-senha?usuario=${encodeURIComponent(usuario)}` : "/recuperar-senha"} className="mt-2 block text-xs font-medium text-floresta-texto hover:underline">
              Esqueci a senha
            </a>
          </form>

          {options.dev && (
            <form method="post" action="/auth/dev" className="mt-6 border-t border-linha pt-5">
              <input type="hidden" name="volta" value={volta} />
              <p className="rotulo text-muted">Só desenvolvimento</p>
              <label className="mt-3 block">
                <span className="text-sm font-medium">E-mail</span>
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="mt-1 w-full rounded-md border border-linha bg-superficie-2 px-3 py-2"
                />
              </label>
              <label className="mt-3 block">
                <span className="text-sm font-medium">Nome</span>
                <input
                  name="nome"
                  required
                  minLength={2}
                  autoComplete="name"
                  className="mt-1 w-full rounded-md border border-linha bg-superficie-2 px-3 py-2"
                />
              </label>
              <button
                type="submit"
                className="mt-4 w-full rounded-md border border-floresta px-4 py-2 font-medium text-floresta-texto hover:bg-floresta-clara"
              >
                Entrar sem Microsoft
              </button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-sm text-white/80">Qualidade que move o seu futuro.</p>
      </div>
    </main>
  );
}
