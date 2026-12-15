-- Resposta da Meta AI no WhatsApp (15/12/2026): quem a encaminhava para uma conversa mandava um
-- formato próprio (botForwardedMessage → richResponseMessage) que aparecia como "Mensagem que o Omni
-- ainda não mostra". O leitor passou a ler o texto e as fontes citadas (detail.metaAi). As que já
-- estavam gravadas como "outro": o job whatsapp-contexto relê os últimos 30 dias de cada número mais
-- uma vez e completa (completarConteudo, só "outro" → "texto"), como na 0121.
UPDATE whatsapp_numbers SET contexto_completado_em = NULL WHERE contexto_completado_em IS NOT NULL;
