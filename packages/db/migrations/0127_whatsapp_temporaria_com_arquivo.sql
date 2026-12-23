-- Mensagem temporária vencida que era um arquivo enviado pelo Omni (23/12/2026).
--
-- A limpeza (0098) tirava só o nome do arquivo do registro de envio, e whatsapp_outbox_arquivo_completo
-- (0030) exige nome, tipo e tamanho juntos: a função falhava inteira e nenhuma vencida era apagada, a cada
-- 10 min. Agora o nome vira "[arquivo]" (o tamanho fica, para os alertas de risco), como na 0126.
-- Mesma função da 0098; só a linha do whatsapp_outbox muda. As que ficaram para trás saem na próxima rodada.

CREATE OR REPLACE FUNCTION app.whatsapp_apagar_vencidas() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE n integer;
  BEGIN
    CREATE TEMP TABLE IF NOT EXISTS vencidas (chat_id uuid, wa_id text) ON COMMIT DROP;
    DELETE FROM vencidas;
    INSERT INTO vencidas SELECT chat_id, wa_id FROM whatsapp_messages WHERE expires_at < now() LIMIT 5000;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RETURN 0; END IF;
    DELETE FROM whatsapp_reactions r USING vencidas v WHERE r.chat_id = v.chat_id AND r.wa_id = v.wa_id;
    DELETE FROM whatsapp_pinned_messages p USING vencidas v WHERE p.chat_id = v.chat_id AND p.wa_id = v.wa_id;
    DELETE FROM whatsapp_message_flags f USING vencidas v WHERE f.chat_id = v.chat_id AND f.wa_id = v.wa_id;
    UPDATE whatsapp_outbox o SET body = '[mensagem temporária]', file_name = CASE WHEN o.file_name IS NOT NULL THEN '[arquivo]' END FROM vencidas v WHERE o.chat_id = v.chat_id AND o.wa_id = v.wa_id;
    DELETE FROM whatsapp_messages m USING vencidas v WHERE m.chat_id = v.chat_id AND m.wa_id = v.wa_id;
    -- A prévia volta à última mensagem que ficou (ou some, se não ficou nenhuma).
    UPDATE whatsapp_chats c
       SET last_message_at = u.sent_at,
           last_preview = CASE WHEN u.sent_at IS NULL THEN NULL ELSE left(coalesce(u.body, CASE u.kind WHEN 'imagem' THEN '[imagem]' WHEN 'video' THEN '[vídeo]' WHEN 'audio' THEN '[áudio]'
                              WHEN 'documento' THEN coalesce('[arquivo] ' || u.file_name, '[arquivo]') WHEN 'figurinha' THEN '[figurinha]'
                              WHEN 'localizacao' THEN '[localização]' WHEN 'contato' THEN '[contato]' ELSE '[mensagem]' END), 160) END
      FROM (SELECT DISTINCT chat_id FROM vencidas) a
      LEFT JOIN LATERAL (SELECT sent_at, body, kind, file_name FROM whatsapp_messages m
                          WHERE m.chat_id = a.chat_id AND m.kind <> 'outro' AND m.deleted_at IS NULL ORDER BY m.sent_at DESC LIMIT 1) u ON true
     WHERE c.id = a.chat_id;
    RETURN n;
  END $$;
