-- Gatilhos de automação (23/12/2026): quando chega mensagem nova numa conversa escolhida do WhatsApp, o
-- Omni avisa o robô da própria pessoa (webhook do Grok Bot), que fica parado até ser chamado. O aviso não
-- leva o texto, o nome nem o telefone: só o id e o link da conversa e quantas mensagens chegaram.
-- A chave do webhook fica cifrada (AES-256-GCM, derivada da GRAVACOES_CHAVE_MESTRA, presa ao id do gatilho).
-- Só o dono do número escolhe conversas dele; o worker (job whatsapp-gatilhos) lê e envia.
-- Retenção: enquanto a conta está ativa; desativou a pessoa, sai na hora (gatilho em people).

CREATE TABLE whatsapp_gatilhos (
  id             uuid PRIMARY KEY,
  person_id      uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  nome           text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 60),
  url            text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  chave_cifrada  bytea NOT NULL CHECK (octet_length(chave_cifrada) BETWEEN 29 AND 600),
  ativo          boolean NOT NULL DEFAULT true,
  -- As mensagens que a própria pessoa manda pelo celular também avisam (as que saem pelo Omni, nunca).
  incluir_minhas boolean NOT NULL DEFAULT false,
  avisado_em     timestamptz,
  falhas         integer NOT NULL DEFAULT 0,
  ultimo_erro    text CHECK (length(ultimo_erro) <= 200),
  tentar_em      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_gatilhos_pessoa ON whatsapp_gatilhos (person_id);

CREATE TABLE whatsapp_gatilho_conversas (
  gatilho_id  uuid NOT NULL REFERENCES whatsapp_gatilhos(id) ON DELETE CASCADE,
  chat_id     uuid NOT NULL REFERENCES whatsapp_chats(id) ON DELETE CASCADE,
  -- Só as mensagens que entraram depois disto avisam.
  avisado_ate timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gatilho_id, chat_id)
);
CREATE INDEX whatsapp_gatilho_conversas_chat ON whatsapp_gatilho_conversas (chat_id);

ALTER TABLE whatsapp_gatilhos ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_gatilho_conversas ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_gatilhos, whatsapp_gatilho_conversas TO omni_app;
GRANT SELECT ON whatsapp_gatilhos, whatsapp_gatilho_conversas TO omni_worker;
GRANT UPDATE (avisado_em, falhas, ultimo_erro, tentar_em) ON whatsapp_gatilhos TO omni_worker;
GRANT UPDATE (avisado_ate) ON whatsapp_gatilho_conversas TO omni_worker;
CREATE POLICY wa_gatilhos_proprios ON whatsapp_gatilhos FOR ALL TO omni_app
  USING (person_id = app.current_person_id()) WITH CHECK (person_id = app.current_person_id());
CREATE POLICY wa_gatilho_conversas_proprias ON whatsapp_gatilho_conversas FOR ALL TO omni_app
  USING (gatilho_id IN (SELECT g.id FROM whatsapp_gatilhos g WHERE g.person_id = app.current_person_id()))
  WITH CHECK (gatilho_id IN (SELECT g.id FROM whatsapp_gatilhos g WHERE g.person_id = app.current_person_id())
              AND EXISTS (SELECT 1 FROM whatsapp_chats c WHERE c.id = chat_id AND app.ve_numero_whatsapp(c.number_id)));
CREATE POLICY wa_gatilhos_worker ON whatsapp_gatilhos FOR ALL TO omni_worker USING (true) WITH CHECK (true);
CREATE POLICY wa_gatilho_conversas_worker ON whatsapp_gatilho_conversas FOR ALL TO omni_worker USING (true) WITH CHECK (true);

-- O worker separa o que saiu pelo Omni (não avisa: o robô escreve pela conta da pessoa e se chamaria sem parar).
GRANT SELECT (chat_id, wa_id) ON whatsapp_outbox TO omni_worker;

-- Pessoa desativada: os gatilhos (e a chave) saem na hora.
CREATE FUNCTION app.apagar_gatilhos_da_desativada() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    DELETE FROM whatsapp_gatilhos WHERE person_id = NEW.id;
    RETURN NEW;
  END $$;
REVOKE ALL ON FUNCTION app.apagar_gatilhos_da_desativada() FROM PUBLIC;
CREATE TRIGGER people_apagar_gatilhos AFTER UPDATE OF active ON people
  FOR EACH ROW WHEN (OLD.active AND NOT NEW.active) EXECUTE FUNCTION app.apagar_gatilhos_da_desativada();

-- Aviso no sino quando o robô para de responder.
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('tarefa_atribuida', 'tarefa_concluida', 'tarefa_comentario', 'tarefa_lembrete', 'tarefa_mencao', 'tarefa_reacao',
                  'ia_alerta', 'ia_pergunta', 'teste_push', 'chamada_perdida', 'risco', 'erro_sistema', 'gatilho_falhou'));

-- Junta a conversa do @lid com a do número (0126): a escolha do gatilho vai junto.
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
    UPDATE whatsapp_gatilho_conversas t SET chat_id = p_para WHERE chat_id = p_de
       AND NOT EXISTS (SELECT 1 FROM whatsapp_gatilho_conversas x WHERE x.chat_id = p_para AND x.gatilho_id = t.gatilho_id);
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

-- Baixar meus dados (base: 0125), com os gatilhos, sem a chave.
CREATE OR REPLACE FUNCTION app.meus_dados() RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  eu uuid := app.current_person_id();
  r jsonb;
BEGIN
  IF eu IS NULL THEN
    RAISE EXCEPTION 'Entre no Omni para baixar os seus dados.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO audit_log (actor_person_id, action, entity_type, entity_id) VALUES (eu, 'dados.exportados', 'pessoa', eu::text);

  SELECT jsonb_build_object(
    'gerado_em', now(),
    'sobre', 'Dados que o Omni guarda sobre você (LGPD, art. 18). Dúvidas, correções ou outros pedidos: privacidade@filtrovali.com.br.',
    'pessoa', (SELECT to_jsonb(p) - 'id' FROM people p WHERE p.id = eu),
    'perfis', (SELECT coalesce(jsonb_agg(jsonb_build_object('perfil', profile, 'desde', granted_at) ORDER BY profile), '[]') FROM person_profiles WHERE person_id = eu),
    'funcoes', (SELECT coalesce(jsonb_agg(to_jsonb(f) - 'id' - 'person_id' - 'created_by' ORDER BY f.starts_on), '[]') FROM function_assignments f WHERE f.person_id = eu),
    'termos_aceitos', (SELECT coalesce(jsonb_agg(to_jsonb(t) - 'person_id' ORDER BY t.aceito_em), '[]') FROM terms_acceptances t WHERE t.person_id = eu),
    'sessoes', (SELECT coalesce(jsonb_agg(to_jsonb(s) - 'token_hash' - 'person_id' ORDER BY s.created_at DESC), '[]') FROM sessions s WHERE s.person_id = eu),
    'aparelhos_com_notificacao', (SELECT coalesce(jsonb_agg(jsonb_build_object('navegador', user_agent, 'desde', created_at, 'ultimo_envio', last_ok_at) ORDER BY created_at), '[]') FROM push_subscriptions WHERE person_id = eu),
    'preferencias', jsonb_build_object(
      'notificacoes', (SELECT to_jsonb(x) - 'person_id' FROM push_preferences x WHERE x.person_id = eu),
      'emails', (SELECT to_jsonb(x) - 'person_id' FROM email_preferences x WHERE x.person_id = eu),
      'assinatura_de_email', (SELECT signature FROM email_signatures WHERE person_id = eu),
      'assinatura_de_email_html', (SELECT signature_html FROM email_signatures WHERE person_id = eu),
      'imagens_da_assinatura', (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', content_id, 'tipo', content_type, 'bytes', octet_length(data), 'em', created_at) ORDER BY content_id), '[]') FROM email_signature_images WHERE person_id = eu)
    ),
    'chaves_de_api', (SELECT coalesce(jsonb_agg(to_jsonb(k) - 'key_hash' - 'person_id' - 'foco_id' ORDER BY k.created_at), '[]') FROM api_keys k WHERE k.person_id = eu),
    'conexao_prisma', (SELECT jsonb_build_object('ambiente', environment, 'escopos', scopes, 'expira_em', expires_at, 'desde', created_at) FROM prisma_credentials WHERE person_id = eu),
    'tarefas', (SELECT coalesce(jsonb_agg(to_jsonb(t) - 'foco_id' ORDER BY t.created_at), '[]') FROM tasks t
                 WHERE eu IN (t.owner_person_id, t.assignee_person_id, t.created_by)),
    'comentarios_em_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('tarefa', task_id, 'texto', body, 'em', created_at, 'editado_em', edited_at) ORDER BY created_at), '[]') FROM task_comments WHERE author_person_id = eu),
    'mensagens_nos_canais', (SELECT coalesce(jsonb_agg(jsonb_build_object('missao', m.code, 'canal', mm.channel, 'texto', mm.body, 'em', mm.created_at) ORDER BY mm.created_at), '[]')
                              FROM mission_messages mm JOIN missions m ON m.id = mm.mission_id WHERE mm.author_person_id = eu),
    'avisos', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', kind, 'titulo', title, 'texto', body, 'em', created_at, 'lido_em', read_at) ORDER BY created_at DESC), '[]') FROM notifications WHERE person_id = eu),
    'emails_enviados_pelo_omni', (SELECT coalesce(jsonb_agg(to_jsonb(o) - 'person_id' ORDER BY o.created_at), '[]') FROM mail_outbox o WHERE o.person_id = eu),
    'emails_abertos_no_omni', (SELECT coalesce(jsonb_agg(jsonb_build_object('assunto', mm.subject, 'de', mm.from_address, 'aberto_em', v.viewed_at) ORDER BY v.viewed_at), '[]')
                                FROM mail_message_views v JOIN mail_messages mm ON mm.id = v.message_id WHERE v.person_id = eu),
    'whatsapp_numeros', (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', label, 'telefone', phone, 'perfil', profile_name, 'situacao', status, 'desde', created_at) ORDER BY created_at), '[]') FROM whatsapp_numbers WHERE owner_person_id = eu),
    'whatsapp_enviados_pelo_omni', (SELECT coalesce(jsonb_agg(to_jsonb(o) - 'person_id' - 'chat_id' ORDER BY o.created_at), '[]') FROM whatsapp_outbox o WHERE o.person_id = eu),
    'ligacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'contato', peer, 'direcao', direction, 'inicio', started_at, 'fim', ended_at, 'gravada', recording,
                    'resumo', summary, 'transcricao', transcript, 'excluida_em', deleted_at, 'vence_em', expires_at) ORDER BY created_at), '[]')
                  FROM whatsapp_calls WHERE owner_person_id = eu),
    'figurinhas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', mimetype, 'bytes', octet_length(imagem), 'em', created_at,
                      'salva_em', salva_em, 'usada_em', usada_em, 'do_celular', celular_id IS NOT NULL, 'pasta', pasta_id,
                      'som_bytes', octet_length(som), 'som_tipo', som_mimetype, 'som_segundos', som_segundos) ORDER BY created_at), '[]') FROM whatsapp_figurinhas WHERE person_id = eu),
    'pastas_de_figurinhas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'capa', capa_id, 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_figurinha_pastas WHERE person_id = eu),
    'fundos_das_conversas', (SELECT coalesce(jsonb_agg(jsonb_build_object('conversa', chat_id, 'fundo', fundo, 'em', updated_at) ORDER BY chat_id NULLS FIRST), '[]') FROM whatsapp_fundos WHERE person_id = eu),
    'imagens_de_fundo', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', mimetype, 'bytes', octet_length(imagem), 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_fundo_imagens WHERE person_id = eu),
    'ligacoes_do_celular', (SELECT coalesce(jsonb_agg(jsonb_build_object('contato', coalesce(l.peer_phone, l.peer_jid), 'recebida', l.incoming, 'video', l.video, 'resultado', l.result, 'inicio', l.started_at, 'segundos', l.duration_s) ORDER BY l.started_at), '[]')
                              FROM whatsapp_call_log l JOIN whatsapp_numbers n ON n.id = l.number_id WHERE n.owner_person_id = eu),
    'whatsapp_conversas_favoritas', (SELECT coalesce(jsonb_agg(jsonb_build_object('conversa', chat_id, 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_chat_favorites WHERE person_id = eu),
    'gatilhos_de_automacao', (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', g.nome, 'endereco', g.url, 'ativo', g.ativo, 'incluir_minhas', g.incluir_minhas, 'em', g.created_at,
                                'conversas', (SELECT coalesce(jsonb_agg(c.chat_id ORDER BY c.created_at), '[]') FROM whatsapp_gatilho_conversas c WHERE c.gatilho_id = g.id)) ORDER BY g.created_at), '[]')
                                FROM whatsapp_gatilhos g WHERE g.person_id = eu),
    'novidades_vistas', (SELECT coalesce(jsonb_agg(jsonb_build_object('novidade', novidade, 'vista_em', vista_em) ORDER BY vista_em), '[]') FROM novidades_vistas WHERE person_id = eu),
    'pastas_pessoais', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'nome', nome) ORDER BY ordem), '[]') FROM pastas_pessoais WHERE person_id = eu),
    'alertas_de_risco', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', kind, 'motivo', reason, 'em', created_at, 'visto_em', reviewed_at) ORDER BY created_at), '[]') FROM risk_alerts WHERE person_id = eu),
    'auditoria', (SELECT coalesce(jsonb_agg(jsonb_build_object('acao', action, 'tipo', entity_type, 'em', at) ORDER BY at), '[]') FROM audit_log WHERE actor_person_id = eu)
  ) INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION app.meus_dados() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.meus_dados() TO omni_app;
