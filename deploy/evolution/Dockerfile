# Evolution do Omni: mesma versão e mesmo patch da Evolution do Prisma
# (copiados de crm-filtrovali/infra/whatsapp/evolution em 05/11/2026; ver README.md).
# O patch evita que o Baileys anuncie presença em atualizações parciais de
# credencial, o que tirava as notificações do celular do dono do número.
FROM evoapicloud/evolution-api:v2.3.7@sha256:1bd8afc4a6cf48822e6cf02469aeae7bd35a12a6b616eacd1291926307f4d339
# CVE-2026-48063 (Baileys < 7.0.0-rc12): a trava da correção aplicada no rc.9.
COPY patch-cve-2026-48063.mjs cve-2026-48063.test.mjs /tmp/omni-cve/
RUN node /tmp/omni-cve/patch-cve-2026-48063.mjs \
    && node --check /evolution/node_modules/baileys/lib/Utils/process-message.js \
    && node /tmp/omni-cve/cve-2026-48063.test.mjs \
    && rm -r /tmp/omni-cve
COPY patch-presence.mjs presence.test.mjs /tmp/omni-presence/
RUN node /tmp/omni-presence/patch-presence.mjs \
    && node --check /evolution/node_modules/baileys/lib/Socket/socket.js \
    && node /tmp/omni-presence/presence.test.mjs \
    && rm -r /tmp/omni-presence
# Correções no código da Evolution: vão no dist/main.js, o que ela roda (`npm run start:prod` = `node dist/main`),
# e no dist/main.mjs (o mesmo código em ESM, que ninguém carrega); os testes conferem essa entrada.
# Nome da agenda do celular nos contatos que já existiam (o Omni mostrava só o número).
COPY patch-contatos.mjs contatos.test.mjs /tmp/omni-contatos/
RUN node /tmp/omni-contatos/patch-contatos.mjs \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node /tmp/omni-contatos/contatos.test.mjs \
    && rm -r /tmp/omni-contatos
# Liga o @lid ao número na lista de contatos (nome da agenda nas conversas que chegam pelo @lid).
COPY patch-lid.mjs lid.test.mjs /tmp/omni-lid/
RUN node /tmp/omni-lid/patch-lid.mjs \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node /tmp/omni-lid/lid.test.mjs \
    && rm -r /tmp/omni-lid
# Por último (os patches acima conferem o hash do main.js e do main.mjs). Chaves do app state lidas de volta com os bytes certos (sem isso: "bad decrypt" depois de reiniciar).
COPY patch-historico-ligacoes.mjs historico-ligacoes.test.mjs /tmp/omni-ligacoes/
RUN node /tmp/omni-ligacoes/patch-historico-ligacoes.mjs \
    && node --check /evolution/node_modules/baileys/lib/Utils/validate-connection.js \
    && node --check /evolution/node_modules/baileys/lib/Utils/history.js \
    && node /tmp/omni-ligacoes/historico-ligacoes.test.mjs \
    && rm -r /tmp/omni-ligacoes
COPY patch-chaves-app-state.mjs chaves-app-state.test.mjs /tmp/omni-chaves/
RUN node /tmp/omni-chaves/patch-chaves-app-state.mjs \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node /tmp/omni-chaves/chaves-app-state.test.mjs \
    && rm -r /tmp/omni-chaves
# Mídia antiga: o pedido de reenvio ao celular do dono tinha espera sem prazo (502 no Omni aos 60 s).
COPY patch-reenvio-midia.mjs reenvio-midia.test.mjs /tmp/omni-reenvio/
RUN node /tmp/omni-reenvio/patch-reenvio-midia.mjs \
    && node --check /evolution/node_modules/baileys/lib/Socket/messages-send.js \
    && node /tmp/omni-reenvio/reenvio-midia.test.mjs \
    && rm -r /tmp/omni-reenvio
# Mídia antiga, de verdade: o pedido de reenvio ao celular não saía (o código do erro vem em output.statusCode; 403 de fora) e saía com a chave em base64 lida como vazia (erro 3 do celular).
COPY patch-reenvio-pedido.mjs reenvio-pedido.test.mjs /tmp/omni-pedido/
RUN node /tmp/omni-pedido/patch-reenvio-pedido.mjs \
    && node --check /evolution/node_modules/baileys/lib/Utils/messages.js \
    && node --check /evolution/node_modules/baileys/lib/Utils/messages-media.js \
    && node -e 'import("/evolution/node_modules/baileys/lib/index.js").then(() => console.log("BAILEYS_MODULE_LOAD_OK"))' \
    && node /tmp/omni-pedido/reenvio-pedido.test.mjs \
    && rm -r /tmp/omni-pedido
# Arquivo grande sem encher a memória (até 2 GB): a cifragem espera o disco e o envio vai por https com Content-Length, como no Baileys 7.2.
# Depois do patch-reenvio-pedido, que mexe no mesmo messages-media.js.
COPY patch-midia-em-fluxo.mjs midia-em-fluxo.test.mjs /tmp/omni-midia/
RUN node /tmp/omni-midia/patch-midia-em-fluxo.mjs \
    && node --check /evolution/node_modules/baileys/lib/Utils/messages-media.js \
    && node -e 'import("/evolution/node_modules/baileys/lib/index.js").then(() => console.log("BAILEYS_MODULE_LOAD_OK"))' \
    && node /tmp/omni-midia/midia-em-fluxo.test.mjs \
    && rm -r /tmp/omni-midia
# Status: o Omni liga o readStatus (sem ele o status@broadcast nem chega); a leitura automática sai e o status não pede a foto de status@broadcast (60 s de espera na fila do número).
COPY patch-status.mjs status.test.mjs /tmp/omni-status/
RUN node /tmp/omni-status/patch-status.mjs \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node /tmp/omni-status/status.test.mjs \
    && rm -r /tmp/omni-status
# Fila de pendentes do Baileys: pede os lotes de pendentes até o fim; status que vem como <status> tratado e confirmado; um item com erro não para a fila; Meta AI lida; status vencido só confirmado; o meu status postado pelo meu @lid é meu.
# Antes da ponte (Dockerfile.chamadas e a prova de chamadas, que parte desta imagem); a ponte confere o SHA-256.
COPY patch-fila-offline.mjs fila-offline.test.mjs /tmp/omni-fila/
RUN node /tmp/omni-fila/patch-fila-offline.mjs \
    && node --check /evolution/node_modules/baileys/lib/Socket/messages-recv.js \
    && node --check /evolution/node_modules/baileys/lib/Utils/decode-wa-message.js \
    && node -e 'import("/evolution/node_modules/baileys/lib/index.js").then(() => console.log("BAILEYS_MODULE_LOAD_OK"))' \
    && node /tmp/omni-fila/fila-offline.test.mjs \
    && rm -r /tmp/omni-fila
# Figurinhas com som (o Baileys rc.9 descartava o invólucro audioStickerMessage): os campos no protobuf, o invólucro aberto, mediatype do envio e a Evolution guardando como stickerMessage com o som (e só o som por omniSomDaFigurinha).
COPY patch-figurinha-com-som.mjs figurinha-com-som.test.mjs /tmp/omni-som/
RUN node /tmp/omni-som/patch-figurinha-com-som.mjs \
    && node --check /evolution/node_modules/baileys/WAProto/index.js \
    && node --check /evolution/node_modules/baileys/lib/Utils/messages.js \
    && node --check /evolution/node_modules/baileys/lib/Socket/messages-send.js \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node -e 'import("/evolution/node_modules/baileys/lib/index.js").then(() => console.log("BAILEYS_MODULE_LOAD_OK"))' \
    && node /tmp/omni-som/figurinha-com-som.test.mjs \
    && rm -r /tmp/omni-som
# Grupo renomeado: o aviso saía com um nome de evento que o webhook não aceita (o Omni ficava com o nome antigo).
COPY patch-nome-do-grupo.mjs nome-do-grupo.test.mjs /tmp/omni-grupo/
RUN node /tmp/omni-grupo/patch-nome-do-grupo.mjs \
    && node --check /evolution/dist/main.js && node --check /evolution/dist/main.mjs \
    && node /tmp/omni-grupo/nome-do-grupo.test.mjs \
    && rm -r /tmp/omni-grupo
# Teto no cache das chaves do Signal: postar status para uma agenda grande punha todas na memória e derrubava a Evolution.
COPY patch-cache-das-chaves.mjs cache-das-chaves.test.mjs /tmp/omni-cache/
RUN node /tmp/omni-cache/patch-cache-das-chaves.mjs \
    && node --check /evolution/node_modules/baileys/lib/Utils/auth-utils.js \
    && node /tmp/omni-cache/cache-das-chaves.test.mjs \
    && node -e 'import("/evolution/node_modules/baileys/lib/index.js").then(() => console.log("BAILEYS_MODULE_LOAD_OK"))' \
    && rm -r /tmp/omni-cache
# Índices do banco da Evolution, criados na partida (indices.sql).
COPY indices.sql /evolution/omni-indices.sql
LABEL com.filtrovali.patch="baileys-partial-credential-presence-1"
LABEL com.filtrovali.patch-figurinha-som="baileys-sound-sticker-1"
LABEL com.filtrovali.patch-status="evolution-status-no-autoread-3"
LABEL com.filtrovali.patch-fila="baileys-offline-queue-4"
LABEL com.filtrovali.patch-contatos="evolution-contact-names-2"
LABEL com.filtrovali.patch-lid="evolution-lid-mapping-2"
LABEL com.filtrovali.patch-ligacoes="historico-ligacoes-1"
LABEL com.filtrovali.patch-reenvio-midia="baileys-media-retry-timeout-1"
LABEL com.filtrovali.patch-reenvio-pedido="baileys-media-retry-request-1"
LABEL com.filtrovali.patch-midia-em-fluxo="baileys-media-streaming-1"
LABEL com.filtrovali.patch-nome-do-grupo="evolution-group-rename-1"
LABEL com.filtrovali.patch-cache="baileys-signal-cache-limit-1"
LABEL com.filtrovali.indices="evolution-message-key-1"
LABEL com.filtrovali.app="omni"
# Trava do Omni: não sobe sem chave geral forte nem sem senha do banco (o compose
# de produção não pode exigir as variáveis fora do perfil "whatsapp").
ENTRYPOINT ["/bin/bash", "-c", "if [ ${#AUTHENTICATION_API_KEY} -lt 32 ]; then echo 'AUTHENTICATION_API_KEY ausente ou curta (mínimo 32)'; exit 1; fi; case \"$DATABASE_CONNECTION_URI\" in *evolution:@*) echo 'senha do banco da Evolution ausente'; exit 1;; esac; . ./Docker/scripts/deploy_database.sh && { npx prisma db execute --schema ./prisma/postgresql-schema.prisma --file /evolution/omni-indices.sql || echo 'Índices do Omni não criados: a Evolution sobe sem eles'; } && npm run start:prod"]
