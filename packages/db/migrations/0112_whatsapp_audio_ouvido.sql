-- Mensagem de voz recebida e ainda não ouvida (03/12/2026). Como no WhatsApp, "ouvido" é da conta
-- (o número), não de cada pessoa: só o dono do número marca, ao tocar o áudio no Omni, e só ele vê
-- o indicador. Os áudios recebidos antes desta migration contam como ouvidos (o Omni não sabe o que
-- já foi ouvido no celular).
ALTER TABLE whatsapp_messages ADD COLUMN heard_at timestamptz;

UPDATE whatsapp_messages SET heard_at = sent_at WHERE kind = 'audio' AND NOT from_me;

-- Devolve true se marcou agora; false se não é um áudio recebido do meu número ou já estava ouvido.
CREATE FUNCTION app.whatsapp_marcar_audio_ouvido(p_message uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    UPDATE whatsapp_messages m SET heard_at = now()
      FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id
     WHERE m.id = p_message AND m.chat_id = c.id
       AND m.kind = 'audio' AND NOT m.from_me AND m.heard_at IS NULL
       AND n.owner_person_id = app.current_person_id() AND n.status <> 'removido';
    RETURN FOUND;
  END
  $$;
REVOKE ALL ON FUNCTION app.whatsapp_marcar_audio_ouvido(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_marcar_audio_ouvido(uuid) TO omni_app;
