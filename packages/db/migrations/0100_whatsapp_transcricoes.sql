-- Transcrição de mensagem de voz do WhatsApp (30/11/2026): só quando alguém que vê a conversa pede
-- ("Transcrever"; termo de uso, seção 5). Fica com a mensagem: quem vê a conversa vê a transcrição;
-- sai com ela (retenção de 5 anos, temporárias, apagar), pela FK com CASCADE. O áudio não fica no
-- Omni (é lido da Evolution na hora e vai à OpenAI, com retenção zero).
CREATE TABLE whatsapp_transcriptions (
  message_id  uuid PRIMARY KEY REFERENCES whatsapp_messages (id) ON DELETE CASCADE,
  chat_id     uuid NOT NULL REFERENCES whatsapp_chats (id) ON DELETE CASCADE,
  text        text NOT NULL CHECK (length(text) <= 20000),
  model       text NOT NULL CHECK (length(model) <= 60),
  created_by  uuid REFERENCES people (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE whatsapp_transcriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY wa_transcricoes_ver ON whatsapp_transcriptions FOR SELECT TO omni_app
  USING (chat_id IN (SELECT app.conversas_que_vejo()));
CREATE POLICY wa_transcricoes_pedir ON whatsapp_transcriptions FOR INSERT TO omni_app
  WITH CHECK (created_by = app.current_person_id() AND chat_id IN (SELECT app.conversas_que_vejo())
              AND EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.id = message_id AND m.chat_id = whatsapp_transcriptions.chat_id AND m.kind = 'audio'));
GRANT SELECT, INSERT ON whatsapp_transcriptions TO omni_app;
