-- Grupo renomeado no WhatsApp ficava com o nome antigo no Omni (23/12/2026). A lista de conversas da
-- Evolution guarda o nome de quando a conversa foi criada e não o troca mais; o Omni relia essa lista a
-- cada 30 min e o nome antigo valia sempre — até por cima do nome trocado pelo próprio Omni.
-- Agora a lista só dá nome a grupo sem nome; o nome atual vem do WhatsApp, por app.whatsapp_grupo_renomeado
-- (evento da Evolution, dados do grupo e conferência diária).

-- Mesma função da 0123; só muda a linha do nome do grupo.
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
      WHEN c.is_group THEN coalesce(c.name, v_nome)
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

-- O nome atual do grupo, dito pelo WhatsApp. Só conversa que já existe; mudou, a tela do dono relê as listas.
CREATE FUNCTION app.whatsapp_grupo_renomeado(p_instancia text, p_jid text, p_nome text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_number uuid; v_nome text := left(btrim(p_nome), 120);
  BEGIN
    IF coalesce(v_nome, '') = '' THEN RETURN false; END IF;
    UPDATE whatsapp_chats c SET name = v_nome
      FROM whatsapp_numbers n
     WHERE n.id = c.number_id AND n.instance_name = p_instancia AND n.status <> 'removido'
       AND c.jid = p_jid AND c.is_group AND c.name IS DISTINCT FROM v_nome
    RETURNING c.number_id INTO v_number;
    IF v_number IS NULL THEN RETURN false; END IF;
    PERFORM pg_notify('omni_whatsapp', json_build_object('numberId', v_number, 'nomes', true)::text);
    RETURN true;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_grupo_renomeado(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_grupo_renomeado(text, text, text) TO omni_app, omni_worker;

-- O grupo passou a ser de outra missão pelo nome: as ligações automáticas (linked_by nulo) às outras
-- missões saem, senão quem vê o Interno da missão antiga seguiria lendo o grupo. As feitas à mão ficam.
CREATE OR REPLACE FUNCTION app.grupo_da_missao_pelo_nome() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_codigo text;
  BEGIN
    IF TG_TABLE_NAME = 'whatsapp_chats' THEN
      v_codigo := app.codigo_da_missao_no_grupo(NEW.name);
      IF NEW.is_group AND v_codigo IS NOT NULL THEN
        IF TG_OP = 'UPDATE' THEN
          IF v_codigo IS DISTINCT FROM app.codigo_da_missao_no_grupo(OLD.name) THEN
            DELETE FROM whatsapp_chat_missions l USING missions m
             WHERE l.chat_id = NEW.id AND m.id = l.mission_id AND l.linked_by IS NULL AND m.code <> v_codigo;
          END IF;
        END IF;
        PERFORM app.ligar_grupos_da_missao(NEW.id, NULL);
      END IF;
    ELSE
      PERFORM app.ligar_grupos_da_missao(NULL, NEW.id);
    END IF;
    RETURN NULL;
  END $$;
