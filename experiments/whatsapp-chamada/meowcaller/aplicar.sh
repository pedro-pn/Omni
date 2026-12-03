#!/bin/sh
# Correções do Omni no motor de chamadas (meowcaller), aplicadas sobre a versão do go.mod.
# Copia o módulo para .meowcaller/ e aplica meowcaller/*.patch; o go.mod aponta para lá
# (replace), então um build sem este passo falha em vez de sair sem a correção.
# Trocou a versão do meowcaller no go.mod: confira se os patches ainda servem (o patch recusa
# contexto diferente) e se a correção já não veio da origem.
set -eu
cd "$(dirname "$0")/.."
command -v patch >/dev/null 2>&1 || { echo 'Falta o comando patch (apk add patch / apt install patch).' >&2; exit 1; }
versao=$(sed -n 's#^[[:space:]]*github.com/purpshell/meowcaller \(v[^[:space:]]*\).*#\1#p' go.mod | head -n 1)
[ -n "$versao" ] || { echo 'Versão do meowcaller não encontrada no go.mod.' >&2; exit 1; }
origem=$(GOFLAGS=-mod=mod go mod download -json "github.com/purpshell/meowcaller@$versao" | sed -n 's#^[[:space:]]*"Dir": "\(.*\)",*$#\1#p')
[ -d "$origem" ] || { echo "Módulo meowcaller $versao não baixado." >&2; exit 1; }
rm -rf .meowcaller
cp -R "$origem" .meowcaller
chmod -R u+w .meowcaller
for p in meowcaller/*.patch; do
  patch -d .meowcaller -p1 -s --no-backup-if-mismatch < "$p"
done
cat meowcaller/*.patch | cksum > .meowcaller/.patches-do-omni
echo "meowcaller $versao com as correções do Omni em .meowcaller/"
