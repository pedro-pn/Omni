-- Índices que faltam na Evolution 2.3.7 (23/12/2026). Ela procura mensagem pelo id e pela conversa dentro
-- do JSON "key", e só tinha índice por instância: cada recibo de leitura ou edição lia todas as mensagens
-- do número (até 120 mil), e o banco passava de 90% de um núcleo. Roda a cada partida, depois das
-- migrations dela e antes de a API subir (nada escreve na tabela enquanto o índice nasce); já existindo,
-- não faz nada. As expressões são as mesmas das consultas dela: mudou uma, o índice deixa de valer.
CREATE INDEX IF NOT EXISTS "omni_message_key_id" ON "Message" ("instanceId", ("key"->>'id'));
CREATE INDEX IF NOT EXISTS "omni_message_key_remote_jid" ON "Message" ("instanceId", ("key"->>'remoteJid'), "messageTimestamp" DESC);
ANALYZE "Message";
