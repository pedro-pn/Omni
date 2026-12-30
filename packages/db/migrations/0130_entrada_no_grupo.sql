-- Adicionado a um grupo (30/12/2026): a conversa só nascia no Omni com a primeira mensagem do grupo, então
-- quem era adicionado não ficava sabendo. O WhatsApp avisa na hora (evento GROUPS_UPSERT da Evolution, tanto
-- para grupo novo como para quem entra num que já existia): o Omni cria a conversa com a linha "Fulano
-- adicionou você ao grupo", como o WhatsApp, e ela conta como não lida e vira notificação.
--
-- Tipo `aviso`: linha do WhatsApp no meio da conversa, que ninguém escreveu. O wa_id é do Omni e não existe
-- no WhatsApp: não vai em confirmação de leitura nem em arquivar/marcar como lida no celular.
ALTER TABLE whatsapp_messages DROP CONSTRAINT whatsapp_messages_kind_check;
ALTER TABLE whatsapp_messages ADD CONSTRAINT whatsapp_messages_kind_check
  CHECK (kind IN ('texto', 'imagem', 'video', 'audio', 'documento', 'figurinha', 'localizacao', 'contato', 'enquete', 'aviso', 'outro'));

-- p_autor / p_autor_lid: quem adicionou (nulos quando o WhatsApp não diz); p_criador: quem criou o grupo.
CREATE FUNCTION app.whatsapp_entrada_no_grupo(p_instancia text, p_jid text, p_nome text, p_autor text, p_autor_lid text, p_criador text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    n whatsapp_numbers;
    v_chat uuid;
    v_nome text := nullif(left(btrim(p_nome), 120), '');
    v_eu text;
    v_fui_eu boolean;
    v_quem text;
    v_texto text;
    -- Em segundos, como a hora das mensagens: a que chegar no mesmo segundo fica depois do aviso.
    v_em timestamptz := date_trunc('second', now());
  BEGIN
    SELECT * INTO n FROM whatsapp_numbers WHERE instance_name = p_instancia AND status <> 'removido';
    IF NOT FOUND OR p_jid !~ '^[\d-]{6,40}@g\.us$' THEN RETURN false; END IF;
    v_eu := n.phone || '@s.whatsapp.net';
    v_fui_eu := coalesce(p_autor = v_eu, false);

    v_chat := app.whatsapp_conversa(n.id, p_jid, NULL, true, NULL, NULL);
    -- Trava a conversa: o mesmo evento repetido pela Evolution não vira dois avisos.
    PERFORM 1 FROM whatsapp_chats WHERE id = v_chat FOR NO KEY UPDATE;
    -- O nome liga o grupo à missão (gatilho da 0093).
    UPDATE whatsapp_chats SET name = v_nome WHERE id = v_chat AND v_nome IS NOT NULL AND name IS DISTINCT FROM v_nome;
    IF EXISTS (SELECT 1 FROM whatsapp_messages WHERE chat_id = v_chat AND kind = 'aviso' AND created_at > now() - interval '10 minutes') THEN
      RETURN false;
    END IF;

    IF NOT v_fui_eu THEN
      -- O nome da agenda do celular; sem ele, o da conversa com a pessoa.
      SELECT saved_name INTO v_quem FROM whatsapp_contacts
       WHERE number_id = n.id AND (jid IN (p_autor, p_autor_lid) OR lid = p_autor_lid OR phone = split_part(p_autor, '@', 1))
       ORDER BY (jid = p_autor) DESC NULLS LAST LIMIT 1;
      IF v_quem IS NULL THEN
        SELECT name INTO v_quem FROM whatsapp_chats
         WHERE number_id = n.id AND NOT is_group AND name IS NOT NULL AND (jid IN (p_autor, p_autor_lid) OR lid = p_autor_lid)
         ORDER BY (jid = p_autor) DESC NULLS LAST LIMIT 1;
      END IF;
    END IF;
    v_texto := CASE
      WHEN v_fui_eu AND p_criador = v_eu THEN 'Você criou o grupo'
      WHEN v_fui_eu OR coalesce(p_autor, p_autor_lid) IS NULL THEN 'Você entrou no grupo'
      WHEN v_quem IS NOT NULL THEN v_quem || ' adicionou você ao grupo'
      ELSE 'Adicionaram você ao grupo' END;

    INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, body, sent_at)
         VALUES (v_chat, 'omni-aviso-' || gen_random_uuid(), v_fui_eu, 'aviso', v_texto, v_em);
    UPDATE whatsapp_chats SET last_message_at = v_em, last_preview = left(v_texto, 160)
     WHERE id = v_chat AND (last_message_at IS NULL OR last_message_at <= v_em);
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', n.id, 'chatId', v_chat)::text);
    RETURN true;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_entrada_no_grupo(text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_entrada_no_grupo(text, text, text, text, text, text) TO omni_app;
