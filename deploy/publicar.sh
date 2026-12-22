#!/bin/sh
# Publicação repetível do Omni na VPS, com conferência depois e volta automática (pilar 3.4).
#
# Uso, na pasta do repositório na VPS:
#   deploy/publicar.sh staging                 # publica origin/master no staging
#   deploy/publicar.sh producao                # publica origin/master na produção
#   deploy/publicar.sh producao <commit>       # publica um commit específico (ex.: voltar versão)
#   deploy/publicar.sh producao --sem-backup   # pula a cópia local do banco (só em emergência)
#   deploy/publicar.sh producao --encerrar-manutencao   # publica durante a manutenção manual e a encerra
#   deploy/publicar.sh producao --recriar-whatsapp      # reconstrói também a Evolution e o serviço de voz
#   deploy/publicar.sh producao --forcar                # publica de novo mesmo já estando na versão pedida
#   deploy/publicar.sh producao --esperar-ligacoes=30   # espera as ligações em andamento no máximo 30 min (padrão 120)
#   deploy/publicar.sh producao --sem-esperar-ligacoes  # troca os serviços mesmo com ligação em andamento (emergência)
#   OMNI_DIR=~/apps/Omni sh /tmp/publicar.sh producao   # rodando de uma cópia do script
#
# Passos: confere a árvore limpa → liga o banco se o staging estiver parado → backup do banco → guarda as imagens atuais → leva o código ao
# commit pedido → build com a versão → espera as ligações em andamento → migrations → web e worker →
# confere /api/saude (status ok e
# versão nova) → WhatsApp: Evolution (perfil whatsapp) e serviço de voz (perfil chamadas), só se já
# rodam neste ambiente e só se o código deles mudou ou a imagem do compose é outra (o build vai junto
# com o do web, antes de qualquer troca; a troca, depois da conferência e de esperar as ligações de
# novo). Se a conferência falhar, volta o código e as imagens anteriores e sai com erro.
# Ligações (deploy/ligacoes.sh): trocar o web, a Evolution ou o serviço de voz derruba a ligação do
# WhatsApp feita pelo Omni. Antes de cada troca o script espera não haver ligação em andamento (até
# 120 min); se o tempo acabar, desiste sem trocar nada (ou, na troca do WhatsApp, deixa a Evolution e
# o serviço de voz na versão anterior) e sai com erro. O build vem antes da espera e não derruba nada.
# As migrations só avançam: se a versão nova aplicou migration, a volta avisa e o banco precisa ser
# restaurado do backup feito no passo 2 (docs/producao/deploy.md, "Voltar uma versão").
set -eu

AMBIENTE="${1:?ambiente: staging ou producao}"
shift
ALVO="origin/master"
BACKUP=sim
ENCERRAR_MANUTENCAO=nao
RECRIAR_WHATSAPP=nao
FORCAR=nao
ESPERAR_LIGACOES=sim
ESPERA_LIGACOES_MIN=120
for arg in "$@"; do
  case "$arg" in
    --sem-backup) BACKUP=nao ;;
    --sem-esperar-ligacoes) ESPERAR_LIGACOES=nao ;;
    --esperar-ligacoes=*) ESPERA_LIGACOES_MIN="${arg#*=}" ;;
    --encerrar-manutencao) ENCERRAR_MANUTENCAO=sim ;;
    --recriar-whatsapp) RECRIAR_WHATSAPP=sim ;;
    --forcar) FORCAR=sim ;;
    *) ALVO="$arg" ;;
  esac
done

case "$ESPERA_LIGACOES_MIN" in
  ''|*[!0-9]*) echo "--esperar-ligacoes=<minutos>, em número inteiro" >&2; exit 2 ;;
esac

case "$AMBIENTE" in
  staging) PROJETO=omni-staging; ENVFILE=deploy/.env.staging; PORTA_PADRAO=8085 ;;
  producao) PROJETO=omni; ENVFILE=deploy/.env.production; PORTA_PADRAO=8084 ;;
  *) echo "ambiente desconhecido: $AMBIENTE (use staging ou producao)" >&2; exit 2 ;;
esac

# OMNI_DIR: pasta do repositório, para rodar o script de uma cópia (ex.: a primeira publicação,
# quando a pasta ainda está num commit sem o script).
cd "${OMNI_DIR:-$(dirname "$0")/..}"
[ -f "$ENVFILE" ] || { echo "faltando $ENVFILE" >&2; exit 2; }
# Um ambiente por pasta (E07): publicar troca o commit da pasta, então produção e staging na mesma
# pasta se atropelam. Produção em ~/apps/Omni (só .env.production), staging em ~/apps/Omni-staging
# (só .env.staging).
case "$AMBIENTE" in
  staging) OUTRO=deploy/.env.production ;;
  producao) OUTRO=deploy/.env.staging ;;
esac
if [ -f "$OUTRO" ]; then
  echo "esta pasta também tem $OUTRO: produção e staging precisam de pastas separadas" >&2
  echo "(produção em ~/apps/Omni, staging em ~/apps/Omni-staging; docs/producao/deploy.md, seção 3.3)" >&2
  exit 2
fi
PORTA="$(grep -E '^OMNI_WEB_PORT=' "$ENVFILE" | cut -d= -f2 || true)"
PORTA="${PORTA:-$PORTA_PADRAO}"
SAUDE="http://172.17.0.1:${PORTA}/api/saude"
COMPOSE="docker compose -p ${PROJETO} -f deploy/docker-compose.prod.yml --env-file ${ENVFILE}"
REGISTRO="${HOME}/omni-publicacoes.log"

registrar() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ${AMBIENTE} $*" | tee -a "$REGISTRO"; }

# Manutenção manual ligada (deploy/manutencao.sh, E24): publicar sobe o web e o worker e a encerraria
# sem querer (ex.: no meio de uma restauração). Só com --encerrar-manutencao.
SINAL="${HOME}/omni-manutencao-${AMBIENTE}"
if [ -f "$SINAL" ] && [ "$ENCERRAR_MANUTENCAO" != sim ]; then
  echo "manutenção ligada desde: $(cat "$SINAL")" >&2
  echo "publicar encerraria a manutenção; termine com deploy/manutencao.sh ${AMBIENTE} off ou use --encerrar-manutencao" >&2
  exit 1
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "há mudanças locais no repositório da VPS; publique só o que está no Git" >&2
  git status --short --untracked-files=no >&2
  exit 1
fi

ANTERIOR="$(git rev-parse HEAD)"
git fetch --quiet origin
NOVO="$(git rev-parse "${ALVO}^{commit}")"
CURTO_ANT="$(echo "$ANTERIOR" | cut -c1-7)"
CURTO_NOVO="$(echo "$NOVO" | cut -c1-7)"

# Já publicado: a pasta está no commit pedido e o web no ar responde com essa versão e saúde ok.
# Nada a fazer (sem backup, sem build, sem reiniciar). --forcar ou --recriar-whatsapp publicam assim mesmo.
if [ "$NOVO" = "$ANTERIOR" ] && [ "$FORCAR" = nao ] && [ "$RECRIAR_WHATSAPP" = nao ]; then
  case "$(wget -qO- "$SAUDE" 2>/dev/null || true)" in
    *'"status":"ok"'*"\"versao\":\"${NOVO}\""*)
      echo "${AMBIENTE} já está em ${CURTO_NOVO} (o mesmo de ${ALVO}) e no ar com saúde ok: nada a publicar."
      echo "para publicar de novo assim mesmo: deploy/publicar.sh ${AMBIENTE} --forcar"
      exit 0 ;;
  esac
fi

registrar "início ${CURTO_ANT} → ${CURTO_NOVO}"

# O staging costuma ficar parado: liga o banco antes do backup (o resto sobe no fim, com a versão
# nova). Só o que está parado, para não recriar o que já roda. Na produção, banco parado é problema:
# a publicação para no backup.
if [ "$AMBIENTE" = staging ] && [ -z "$($COMPOSE ps --status running -q postgres 2>/dev/null || true)" ]; then
  registrar "banco parado: ligando"
  $COMPOSE up -d --wait postgres || { registrar "falhou: ligar o banco"; exit 1; }
fi

# 2. Backup antes de qualquer migration.
if [ "$BACKUP" = sim ]; then
  sh deploy/backup.sh "$PROJETO" "$ENVFILE" >/dev/null || { registrar "falhou: backup"; exit 1; }
fi

# 3. Guarda as imagens em uso para poder voltar sem rebuild.
for s in web worker migrate; do
  docker image inspect "${PROJETO}-${s}:latest" >/dev/null 2>&1 && docker tag "${PROJETO}-${s}:latest" "${PROJETO}-${s}:${CURTO_ANT}"
done
MIG_ANTES="$($COMPOSE exec -T postgres psql -U postgres -d omni -Atc 'SELECT count(*) FROM schema_migrations' 2>/dev/null || echo '?')"

voltar() {
  registrar "conferência falhou em ${CURTO_NOVO}; voltando para ${CURTO_ANT}"
  git checkout --quiet --detach "$ANTERIOR"
  for s in web worker migrate; do
    docker image inspect "${PROJETO}-${s}:${CURTO_ANT}" >/dev/null 2>&1 && docker tag "${PROJETO}-${s}:${CURTO_ANT}" "${PROJETO}-${s}:latest"
  done
  OMNI_VERSAO="$ANTERIOR" $COMPOSE up -d --no-build --wait web worker || true
  MIG_DEPOIS="$($COMPOSE exec -T postgres psql -U postgres -d omni -Atc 'SELECT count(*) FROM schema_migrations' 2>/dev/null || echo '?')"
  if [ "$MIG_ANTES" != "$MIG_DEPOIS" ]; then
    registrar "ATENÇÃO: a versão nova aplicou migration (${MIG_ANTES} → ${MIG_DEPOIS}); restaure o backup de antes do deploy"
  fi
  registrar "voltou para ${CURTO_ANT}"
  exit 1
}

# 4–6. Código, build com a versão, migrations e serviços.
git checkout --quiet --detach "$NOVO"
export OMNI_VERSAO="$NOVO"

# WhatsApp (perfis do compose, que o "up" sem perfil não toca): Evolution e serviço de voz entram
# só se já rodam aqui e se mudaram — código entre as versões, imagem pedida no compose diferente da
# que está rodando, ou --recriar-whatsapp.
EXTRAS=""
PERFIS=""
mudou_extra() { # serviço, prefixo da imagem, perfis ("--profile …"), caminhos…
  svc="$1"; prefixo="$2"; perfis="$3"; shift 3
  id="$($COMPOSE $perfis ps -q "$svc" 2>/dev/null || true)"
  [ -n "$id" ] || return 1
  [ "$RECRIAR_WHATSAPP" = sim ] && return 0
  git diff --quiet "$ANTERIOR" "$NOVO" -- "$@" || return 0
  # A lista traz também as dependências (Redis, Postgres): só a imagem do próprio serviço.
  pedida="$($COMPOSE $perfis config --images "$svc" 2>/dev/null | grep "^${prefixo}:" | head -1)"
  rodando="$(docker inspect -f '{{.Config.Image}}' "$id" 2>/dev/null || true)"
  [ -n "$pedida" ] && [ "$pedida" != "$rodando" ]
}
# O serviço de voz depende da Evolution: os comandos dele levam os dois perfis.
if mudou_extra evolution omni-evolution "--profile whatsapp" deploy/evolution experiments/whatsapp-chamada/evolution-bridge; then
  EXTRAS="$EXTRAS evolution"; PERFIS="--profile whatsapp"
fi
if mudou_extra voz omni-chamadas-voz "--profile whatsapp --profile chamadas" experiments/whatsapp-chamada ':(exclude)experiments/whatsapp-chamada/evolution-bridge'; then
  EXTRAS="$EXTRAS voz"; PERFIS="--profile whatsapp --profile chamadas"
fi

if ! $COMPOSE build migrate web worker; then registrar "falhou: build"; git checkout --quiet --detach "$ANTERIOR"; exit 1; fi
if [ -n "$EXTRAS" ] && ! $COMPOSE $PERFIS build $EXTRAS; then registrar "falhou: build de${EXTRAS}"; git checkout --quiet --detach "$ANTERIOR"; exit 1; fi

# Ligação em andamento pelo Omni: espera terminar antes de trocar (deploy/ligacoes.sh). O script de
# ligações é o da versão nova (a pasta já está nela).
esperar_ligacoes() { # o que vai ser trocado, para o registro
  if [ "$ESPERAR_LIGACOES" = nao ]; then
    registrar "sem esperar ligações em andamento (--sem-esperar-ligacoes): $1"
    return 0
  fi
  r=0
  OMNI_DIR="$PWD" sh deploy/ligacoes.sh "$AMBIENTE" --esperar "$ESPERA_LIGACOES_MIN" || r=$?
  case "$r" in
    0) return 0 ;;
    1) registrar "ligação em andamento depois de ${ESPERA_LIGACOES_MIN} min: não foi feito: $1" ;;
    *) registrar "não deu para conferir as ligações em andamento: não foi feito: $1 (para não conferir: --sem-esperar-ligacoes)" ;;
  esac
  return 1
}
# Desistiu antes de trocar: nada mudou no ar. Volta o código e as etiquetas das imagens (o build já
# apontou o latest para as novas; um "up" qualquer depois subiria a versão não conferida).
desistir() {
  git checkout --quiet --detach "$ANTERIOR"
  for s in web worker migrate; do
    docker image inspect "${PROJETO}-${s}:${CURTO_ANT}" >/dev/null 2>&1 && docker tag "${PROJETO}-${s}:${CURTO_ANT}" "${PROJETO}-${s}:latest"
  done
  registrar "desistiu: continua no ar ${CURTO_ANT}; publique de novo quando não houver ligação"
  exit 1
}
esperar_ligacoes "trocar o web e o worker por ${CURTO_NOVO}" || desistir
$COMPOSE up -d --wait || voltar

# WhatsApp depois do web conferido: o número cai por alguns segundos e reconecta sozinho (sem QR).
atualizar_whatsapp() {
  [ -n "$EXTRAS" ] || return 0
  # Uma ligação pode ter começado depois da primeira espera: espera de novo.
  if ! esperar_ligacoes "trocar${EXTRAS}"; then
    registrar "ATENÇÃO: ${CURTO_NOVO} está no ar, mas${EXTRAS} ficou na versão anterior; quando não houver ligação: deploy/publicar.sh ${AMBIENTE} --recriar-whatsapp"
    return 1
  fi
  if $COMPOSE $PERFIS up -d --no-deps $EXTRAS; then
    registrar "atualizado:${EXTRAS}"
  else
    registrar "ATENÇÃO: falhou ao subir${EXTRAS}; o WhatsApp pode estar fora (docker compose${PERFIS} up -d${EXTRAS})"
    return 1
  fi
}

# 7. Conferência: a versão nova responde e o banco está ok.
i=0
while [ $i -lt 30 ]; do
  RESP="$(wget -qO- "$SAUDE" 2>/dev/null || true)"
  case "$RESP" in
    *'"status":"ok"'*"\"versao\":\"${NOVO}\""*)
      registrar "publicado ${CURTO_NOVO} (saúde ok)"
      if [ -f "$SINAL" ]; then rm -f "$SINAL"; registrar "manutenção encerrada pela publicação"; fi
      atualizar_whatsapp || exit 1
      exit 0 ;;
  esac
  i=$((i + 1))
  sleep 2
done
voltar
