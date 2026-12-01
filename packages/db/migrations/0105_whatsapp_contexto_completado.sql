-- Citação, marcações e "encaminhada" das mensagens de texto (01/12/2026): a Evolution manda o
-- contextInfo do texto por fora da mensagem (data.contextInfo), e o Omni só lia o de dentro — a
-- resposta citando aparecia sem o quote e os "@<id>" ficavam sem a lista de marcados. O leitor foi
-- corrigido; o job whatsapp-contexto relê na Evolution os últimos 30 dias de cada número e completa
-- o que já estava gravado, uma vez por número (esta coluna marca quando).
ALTER TABLE whatsapp_numbers ADD COLUMN contexto_completado_em timestamptz;
