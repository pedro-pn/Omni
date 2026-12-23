-- Apagar conversa do WhatsApp (23/12/2026), como no WhatsApp Web: o dono do número apaga as mensagens
-- de uma conversa com pessoa. A conversa sai da lista e só volta com mensagem nova (ou aberta de novo).
--
-- `cleared_at`: até quando a conversa foi apagada. As cópias que continuam fora do banco (Evolution,
-- histórico no aparelho, a releitura das últimas horas) não trazem de volta o que é desse momento ou
-- de antes. Grupo não entra: como no WhatsApp, primeiro se sai dele (e os outros da missão o leem).
ALTER TABLE whatsapp_chats ADD COLUMN cleared_at timestamptz;

-- Todo caminho que grava mensagem (webhook, releitura) passa aqui: a apagada não volta.
CREATE FUNCTION app.whatsapp_mensagem_apagada_nao_volta() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF EXISTS (SELECT 1 FROM whatsapp_chats WHERE id = NEW.chat_id AND cleared_at >= NEW.sent_at) THEN RETURN NULL; END IF;
    RETURN NEW;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_mensagem_apagada_nao_volta() FROM PUBLIC;
CREATE TRIGGER whatsapp_mensagem_apagada_nao_volta BEFORE INSERT ON whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION app.whatsapp_mensagem_apagada_nao_volta();

-- Apaga até p_ate (a última mensagem quando a pessoa pediu): o que chegou depois fica. O registro de
-- envio (whatsapp_outbox) continua, sem o texto nem o nome do arquivo; o tamanho fica (alertas de risco).
CREATE FUNCTION app.whatsapp_apagar_conversa(p_chat uuid, p_ate timestamptz) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_number uuid; v_ate timestamptz := least(coalesce(p_ate, now()), now());
  BEGIN
    SELECT c.number_id INTO v_number FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id
     WHERE c.id = p_chat AND NOT c.is_group AND n.owner_person_id = app.current_person_id() AND n.status <> 'removido'
       FOR UPDATE OF c;
    IF v_number IS NULL THEN RETURN false; END IF;
    DELETE FROM whatsapp_reactions r WHERE r.chat_id = p_chat
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = p_chat AND m.wa_id = r.wa_id AND m.sent_at > v_ate);
    DELETE FROM whatsapp_pinned_messages p WHERE p.chat_id = p_chat
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = p_chat AND m.wa_id = p.wa_id AND m.sent_at > v_ate);
    DELETE FROM whatsapp_message_flags f WHERE f.chat_id = p_chat
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = p_chat AND m.wa_id = f.wa_id AND m.sent_at > v_ate);
    DELETE FROM whatsapp_messages WHERE chat_id = p_chat AND sent_at <= v_ate;
    DELETE FROM whatsapp_outbox WHERE chat_id = p_chat AND mode = 'ensaio';
    UPDATE whatsapp_outbox SET body = '[conversa apagada]', file_name = CASE WHEN file_name IS NOT NULL THEN '[arquivo]' END WHERE chat_id = p_chat AND created_at <= v_ate + interval '1 minute';
    DELETE FROM whatsapp_chat_pins WHERE chat_id = p_chat;
    DELETE FROM whatsapp_chat_concluded WHERE chat_id = p_chat;
    UPDATE whatsapp_chat_reads SET marked_unread = false WHERE chat_id = p_chat;
    UPDATE whatsapp_chats c
       SET cleared_at = greatest(c.cleared_at, v_ate),
           last_message_at = CASE WHEN EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = p_chat AND m.kind <> 'outro') THEN c.last_message_at END,
           last_preview    = CASE WHEN EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = p_chat AND m.kind <> 'outro') THEN c.last_preview END
     WHERE c.id = p_chat;
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', p_chat, 'status', true)::text);
    RETURN true;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_apagar_conversa(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_apagar_conversa(uuid, timestamptz) TO omni_app;

-- O histórico no aparelho não ressuscita a conversa apagada (0060, com a condição do cleared_at).
CREATE OR REPLACE FUNCTION app.whatsapp_conversa_do_dono(
  p_number uuid, p_jid text, p_lid text, p_grupo boolean, p_telefone text, p_nome text, p_ultima timestamptz, p_previa text
) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_chat uuid;
  BEGIN
    IF NOT app.ve_numero_whatsapp(p_number) THEN
      RAISE EXCEPTION 'Só o dono do número abre conversas nele.' USING ERRCODE = '42501';
    END IF;
    IF p_jid !~ '^([\d-]{6,40}@g\.us|\d{5,20}@(s\.whatsapp\.net|lid))$' OR p_grupo IS DISTINCT FROM (p_jid ~ '@g\.us$') THEN
      RAISE EXCEPTION 'Conversa inválida.' USING ERRCODE = '22023';
    END IF;
    IF p_telefone IS NOT NULL AND p_telefone !~ '^\d{8,15}$' THEN
      RAISE EXCEPTION 'Telefone inválido.' USING ERRCODE = '22023';
    END IF;
    v_chat := app.whatsapp_conversa(p_number, p_jid, CASE WHEN p_lid ~ '^\d{5,20}@lid$' THEN p_lid END, p_grupo, p_telefone, left(p_nome, 120));
    IF p_ultima IS NOT NULL THEN
      UPDATE whatsapp_chats
         SET last_message_at = least(p_ultima, now()),
             last_preview = coalesce(left(p_previa, 160), last_preview)
       WHERE id = v_chat AND (last_message_at IS NULL OR last_message_at < least(p_ultima, now()))
         AND (cleared_at IS NULL OR cleared_at < p_ultima);
    END IF;
    RETURN v_chat;
  END $$;

-- Junta a conversa do @lid com a do número (0048): a marca de apagada vai junto.
CREATE OR REPLACE FUNCTION app.whatsapp_juntar_conversas(p_de uuid, p_para uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE d whatsapp_chats;
  BEGIN
    IF p_de = p_para THEN RETURN; END IF;
    SELECT * INTO d FROM whatsapp_chats WHERE id = p_de FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    DELETE FROM whatsapp_messages m WHERE m.chat_id = p_de AND EXISTS (SELECT 1 FROM whatsapp_messages x WHERE x.chat_id = p_para AND x.wa_id = m.wa_id);
    UPDATE whatsapp_messages SET chat_id = p_para WHERE chat_id = p_de;
    UPDATE whatsapp_chat_missions t SET chat_id = p_para WHERE chat_id = p_de
       AND NOT EXISTS (SELECT 1 FROM whatsapp_chat_missions x WHERE x.chat_id = p_para AND x.mission_id = t.mission_id);
    DELETE FROM whatsapp_chat_missions WHERE chat_id = p_de;
    UPDATE whatsapp_link_dismissals t SET chat_id = p_para WHERE chat_id = p_de
       AND NOT EXISTS (SELECT 1 FROM whatsapp_link_dismissals x WHERE x.chat_id = p_para AND x.mission_id = t.mission_id);
    DELETE FROM whatsapp_link_dismissals WHERE chat_id = p_de;
    UPDATE whatsapp_chat_concluded t SET chat_id = p_para WHERE chat_id = p_de
       AND NOT EXISTS (SELECT 1 FROM whatsapp_chat_concluded x WHERE x.chat_id = p_para AND x.person_id = t.person_id);
    DELETE FROM whatsapp_chat_concluded WHERE chat_id = p_de;
    UPDATE whatsapp_outbox SET chat_id = p_para WHERE chat_id = p_de;
    DELETE FROM whatsapp_chats WHERE id = p_de;
    UPDATE whatsapp_chats p
       SET name  = coalesce(p.name, d.name),
           phone = coalesce(p.phone, d.phone),
           lid   = coalesce(p.lid, d.lid, CASE WHEN d.jid ~ '^\d{5,20}@lid$' THEN d.jid END),
           photo_url = coalesce(p.photo_url, d.photo_url),
           last_preview = CASE WHEN d.last_message_at > coalesce(p.last_message_at, '-infinity') THEN d.last_preview ELSE p.last_preview END,
           last_message_at = greatest(p.last_message_at, d.last_message_at),
           cleared_at = greatest(p.cleared_at, d.cleared_at)
     WHERE p.id = p_para;
  END $$;
