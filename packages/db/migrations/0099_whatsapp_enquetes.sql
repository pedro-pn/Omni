-- WhatsApp como o WhatsApp Web, bloco 3 (30/11/2026): enquetes.
-- A enquete é uma mensagem (tipo "enquete", a pergunta no texto e as opções no detalhe) e os votos
-- chegam decifrados pela Evolution (pollUpdateMessage): um voto por pessoa, a escolha atual dela
-- (vazia = tirou o voto). Os votos saem junto com a enquete (FK com CASCADE): na retenção de 5 anos
-- das mensagens e nas temporárias. Quem vê a conversa vê os votos (como no WhatsApp).
ALTER TABLE whatsapp_messages DROP CONSTRAINT whatsapp_messages_kind_check;
ALTER TABLE whatsapp_messages ADD CONSTRAINT whatsapp_messages_kind_check
  CHECK (kind IN ('texto', 'imagem', 'video', 'audio', 'documento', 'figurinha', 'localizacao', 'contato', 'enquete', 'outro'));

CREATE TABLE whatsapp_poll_votes (
  chat_id     uuid NOT NULL,
  poll_wa_id  text NOT NULL,
  -- Quem votou (JID; 'eu' = o dono do número, pelo celular).
  voter_jid   text NOT NULL CHECK (voter_jid = 'eu' OR voter_jid ~ '^\d{5,20}@(s\.whatsapp\.net|lid)$'),
  options     text[] NOT NULL CHECK (cardinality(options) BETWEEN 1 AND 12),
  voted_at    timestamptz NOT NULL,
  PRIMARY KEY (chat_id, poll_wa_id, voter_jid),
  FOREIGN KEY (chat_id, poll_wa_id) REFERENCES whatsapp_messages (chat_id, wa_id) ON DELETE CASCADE
);
ALTER TABLE whatsapp_poll_votes ENABLE ROW LEVEL SECURITY;
CREATE POLICY wa_votos_da_conversa ON whatsapp_poll_votes FOR SELECT TO omni_app
  USING (chat_id IN (SELECT app.conversas_que_vejo()));
GRANT SELECT ON whatsapp_poll_votes TO omni_app;

-- Voto (ou voto tirado) numa enquete que o Omni guarda; voto mais antigo não passa por cima.
CREATE FUNCTION app.whatsapp_registrar_voto(p_instancia text, p_chat_jid text, p_lid text, p_enquete text, p_de_mim boolean, p_votante text, p_opcoes text[], p_em timestamptz)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_chat uuid; v_number uuid; v_quem text := CASE WHEN p_de_mim THEN 'eu' ELSE p_votante END;
  BEGIN
    IF v_quem IS NULL OR (v_quem <> 'eu' AND v_quem !~ '^\d{5,20}@(s\.whatsapp\.net|lid)$') THEN RETURN; END IF;
    SELECT chat, numero INTO v_chat, v_number FROM app.whatsapp_conversa_existente(p_instancia, p_chat_jid, p_lid);
    IF v_chat IS NULL OR NOT EXISTS (SELECT 1 FROM whatsapp_messages WHERE chat_id = v_chat AND wa_id = p_enquete AND kind = 'enquete') THEN RETURN; END IF;
    IF coalesce(cardinality(p_opcoes), 0) = 0 THEN
      DELETE FROM whatsapp_poll_votes WHERE chat_id = v_chat AND poll_wa_id = p_enquete AND voter_jid = v_quem AND voted_at <= coalesce(p_em, now());
    ELSE
      INSERT INTO whatsapp_poll_votes (chat_id, poll_wa_id, voter_jid, options, voted_at)
           VALUES (v_chat, p_enquete, v_quem, (SELECT array_agg(left(o, 100)) FROM (SELECT DISTINCT o FROM unnest(p_opcoes) o WHERE o <> '' LIMIT 12) x), coalesce(p_em, now()))
      ON CONFLICT (chat_id, poll_wa_id, voter_jid) DO UPDATE SET options = excluded.options, voted_at = excluded.voted_at
        WHERE whatsapp_poll_votes.voted_at <= excluded.voted_at;
    END IF;
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'chatId', v_chat, 'status', true)::text);
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_registrar_voto(text, text, text, text, boolean, text, text[], timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_registrar_voto(text, text, text, text, boolean, text, text[], timestamptz) TO omni_app;

-- A prévia da enquete na lista: "📊 pergunta" (a versão da 0098, mesma assinatura).
CREATE OR REPLACE FUNCTION app.whatsapp_registrar_mensagem(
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
    v_previa text := left(coalesce(CASE WHEN p_tipo = 'enquete' THEN '📊 ' || p_texto END, p_texto, CASE WHEN v_detalhe ? 'visualizacaoUnica' THEN '[visualização única]' WHEN v_detalhe ? 'gif' THEN '[GIF]' END, CASE p_tipo WHEN 'imagem' THEN '[imagem]' WHEN 'video' THEN '[vídeo]' WHEN 'audio' THEN '[áudio]'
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
