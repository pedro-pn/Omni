# Retenção por tipo de dado

> 16/11/2026 (Fase 11). O job `retencao` do worker roda todo dia às 03:40 e chama
> `app.aplicar_retencao` (migration 0066), onde ficam **todos os prazos**. Com
> `RETENCAO=ensaio` (padrão) ele só conta o que apagaria e registra no log do worker
> (`"job":"retencao"`); com `RETENCAO=real` apaga. `desligada` não roda.
> Para mudar um prazo: nova migration com `CREATE OR REPLACE FUNCTION app.aplicar_retencao`.

## Em vigor (dados técnicos)

| Dado | Prazo | Como |
|---|---|---|
| Sessões de login | 30 dias depois de expirar ou ser encerrada | apaga |
| Avisos do sino | lidos: 180 dias; qualquer um: 1 ano | apaga |
| Registro dos e-mails de aviso (`notification_emails`) | 1 ano | apaga |
| Metadados das chamadas à IA (`llm_calls`, sem texto) | 1 ano | apaga |
| Registro de downloads (`audit_log` "arquivo.baixado") | 1 ano | apaga (única exceção à auditoria só de inserção) |
| Alertas de risco | 2 anos | apaga |
| Aceite do termo de uso | IP e navegador anonimizados depois de 2 anos | mantém versão, resumo (SHA-256) e data: é a prova do aceite |
| Gravações das ligações | 5 anos (ou até o dono excluir) | já em vigor desde 11/11/2026 (`CHAMADA_RETENCAO_HORAS`, `chamadas-arquivar`) |

O restante da auditoria (`audit_log`: perfis, acessos, abertura de e-mails, compartilhamentos)
**não é apagado** (é só de inserção).

## Em vigor (dados de negócio, migration 0081)

Decididos em 26/11/2026 (E15). Missão **encerrada** = inativa; os 5 anos contam da primeira data que
houver: ciclo fechado (`cycle_closed_at`), missão fechada (`closed_at`) ou inativação (`inativada_em`,
0083). O filtroAPP só manda o status das ativas, então a inativação é a data que quase sempre existe;
as que já estavam inativas em 26/11/2026 receberam a última atualização vinda do filtroAPP.

| Dado | Prazo | Como |
|---|---|---|
| Mensagens do Interno e do Gerencial, com os arquivos no SharePoint | 5 anos depois do encerramento da missão | apaga; arquivos apagados de vez pelo worker |
| Perguntas da IA da missão (e os desvios e descargas que geraram) | 5 anos depois do encerramento da missão | apaga (a verdade de desvios e descargas fica no filtroAPP) |
| E-mails ligados a missões (cabeçalho, prévia, motivo, quem abriu) | 5 anos depois do encerramento de **todas** as missões ligadas; sem ligação, 5 anos do recebimento | apaga |
| Reuniões do Teams (resumo, decisões, pendências) | igual aos e-mails | apaga |
| Mensagens do WhatsApp guardadas no Omni | 5 anos | apaga |
| E-mails e mensagens enviados pelo Omni (`mail_outbox`, `whatsapp_outbox`) | 5 anos | apaga |
| Ligações do celular (`whatsapp_call_log`, 0108: quem, quando, duração e resultado) | 5 anos (pelo início da ligação) | apaga |
| Cabeçalhos da caixa pessoal (caixa única, `mail_items`) | 1 ano depois da janela de 90 dias (455 dias) | apaga |
| Tarefas pessoais (caixa própria, fora de projeto) e anexos | 2 anos depois da desativação da pessoa (`people.deactivated_at`, marcado por gatilho) | apaga; anexos apagados de vez pelo worker |
| Transcrições e resumos das ligações | seguem a gravação (5 anos) | já em vigor |
| Tarefas de projetos, comentários e histórico | mantidos (são do projeto) | — |
| Assinatura de e-mail do Outlook (`email_signatures.signature_html` e `email_signature_images`, 0117: HTML e imagens, que podem ter a foto da pessoa) | enquanto a conta está ativa | apaga ao desativar a pessoa (gatilho em `people`); o texto da assinatura fica com a conta, como antes |
| Gatilhos de automação (`whatsapp_gatilhos` e `whatsapp_gatilho_conversas`, 0128: endereço do webhook, chave cifrada e conversas escolhidas) | enquanto a conta está ativa, ou até a pessoa excluir | apaga ao desativar a pessoa (gatilho em `people`) |
| Registro de incidentes (`incidentes`, E21) | mantido (no mínimo 5 anos, Resolução CD/ANPD nº 15/2024; sem nomes no texto) | — |
| Contatos do cliente copiados do Prisma (`prisma_contacts`, 0120: nome, cargo, empresa, e-mails e telefones) | enquanto uma missão do Omni cita o contato (contato ou pessoa de uma oportunidade da missão, participante) | o worker `prisma-comercial` apaga a cópia na rodada em que deixa de ser citada; excluído no Prisma fica só a marca, sem os dados; `aplicar_retencao` é a rede (`contatos_prisma`) |

**Arquivos no SharePoint:** a função não apaga direto. Ela põe o drive e o item de cada arquivo
vencido em `arquivos_para_apagar`, na mesma transação, e o job `retencao` apaga de vez
(`apps/worker/src/operacao/retencao.ts`). O que falhar tenta de novo na noite seguinte; depois de
5 tentativas o job falha e vira erro do sistema (Administração → Erros).

## Ligar `RETENCAO=real` na produção

1. Com a versão da 0081 no ar, conferir as contagens do ensaio na VPS:
   `docker exec omni-postgres-1 psql -U omni_owner -d omni -c "SELECT jsonb_pretty(app.aplicar_retencao(false))"`
   (ensaio não muda nada). O log do worker também mostra o resultado das 03:40 (`"job":"retencao"`).
2. Backup no B2 funcionando (em vigor desde 25/11/2026, `docs/producao/backup.md`).
3. Trocar `RETENCAO=real` no `deploy/.env.production` e publicar (`deploy/publicar.sh producao`).

## Figurinhas (0095)

As figurinhas que a pessoa cria ou guarda no Omni (`whatsapp_figurinhas`, até 1 MB cada, só ela vê) saem 2 anos depois da desativação da pessoa, como as tarefas pessoais (`app.aplicar_retencao`, chave `figurinhas`). Em "Baixar meus dados" entram só os dados de cada uma (id, tipo, tamanho, data), sem a imagem.

**Correção na 0113:** a 0108 recriou `app.aplicar_retencao` sem a regra das figurinhas; a 0113 a devolve (chave `figurinhas`, conferida em `retencao.test.ts`).

**Recentes, favoritas do celular e pastas (0119):** a mesma tabela guarda também as 8 últimas figurinhas enviadas (a que sai da fila sem estar guardada some na hora, por gatilho) e as favoritas copiadas do celular. As pastas (`whatsapp_figurinha_pastas`, só o nome e a capa) e o estado da cópia do celular (`whatsapp_figurinhas_estado`) saem junto, 2 anos depois da desativação (chave `pastas_de_figurinhas`). Em "Baixar meus dados" entram as pastas e, em cada figurinha, quando foi guardada, quando foi usada, se veio do celular e a pasta.

## Imagens de fundo das conversas (0113)

A imagem que a pessoa envia como plano de fundo das conversas (`whatsapp_fundo_imagens`, até 3 MB, só ela vê) fica enquanto algum fundo dela a usa: trocar o fundo ou aplicar outro em todos os chats apaga a imagem que ficou sem uso (gatilho `app.whatsapp_fundo_imagem_solta`). As que restarem saem 2 anos depois da desativação da pessoa (chave `imagens_de_fundo`). Em "Baixar meus dados" entram os fundos escolhidos e os dados de cada imagem (id, tipo, tamanho, data), sem a imagem.

## Avisos de novidade vistos (0115)

`novidades_vistas` guarda só qual aviso de novidade a pessoa já viu e quando (o aviso aparece uma vez por conta). Sai um ano depois de visto (chave `novidades_vistas`), ou com a pessoa (cascata), e entra em "Baixar meus dados".

## Detalhe das mensagens e conversas favoritas (0097)

`whatsapp_messages.detail` (localização, cartão de contato, GIF, visualização única) é parte da mensagem: mesmo acesso e mesmo prazo dela (5 anos), sai junto com a linha. `whatsapp_chat_favorites` (conversas favoritas de cada pessoa) sai com a conversa ou com a pessoa (cascata) e entra em "Baixar meus dados".

## Mensagens temporárias (0098)

Não é prazo de retenção: é o combinado na própria conversa do WhatsApp. Mensagem com expiração (`whatsapp_messages.expires_at`, do `contextInfo.expiration`) some do Omni quando vence, como some do WhatsApp — job `whatsapp-temporarias` a cada 10 min (`app.whatsapp_apagar_vencidas`, apaga sempre, sem o modo de ensaio da retenção), com reações, fixadas e favoritas dela; o registro do envio (`whatsapp_outbox`) fica com "[mensagem temporária]" no lugar do texto e sem o nome do arquivo. O histórico do aparelho não traz as vencidas. A Evolution guarda as mensagens dela por conta própria.

## Transcrição de mensagem de voz (0100)

`whatsapp_transcriptions` guarda o texto que a OpenAI devolveu quando alguém pediu "Transcrever" (o áudio não fica no Omni). É parte da mensagem: mesmo acesso (quem vê a conversa) e mesmo prazo (5 anos); sai com a mensagem pela FK com CASCADE, também nas temporárias. Não entra em "Baixar meus dados" (é conteúdo da conversa, como as mensagens); quem pediu fica em `created_by`.

## Conversa do WhatsApp apagada pelo dono (0126)

O dono do número pode apagar a conversa com uma pessoa antes do prazo: as mensagens (com reações, transcrições e votos) saem na hora e não voltam (`whatsapp_chats.cleared_at`). Em `whatsapp_outbox` fica só o registro do envio, sem o texto nem o nome do arquivo, até o prazo dele; em `audit_log`, `whatsapp.conversa_apagada`, sem dados do contato. A Evolution do Omni guarda a cópia dela.

## Status do WhatsApp (0101)

`whatsapp_statuses` guarda o texto (ou legenda), o tipo, a cor e quem postou dos status dos contatos e dos meus, só para o dono do número, por **24 horas** (como no WhatsApp): o job `whatsapp-temporarias` apaga os vencidos (`app.whatsapp_apagar_status_vencidos`). A foto/vídeo não fica no Omni (é lida da Evolution ao abrir). Não entra em "Baixar meus dados" (some em 24 h).
