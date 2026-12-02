-- Tiques das minhas mensagens (02/12/2026).
-- O status (entregue/lida) chega com o JID que o WhatsApp usou no recibo — muitas vezes o @lid da
-- pessoa — e a conversa do Omni pode ainda não conhecer esse @lid: o status se perdia. A mensagem
-- minha é achada pelo id dentro do mesmo número (o id é gerado pelo meu aparelho, não se repete).
CREATE INDEX whatsapp_messages_wa_id ON whatsapp_messages (wa_id);

CREATE OR REPLACE FUNCTION app.whatsapp_registrar_status(p_instancia text, p_chat_jid text, p_wa_id text, p_status text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_chat uuid; v_number uuid;
  BEGIN
    IF p_status NOT IN ('enviada', 'entregue', 'lida', 'erro') THEN RETURN; END IF;
    WITH u AS (
      UPDATE whatsapp_messages m SET status = p_status
        FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id
       WHERE m.chat_id = c.id AND n.instance_name = p_instancia AND m.wa_id = p_wa_id
         AND (c.jid = p_chat_jid OR c.lid = p_chat_jid OR m.from_me)
         -- só avança (lida não volta para entregue)
         AND array_position(ARRAY['enviada', 'entregue', 'lida'], p_status) > coalesce(array_position(ARRAY['enviada', 'entregue', 'lida'], m.status), 0)
      RETURNING c.id AS chat, c.number_id AS numero
    )
    SELECT chat, numero INTO v_chat, v_number FROM u LIMIT 1;
    IF v_chat IS NOT NULL THEN
      PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', v_chat, 'status', true)::text);
    END IF;
  END $$;
