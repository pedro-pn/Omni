-- WhatsApp como o WhatsApp Web, bloco 2 (30/11/2026): controle da conversa.
-- Silenciar (até quando; 'infinity' = sempre), mensagens temporárias (24 h, 7 ou 90 dias) e
-- bloqueio, por conversa do número (o WhatsApp guarda na conta: vale para o dono do número). O
-- worker lê do celular as silenciadas e os bloqueados; o dono muda pelo Omni pelas funções abaixo.
ALTER TABLE whatsapp_chats
  ADD COLUMN muted_until timestamptz,
  ADD COLUMN ephemeral_seconds integer CHECK (ephemeral_seconds IS NULL OR ephemeral_seconds IN (86400, 604800, 7776000)),
  ADD COLUMN blocked_at timestamptz;

-- Mensagem temporária: some do Omni quando vence (job whatsapp-temporarias), como some do WhatsApp.
ALTER TABLE whatsapp_messages ADD COLUMN expires_at timestamptz;
CREATE INDEX whatsapp_messages_vencem ON whatsapp_messages (expires_at) WHERE expires_at IS NOT NULL;

-- Mensagem nova com a expiração (a versão da 0097, sem ela, sai).
DROP FUNCTION app.whatsapp_registrar_mensagem(text, text, text, boolean, text, text, boolean, text, text, text, text, text, timestamptz, text, text, text, boolean, text[], jsonb);
CREATE FUNCTION app.whatsapp_registrar_mensagem(
  p_instancia text, p_chat_jid text, p_lid text, p_grupo boolean, p_telefone text, p_wa_id text, p_de_mim boolean,
  p_autor_jid text, p_autor_nome text, p_tipo text, p_texto text, p_arquivo text, p_em timestamptz,
  p_citada_wa_id text DEFAULT NULL, p_citada_texto text DEFAULT NULL, p_citada_autor text DEFAULT NULL, p_encaminhada boolean DEFAULT false,
  p_mencoes text[] DEFAULT '{}',
  p_detalhe jsonb DEFAULT NULL,
  p_expiracao integer DEFAULT NULL
) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_number uuid;
    v_chat uuid;
    v_nova boolean;
    v_detalhe jsonb := CASE WHEN jsonb_typeof(p_detalhe) = 'object' AND octet_length(p_detalhe::text) <= 4096 THEN p_detalhe END;
    v_previa text := left(coalesce(p_texto, CASE WHEN v_detalhe ? 'visualizacaoUnica' THEN '[visualização única]' WHEN v_detalhe ? 'gif' THEN '[GIF]' END, CASE p_tipo WHEN 'imagem' THEN '[imagem]' WHEN 'video' THEN '[vídeo]' WHEN 'audio' THEN '[áudio]'
                                                        WHEN 'documento' THEN coalesce('[arquivo] ' || p_arquivo, '[arquivo]') WHEN 'figurinha' THEN '[figurinha]'
                                                        WHEN 'localizacao' THEN '[localização]' WHEN 'contato' THEN '[contato]' ELSE '[mensagem]' END), 160);
  BEGIN
    SELECT id INTO v_number FROM whatsapp_numbers WHERE instance_name = p_instancia AND status <> 'removido';
    IF v_number IS NULL THEN RETURN false; END IF;
    v_chat := app.whatsapp_conversa(v_number, p_chat_jid, p_lid, p_grupo, p_telefone, CASE WHEN NOT p_de_mim THEN p_autor_nome END);
    INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, author_jid, author_name, kind, body, file_name, sent_at, status,
                                   quoted_wa_id, quoted_body, quoted_author, forwarded, mentions, detail, expires_at)
         VALUES (v_chat, p_wa_id, p_de_mim, p_autor_jid, p_autor_nome, p_tipo, left(p_texto, 4096), left(p_arquivo, 255), p_em, CASE WHEN p_de_mim THEN 'enviada' END,
                 left(p_citada_wa_id, 128), left(p_citada_texto, 300), left(p_citada_autor, 128), coalesce(p_encaminhada, false),
                 coalesce((SELECT array_agg(m) FROM (SELECT DISTINCT m FROM unnest(p_mencoes) m WHERE m ~ '^\d{5,20}@(s\.whatsapp\.net|lid)$' LIMIT 50) x), '{}'),
                 v_detalhe,
                 CASE WHEN p_expiracao > 0 AND p_expiracao <= 7776000 THEN p_em + make_interval(secs => p_expiracao) END)
    ON CONFLICT (chat_id, wa_id) DO NOTHING;
    GET DIAGNOSTICS v_nova = ROW_COUNT;
    IF v_nova THEN
      -- Mensagem que o Omni não sabe mostrar ("outro") não muda a ordem nem a prévia da conversa.
      UPDATE whatsapp_chats SET last_message_at = p_em, last_preview = v_previa
       WHERE id = v_chat AND p_tipo <> 'outro' AND (last_message_at IS NULL OR last_message_at <= p_em);
      -- Mensagem com expiração: a conversa está com mensagens temporárias (vale a mais nova).
      IF p_expiracao IN (86400, 604800, 7776000) THEN
        UPDATE whatsapp_chats SET ephemeral_seconds = p_expiracao WHERE id = v_chat AND ephemeral_seconds IS DISTINCT FROM p_expiracao;
      END IF;
      PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', v_chat)::text);
    END IF;
    RETURN v_nova;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_registrar_mensagem(text, text, text, boolean, text, text, boolean, text, text, text, text, text, timestamptz, text, text, text, boolean, text[], jsonb, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_registrar_mensagem(text, text, text, boolean, text, text, boolean, text, text, text, text, text, timestamptz, text, text, text, boolean, text[], jsonb, integer) TO omni_app;

-- Ligou ou desligou as temporárias (aviso do WhatsApp na conversa; 0 = desligou).
CREATE FUNCTION app.whatsapp_registrar_temporarias(p_instancia text, p_chat_jid text, p_lid text, p_segundos integer)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_chat uuid; v_number uuid;
  BEGIN
    SELECT chat, numero INTO v_chat, v_number FROM app.whatsapp_conversa_existente(p_instancia, p_chat_jid, p_lid);
    IF v_chat IS NULL THEN RETURN; END IF;
    UPDATE whatsapp_chats SET ephemeral_seconds = CASE WHEN p_segundos IN (86400, 604800, 7776000) THEN p_segundos END WHERE id = v_chat;
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', v_chat, 'status', true)::text);
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_registrar_temporarias(text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_registrar_temporarias(text, text, text, integer) TO omni_app;

-- O dono do número ajusta a conversa pelo Omni (o Omni manda ao WhatsApp antes, pela ponte).
CREATE FUNCTION app.whatsapp_ajustar_conversa(p_chat uuid, p_campo text, p_ate timestamptz, p_segundos integer, p_bloqueada boolean)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_number uuid;
  BEGIN
    SELECT c.number_id INTO v_number FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id
     WHERE c.id = p_chat AND n.owner_person_id = app.current_person_id() AND n.status <> 'removido';
    IF v_number IS NULL THEN RETURN false; END IF;
    IF p_campo = 'silenciar' THEN
      UPDATE whatsapp_chats SET muted_until = p_ate WHERE id = p_chat;
    ELSIF p_campo = 'temporarias' THEN
      UPDATE whatsapp_chats SET ephemeral_seconds = CASE WHEN p_segundos IN (86400, 604800, 7776000) THEN p_segundos END WHERE id = p_chat;
    ELSIF p_campo = 'bloqueio' THEN
      UPDATE whatsapp_chats SET blocked_at = CASE WHEN p_bloqueada THEN now() END WHERE id = p_chat AND NOT is_group;
    ELSE
      RETURN false;
    END IF;
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', p_chat, 'status', true)::text);
    RETURN true;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_ajustar_conversa(uuid, text, timestamptz, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_ajustar_conversa(uuid, text, timestamptz, integer, boolean) TO omni_app;

-- Apaga as mensagens temporárias vencidas (e o que se liga a elas), tira o texto do registro de
-- envio delas e acerta a prévia das conversas. Para o worker (job whatsapp-temporarias).
CREATE FUNCTION app.whatsapp_apagar_vencidas() RETURNS integer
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
    UPDATE whatsapp_outbox o SET body = '[mensagem temporária]', file_name = NULL FROM vencidas v WHERE o.chat_id = v.chat_id AND o.wa_id = v.wa_id;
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
REVOKE ALL ON FUNCTION app.whatsapp_apagar_vencidas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_apagar_vencidas() TO omni_worker;
