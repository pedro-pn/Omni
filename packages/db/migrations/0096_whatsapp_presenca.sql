-- Presença na conversa como no WhatsApp Web (30/11/2026): digitando, gravando áudio, online e
-- visto por último. NADA é guardado: o webhook da Evolution (PRESENCE_UPDATE) chama esta função,
-- que acha a conversa do número e avisa a tela por pg_notify; o SSE do web só repassa a quem vê a
-- conversa (app.ve_conversa_whatsapp).
CREATE FUNCTION app.whatsapp_avisar_presenca(p_instancia text, p_chat_jid text, p_quem text, p_estado text, p_visto timestamptz)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_chat uuid; v_number uuid;
  BEGIN
    IF p_estado NOT IN ('digitando', 'gravando', 'online', 'offline', 'pausado') OR p_quem !~ '^\d{5,20}@(s\.whatsapp\.net|lid)$' THEN RETURN; END IF;
    SELECT chat, numero INTO v_chat, v_number FROM app.whatsapp_conversa_existente(p_instancia, p_chat_jid, NULL);
    IF v_chat IS NULL THEN RETURN; END IF;
    PERFORM pg_notify('omni_whatsapp_presenca',
      json_build_object('chatId', v_chat, 'quem', p_quem, 'estado', p_estado, 'visto', p_visto)::text);
  END $$;

REVOKE ALL ON FUNCTION app.whatsapp_avisar_presenca(text, text, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_avisar_presenca(text, text, text, text, timestamptz) TO omni_app;
