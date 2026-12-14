-- Mensagens de empresa com botões ou lista (14/12/2026): robô de atendimento que manda o menu em
-- botões (buttonsMessage) ou lista (listMessage) aparecia como "Mensagem que o Omni ainda não mostra",
-- e só dava para responder pelo celular. O leitor passou a ler o texto e as opções (detail.empresa) e a
-- opção tocada no celular (vira texto citando a mensagem). As que já estavam gravadas como "outro":
-- o job whatsapp-contexto relê os últimos 30 dias de cada número mais uma vez e completa
-- (completarConteudo, só "outro" → "texto").
UPDATE whatsapp_numbers SET contexto_completado_em = NULL WHERE contexto_completado_em IS NOT NULL;
