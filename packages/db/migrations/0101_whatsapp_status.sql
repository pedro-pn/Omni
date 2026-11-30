-- Status (stories) do WhatsApp no Omni (30/11/2026): os dos contatos e os meus, como no WhatsApp Web.
-- Chegam pelo webhook (status@broadcast). Só o dono do número vê (como as conversas, 0054) e saem
-- em 24 horas (job whatsapp-temporarias), como somem do WhatsApp. A mídia não fica no Omni: é lida
-- da Evolution ao abrir.
CREATE TABLE whatsapp_statuses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number_id    uuid NOT NULL REFERENCES whatsapp_numbers (id) ON DELETE CASCADE,
  wa_id        text NOT NULL CHECK (length(wa_id) BETWEEN 1 AND 128),
  from_me      boolean NOT NULL,
  author_jid   text CHECK (author_jid IS NULL OR author_jid ~ '^\d{5,20}@(s\.whatsapp\.net|lid)$'),
  author_name  text CHECK (length(author_name) <= 120),
  kind         text NOT NULL CHECK (kind IN ('texto', 'imagem', 'video', 'audio', 'outro')),
  body         text CHECK (length(body) <= 4096),
  background   text CHECK (background ~ '^#[0-9a-f]{6}$'),
  posted_at    timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  seen_at      timestamptz,
  UNIQUE (number_id, wa_id)
);
CREATE INDEX whatsapp_statuses_recentes ON whatsapp_statuses (number_id, posted_at DESC);
CREATE INDEX whatsapp_statuses_vencem ON whatsapp_statuses (expires_at);
ALTER TABLE whatsapp_statuses ENABLE ROW LEVEL SECURITY;
CREATE POLICY wa_status_do_dono ON whatsapp_statuses FOR SELECT TO omni_app
  USING (number_id IN (SELECT id FROM whatsapp_numbers WHERE owner_person_id = app.current_person_id()));
CREATE POLICY wa_status_visto ON whatsapp_statuses FOR UPDATE TO omni_app
  USING (number_id IN (SELECT id FROM whatsapp_numbers WHERE owner_person_id = app.current_person_id()))
  WITH CHECK (number_id IN (SELECT id FROM whatsapp_numbers WHERE owner_person_id = app.current_person_id()));
GRANT SELECT ON whatsapp_statuses TO omni_app;
GRANT UPDATE (seen_at) ON whatsapp_statuses TO omni_app;

-- Status novo (de um contato ou meu, postado no celular ou pelo Omni). Só os das últimas 24 h.
CREATE FUNCTION app.whatsapp_registrar_status_contato(p_instancia text, p_wa_id text, p_de_mim boolean, p_autor text, p_nome text, p_tipo text, p_texto text, p_fundo text, p_em timestamptz)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_number uuid;
  BEGIN
    IF p_em IS NULL OR p_em < now() - interval '24 hours' OR (NOT p_de_mim AND p_autor !~ '^\d{5,20}@(s\.whatsapp\.net|lid)$') THEN RETURN; END IF;
    SELECT id INTO v_number FROM whatsapp_numbers WHERE instance_name = p_instancia AND status <> 'removido';
    IF v_number IS NULL THEN RETURN; END IF;
    INSERT INTO whatsapp_statuses (number_id, wa_id, from_me, author_jid, author_name, kind, body, background, posted_at, expires_at)
         VALUES (v_number, left(p_wa_id, 128), p_de_mim, CASE WHEN p_de_mim THEN NULL ELSE p_autor END, left(p_nome, 120),
                 CASE WHEN p_tipo IN ('texto', 'imagem', 'video', 'audio') THEN p_tipo ELSE 'outro' END, left(p_texto, 4096),
                 CASE WHEN p_fundo ~ '^#[0-9a-f]{6}$' THEN p_fundo END, p_em, p_em + interval '24 hours')
    ON CONFLICT (number_id, wa_id) DO NOTHING;
  END $$;

-- Status apagado por quem postou.
CREATE FUNCTION app.whatsapp_apagar_status_contato(p_instancia text, p_wa_id text)
  RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    DELETE FROM whatsapp_statuses s USING whatsapp_numbers n
     WHERE n.id = s.number_id AND n.instance_name = p_instancia AND s.wa_id = p_wa_id
  $$;

-- Os vencidos (24 h) saem (worker, job whatsapp-temporarias).
CREATE FUNCTION app.whatsapp_apagar_status_vencidos() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE n integer;
  BEGIN
    DELETE FROM whatsapp_statuses WHERE expires_at < now();
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
  END $$;

REVOKE ALL ON FUNCTION app.whatsapp_registrar_status_contato(text, text, boolean, text, text, text, text, text, timestamptz),
  app.whatsapp_apagar_status_contato(text, text), app.whatsapp_apagar_status_vencidos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_registrar_status_contato(text, text, boolean, text, text, text, text, text, timestamptz),
  app.whatsapp_apagar_status_contato(text, text) TO omni_app;
GRANT EXECUTE ON FUNCTION app.whatsapp_apagar_status_vencidos() TO omni_worker;
