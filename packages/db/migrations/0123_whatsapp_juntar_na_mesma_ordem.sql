-- Deadlock ao juntar a conversa do @lid com a do número (15/12/2026).
--
-- Quem grava uma mensagem (app.whatsapp_conversa: webhook, histórico no aparelho) trava a conversa do
-- número e depois a do @lid. Os nomes e fotos (app.whatsapp_perfil_conversa, worker) faziam o contrário:
-- a do @lid e depois a do número. Juntos na mesma pessoa — o comum em quem acabou de conectar —, cada um
-- esperava a conversa do outro e o Postgres derrubava um deles (40P01). Agora os dois travam a do número
-- primeiro. Mesma função da 0069; só a linha do FOR NO KEY UPDATE é nova.

CREATE OR REPLACE FUNCTION app.whatsapp_perfil_conversa(p_number uuid, p_jid text, p_nome text, p_foto text, p_agenda boolean, p_telefone text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    c whatsapp_chats;
    v_nome text := app.nome_de_contato(p_nome);
    v_foto text := CASE WHEN p_foto ~ '^https://([a-z0-9-]+\.)*whatsapp\.net/' AND length(p_foto) <= 2048 THEN p_foto END;
    v_tel text := CASE WHEN p_telefone ~ '^\d{8,15}$' THEN p_telefone END;
    v_pelo_numero uuid;
    v_novo_nome text;
  BEGIN
    SELECT * INTO c FROM whatsapp_chats WHERE number_id = p_number AND (jid = p_jid OR lid = p_jid) ORDER BY (jid = p_jid) DESC LIMIT 1;
    IF NOT FOUND THEN RETURN false; END IF;
    -- Conversa só pelo @lid e o número é conhecido: junta com a do número, se existir.
    IF NOT c.is_group AND v_tel IS NOT NULL AND c.jid ~ '^\d{5,20}@lid$' AND c.phone IS NULL THEN
      -- Trava a conversa do número antes da do @lid, na mesma ordem de app.whatsapp_conversa.
      SELECT id INTO v_pelo_numero FROM whatsapp_chats WHERE number_id = p_number AND jid = v_tel || '@s.whatsapp.net' FOR NO KEY UPDATE;
      IF v_pelo_numero IS NOT NULL THEN
        PERFORM app.whatsapp_juntar_conversas(c.id, v_pelo_numero);
        UPDATE whatsapp_chats SET lid = coalesce(lid, c.jid) WHERE id = v_pelo_numero;
        SELECT * INTO c FROM whatsapp_chats WHERE id = v_pelo_numero;
      ELSE
        UPDATE whatsapp_chats SET phone = v_tel WHERE id = c.id;
        c.phone := v_tel;
      END IF;
    END IF;
    v_novo_nome := CASE
      WHEN c.is_group THEN coalesce(v_nome, c.name)
      WHEN c.name_manual THEN c.name
      WHEN p_agenda THEN coalesce(v_nome, app.nome_de_contato(c.name))
      ELSE coalesce(app.nome_de_contato(c.name), v_nome) END;
    IF c.name IS NOT DISTINCT FROM v_novo_nome AND (v_foto IS NULL OR c.photo_url IS NOT DISTINCT FROM v_foto) AND v_pelo_numero IS NULL
       AND NOT (v_tel IS NOT NULL AND c.phone = v_tel AND c.jid ~ '@lid$') THEN
      RETURN false;
    END IF;
    UPDATE whatsapp_chats
       SET name = v_novo_nome,
           -- A mesma pessoa aparece pelo número e pelo @lid na lista: uma entrada sem foto não apaga a outra.
           photo_url = coalesce(v_foto, photo_url),
           profile_sync_at = now()
     WHERE id = c.id;
    RETURN true;
  END $$;
