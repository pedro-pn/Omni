#!/bin/sh
# Ligações do WhatsApp em andamento pelo Omni (02/12/2026). Uma ligação cai se a Evolution ou o
# serviço de voz reiniciarem, e também se o web ficar fora por mais de 20 s: o serviço de voz encerra
# a linha que deixa de ser renovada, e quem renova é o web. Por isso o publicar.sh espera por aqui
# antes de trocar os serviços.
#
# Uso, na pasta do repositório na VPS:
#   deploy/ligacoes.sh producao                  # quantas ligações estão em andamento agora
#   deploy/ligacoes.sh producao --esperar 120    # espera não haver nenhuma (no máximo 120 min)
#
# Saída: 0 sem ligação (ou depois que todas terminaram); 1 com ligação em andamento (sem --esperar)
# ou se o tempo acabou com ligação em andamento; 2 se não deu para conferir. Sem o serviço de voz
# no ar, ninguém liga pelo Omni: 0.
# Conta pelo banco: ligação sem fim registrado (o serviço de voz avisa o fim ao web e repete até o
# Omni gravar), começada nas últimas 6 h — uma ligação "presa" por falha não segura a publicação
# para sempre. Só o número de ligações aparece; quem fala com quem, não.
set -eu

AMBIENTE="${1:?ambiente: staging ou producao}"
shift
ESPERAR=nao
MAX_MIN=120
INTERVALO=10
while [ $# -gt 0 ]; do
  case "$1" in
    --esperar)
      ESPERAR=sim
      if [ $# -gt 1 ] && [ "${2#-}" = "$2" ]; then MAX_MIN="$2"; shift; fi ;;
    --intervalo) INTERVALO="${2:?segundos}"; shift ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
  shift
done
case "${MAX_MIN}${INTERVALO}" in
  *[!0-9]*) echo "minutos e segundos em números inteiros" >&2; exit 2 ;;
esac

case "$AMBIENTE" in
  staging) PROJETO=omni-staging; ENVFILE=deploy/.env.staging ;;
  producao) PROJETO=omni; ENVFILE=deploy/.env.production ;;
  *) echo "ambiente desconhecido: $AMBIENTE (use staging ou producao)" >&2; exit 2 ;;
esac
cd "${OMNI_DIR:-$(dirname "$0")/..}"
COMPOSE="docker compose -p ${PROJETO} -f deploy/docker-compose.prod.yml --env-file ${ENVFILE}"
hora() { date -u +%H:%M:%S; }

if [ -z "$($COMPOSE --profile whatsapp --profile chamadas ps -q voz 2>/dev/null || true)" ]; then
  echo "serviço de voz fora do ar em ${AMBIENTE}: nenhuma ligação pelo Omni"
  exit 0
fi

contar() {
  $COMPOSE exec -T postgres psql -U postgres -d omni -Atc \
    "SELECT count(*) FROM whatsapp_calls WHERE ended_at IS NULL AND state <> 'encerrada' AND created_at > now() - interval '6 hours'" \
    2>/dev/null || true
}
plural() { if [ "$1" = 1 ]; then echo "1 ligação"; else echo "$1 ligações"; fi; }

inicio="$(date +%s)"
ultimo_aviso=0
while :; do
  n="$(contar | tr -d '[:space:]')"
  case "$n" in
    ''|*[!0-9]*) echo "não deu para conferir as ligações em andamento (banco fora do ar?)" >&2; exit 2 ;;
  esac
  if [ "$n" = 0 ]; then
    if [ "$ultimo_aviso" != 0 ]; then echo "$(hora) as ligações terminaram"; else echo "nenhuma ligação em andamento"; fi
    exit 0
  fi
  if [ "$ESPERAR" = nao ]; then
    echo "$(plural "$n") em andamento"
    exit 1
  fi
  agora="$(date +%s)"
  passou=$((agora - inicio))
  if [ "$passou" -ge $((MAX_MIN * 60)) ]; then
    echo "$(hora) $(plural "$n") ainda em andamento depois de ${MAX_MIN} min" >&2
    exit 1
  fi
  # Avisa na primeira vez e a cada 5 min.
  if [ "$ultimo_aviso" = 0 ] || [ $((agora - ultimo_aviso)) -ge 300 ]; then
    echo "$(hora) $(plural "$n") em andamento: esperando terminar (até ${MAX_MIN} min; já se passaram $((passou / 60)) min)"
    ultimo_aviso="$agora"
  fi
  sleep "$INTERVALO"
done
