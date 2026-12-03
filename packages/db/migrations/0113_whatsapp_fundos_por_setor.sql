-- Plano de fundo das conversas por setor e com imagem própria (03/12/2026).
--
-- 1. Novos desenhos: os minimalistas (malha, respiro, constelação, gotas, cruzes) valem para
--    todos; os de setor (tubulação, vendas, administrativo, planejamento) só para quem tem o perfil
--    (a regra fica no servidor, apps/web/src/lib/fundos.ts). Sem fundo escolhido, cada pessoa
--    recebe o do seu setor, ou Pontos.
-- 2. Imagem própria: guardada no banco (até 3 MB, já reduzida no navegador), só a pessoa vê. O
--    fundo que usa a imagem aponta para ela ("imagem|<id>"); a imagem que nenhum fundo usa mais sai
--    na hora (gatilho). Retenção: 2 anos depois da desativação, como as figurinhas.
-- 3. A retenção volta a apagar as figurinhas (a 0108 recriou a função sem a regra da 0095) e
--    "Baixar meus dados" ganha os fundos e as imagens (só os dados, sem a imagem).

CREATE TABLE whatsapp_fundo_imagens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id   uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  imagem      bytea NOT NULL CHECK (octet_length(imagem) BETWEEN 1 AND 3145728),
  mimetype    text NOT NULL CHECK (mimetype IN ('image/webp', 'image/png', 'image/jpeg')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, person_id)
);
CREATE INDEX whatsapp_fundo_imagens_pessoa ON whatsapp_fundo_imagens (person_id);

ALTER TABLE whatsapp_fundo_imagens ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON whatsapp_fundo_imagens TO omni_app;
CREATE POLICY wa_fundo_imagens_minhas ON whatsapp_fundo_imagens FOR ALL TO omni_app
  USING (person_id = app.current_person_id()) WITH CHECK (person_id = app.current_person_id());

-- A imagem do fundo é sempre da própria pessoa (chave composta) e some com o fundo se for apagada.
ALTER TABLE whatsapp_fundos ADD COLUMN imagem_id uuid;
ALTER TABLE whatsapp_fundos ADD CONSTRAINT whatsapp_fundos_imagem_fkey
  FOREIGN KEY (imagem_id, person_id) REFERENCES whatsapp_fundo_imagens (id, person_id) ON DELETE CASCADE;
CREATE INDEX whatsapp_fundos_imagem ON whatsapp_fundos (imagem_id) WHERE imagem_id IS NOT NULL;
ALTER TABLE whatsapp_fundos DROP CONSTRAINT whatsapp_fundos_fundo_check;
ALTER TABLE whatsapp_fundos ADD CONSTRAINT whatsapp_fundos_fundo_check CHECK (
  (imagem_id IS NULL AND fundo ~ '^([a-z]{3,12}|#[0-9a-f]{6})\|(nenhum|pontos|grade|listras|malha|respiro|constelacao|gotas|cruzes|tubulacao|vendas|administrativo|planejamento)$')
  OR (imagem_id IS NOT NULL AND fundo = 'imagem|' || imagem_id::text)
);

-- Imagem que nenhum fundo usa mais (trocou o fundo, voltou ao geral, aplicou em todos): sai na hora.
CREATE FUNCTION app.whatsapp_fundo_imagem_solta() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF OLD.imagem_id IS NOT NULL AND (TG_OP = 'DELETE' OR NEW.imagem_id IS DISTINCT FROM OLD.imagem_id) THEN
      DELETE FROM whatsapp_fundo_imagens i
       WHERE i.id = OLD.imagem_id AND NOT EXISTS (SELECT 1 FROM whatsapp_fundos f WHERE f.imagem_id = OLD.imagem_id);
    END IF;
    RETURN NULL;
  END
  $$;
REVOKE ALL ON FUNCTION app.whatsapp_fundo_imagem_solta() FROM PUBLIC;
CREATE TRIGGER whatsapp_fundos_imagem_solta AFTER DELETE OR UPDATE OF imagem_id ON whatsapp_fundos
  FOR EACH ROW EXECUTE FUNCTION app.whatsapp_fundo_imagem_solta();

-- Retenção e "Baixar meus dados" (base: 0108).
CREATE OR REPLACE FUNCTION app.aplicar_retencao(p_aplicar boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  r jsonb := '{}'::jsonb;
  n bigint;
  v_missoes uuid[];
  v_mensagens uuid[];
  v_perguntas uuid[];
  v_emails uuid[];
  v_reunioes uuid[];
  v_tarefas uuid[];
BEGIN
  -- ------------------------------------------------------------ dados técnicos (0066)

  -- Sessões encerradas (expiradas ou revogadas) há mais de 30 dias.
  IF p_aplicar THEN
    DELETE FROM sessions WHERE coalesce(revoked_at, expires_at) < now() - interval '30 days';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM sessions WHERE coalesce(revoked_at, expires_at) < now() - interval '30 days';
  END IF;
  r := r || jsonb_build_object('sessoes', n);

  -- Avisos do sino: lidos há mais de 180 dias; qualquer um com mais de 1 ano.
  IF p_aplicar THEN
    DELETE FROM notifications WHERE (read_at IS NOT NULL AND created_at < now() - interval '180 days') OR created_at < now() - interval '365 days';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM notifications WHERE (read_at IS NOT NULL AND created_at < now() - interval '180 days') OR created_at < now() - interval '365 days';
  END IF;
  r := r || jsonb_build_object('avisos', n);

  -- Registro dos e-mails de aviso e das chamadas à IA (metadados): 1 ano.
  IF p_aplicar THEN
    DELETE FROM notification_emails WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM notification_emails WHERE created_at < now() - interval '365 days';
  END IF;
  r := r || jsonb_build_object('emails_de_aviso', n);
  IF p_aplicar THEN
    DELETE FROM llm_calls WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM llm_calls WHERE created_at < now() - interval '365 days';
  END IF;
  r := r || jsonb_build_object('chamadas_ia', n);

  -- Registro de downloads (alertas de risco): 1 ano.
  IF p_aplicar THEN
    PERFORM set_config('omni.retencao', 'on', true);
    DELETE FROM audit_log WHERE action = 'arquivo.baixado' AND at < now() - interval '365 days';
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM set_config('omni.retencao', 'off', true);
  ELSE
    SELECT count(*) INTO n FROM audit_log WHERE action = 'arquivo.baixado' AND at < now() - interval '365 days';
  END IF;
  r := r || jsonb_build_object('downloads', n);

  -- Alertas de risco: 2 anos.
  IF p_aplicar THEN
    DELETE FROM risk_alerts WHERE created_at < now() - interval '2 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM risk_alerts WHERE created_at < now() - interval '2 years';
  END IF;
  r := r || jsonb_build_object('alertas_de_risco', n);

  -- Termo aceito: IP e navegador anonimizados depois de 2 anos (a prova do aceite fica).
  IF p_aplicar THEN
    UPDATE terms_acceptances SET ip = NULL, user_agent = NULL WHERE aceito_em < now() - interval '2 years' AND (ip IS NOT NULL OR user_agent IS NOT NULL);
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM terms_acceptances WHERE aceito_em < now() - interval '2 years' AND (ip IS NOT NULL OR user_agent IS NOT NULL);
  END IF;
  r := r || jsonb_build_object('termos_anonimizados', n);

  -- ------------------------------------------------------------ dados de negócio (0081)

  -- Missões encerradas há mais de 5 anos (sem data de encerramento, conta de quando ficou inativa; 0083).
  v_missoes := ARRAY(
    SELECT id FROM missions WHERE NOT is_active AND coalesce(cycle_closed_at, closed_at, inativada_em) < now() - interval '5 years'
  );
  r := r || jsonb_build_object('missoes_vencidas', cardinality(v_missoes));

  -- Interno e Gerencial dessas missões, com as perguntas da IA (e o que elas geraram).
  v_mensagens := ARRAY(SELECT id FROM mission_messages WHERE mission_id = ANY (v_missoes));
  v_perguntas := ARRAY(SELECT id FROM ai_questions WHERE mission_id = ANY (v_missoes));
  SELECT count(*) INTO n FROM mission_message_files WHERE message_id = ANY (v_mensagens);
  r := r || jsonb_build_object('mensagens_dos_canais', cardinality(v_mensagens), 'arquivos_dos_canais', n, 'perguntas_da_ia', cardinality(v_perguntas));
  IF p_aplicar THEN
    INSERT INTO arquivos_para_apagar (sp_drive_id, sp_item_id, origem)
      SELECT sp_drive_id, sp_item_id, 'canal' FROM mission_message_files WHERE message_id = ANY (v_mensagens)
      ON CONFLICT DO NOTHING;
    DELETE FROM ai_deviations WHERE question_id = ANY (v_perguntas);
    DELETE FROM ai_unloadings WHERE question_id = ANY (v_perguntas);
    DELETE FROM ai_questions WHERE id = ANY (v_perguntas);
    DELETE FROM mission_messages WHERE id = ANY (v_mensagens);
  END IF;

  -- E-mails ligados a missões: vencem quando toda missão a que se ligam venceu (ou, sem ligação,
  -- recebidos há mais de 5 anos).
  v_emails := ARRAY(
    SELECT m.id FROM mail_messages m
     WHERE NOT EXISTS (SELECT 1 FROM mail_message_missions l WHERE l.message_id = m.id AND NOT (l.mission_id = ANY (v_missoes)))
       AND (EXISTS (SELECT 1 FROM mail_message_missions l WHERE l.message_id = m.id)
            OR coalesce(m.received_at, m.sent_at, m.first_seen_at) < now() - interval '5 years')
  );
  r := r || jsonb_build_object('emails_das_missoes', cardinality(v_emails));
  IF p_aplicar THEN
    DELETE FROM mail_messages WHERE id = ANY (v_emails);
  END IF;

  -- Reuniões do Teams: a mesma regra dos e-mails.
  v_reunioes := ARRAY(
    SELECT m.id FROM meetings m
     WHERE NOT EXISTS (SELECT 1 FROM meeting_missions l WHERE l.meeting_id = m.id AND NOT (l.mission_id = ANY (v_missoes)))
       AND (EXISTS (SELECT 1 FROM meeting_missions l WHERE l.meeting_id = m.id)
            OR coalesce(m.ends_at, m.starts_at, m.first_seen_at) < now() - interval '5 years')
  );
  r := r || jsonb_build_object('reunioes', cardinality(v_reunioes));
  IF p_aplicar THEN
    DELETE FROM meetings WHERE id = ANY (v_reunioes);
  END IF;

  -- WhatsApp guardado no Omni e envios pelo Omni: 5 anos.
  IF p_aplicar THEN
    DELETE FROM whatsapp_messages WHERE coalesce(sent_at, created_at) < now() - interval '5 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_messages WHERE coalesce(sent_at, created_at) < now() - interval '5 years';
  END IF;
  r := r || jsonb_build_object('whatsapp_mensagens', n);
  IF p_aplicar THEN
    DELETE FROM whatsapp_outbox WHERE created_at < now() - interval '5 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_outbox WHERE created_at < now() - interval '5 years';
  END IF;
  r := r || jsonb_build_object('whatsapp_envios', n);
  -- Ligações do celular (0108): como o WhatsApp guardado no Omni, 5 anos.
  IF p_aplicar THEN
    DELETE FROM whatsapp_call_log WHERE started_at < now() - interval '5 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_call_log WHERE started_at < now() - interval '5 years';
  END IF;
  r := r || jsonb_build_object('whatsapp_ligacoes_do_celular', n);
  IF p_aplicar THEN
    DELETE FROM mail_outbox WHERE created_at < now() - interval '5 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM mail_outbox WHERE created_at < now() - interval '5 years';
  END IF;
  r := r || jsonb_build_object('emails_enviados', n);

  -- Cabeçalhos da caixa pessoal (caixa única): 1 ano depois da janela de 90 dias.
  IF p_aplicar THEN
    DELETE FROM mail_items WHERE coalesce(received_at, sent_at, created_at) < now() - interval '455 days';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM mail_items WHERE coalesce(received_at, sent_at, created_at) < now() - interval '455 days';
  END IF;
  r := r || jsonb_build_object('caixa_pessoal', n);

  -- Tarefas pessoais (fora de projeto) de quem foi desativado há mais de 2 anos.
  v_tarefas := ARRAY(
    SELECT t.id FROM tasks t JOIN people p ON p.id = t.owner_person_id
     WHERE t.project_id IS NULL AND NOT p.active AND p.deactivated_at < now() - interval '2 years'
  );
  SELECT count(*) INTO n FROM task_attachments WHERE task_id = ANY (v_tarefas);
  r := r || jsonb_build_object('tarefas_pessoais', cardinality(v_tarefas), 'anexos_das_tarefas', n);

  -- Figurinhas do Omni (0095): da pessoa desativada há 2 anos, como as tarefas pessoais. A 0108
  -- recriou esta função sem esta regra; volta aqui.
  IF p_aplicar THEN
    DELETE FROM whatsapp_figurinhas f USING people p WHERE p.id = f.person_id AND NOT p.active AND p.deactivated_at < now() - interval '2 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_figurinhas f JOIN people p ON p.id = f.person_id WHERE NOT p.active AND p.deactivated_at < now() - interval '2 years';
  END IF;
  r := r || jsonb_build_object('figurinhas', n);

  -- Imagens de fundo das conversas (0113): da pessoa desativada há 2 anos (o fundo que usa a
  -- imagem sai junto, pela chave estrangeira).
  IF p_aplicar THEN
    DELETE FROM whatsapp_fundo_imagens i USING people p WHERE p.id = i.person_id AND NOT p.active AND p.deactivated_at < now() - interval '2 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_fundo_imagens i JOIN people p ON p.id = i.person_id WHERE NOT p.active AND p.deactivated_at < now() - interval '2 years';
  END IF;
  r := r || jsonb_build_object('imagens_de_fundo', n);
  IF p_aplicar THEN
    INSERT INTO arquivos_para_apagar (sp_drive_id, sp_item_id, origem)
      SELECT sp_drive_id, sp_item_id, 'tarefa' FROM task_attachments WHERE task_id = ANY (v_tarefas)
      ON CONFLICT DO NOTHING;
    DELETE FROM tasks WHERE id = ANY (v_tarefas);
  END IF;

  SELECT count(*) INTO n FROM arquivos_para_apagar;
  RETURN r || jsonb_build_object('arquivos_na_fila', n, 'aplicado', p_aplicar);
END $$;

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
      'assinatura_de_email', (SELECT signature FROM email_signatures WHERE person_id = eu)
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
    'figurinhas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', mimetype, 'bytes', octet_length(imagem), 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_figurinhas WHERE person_id = eu),
    'fundos_das_conversas', (SELECT coalesce(jsonb_agg(jsonb_build_object('conversa', chat_id, 'fundo', fundo, 'em', updated_at) ORDER BY chat_id NULLS FIRST), '[]') FROM whatsapp_fundos WHERE person_id = eu),
    'imagens_de_fundo', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', mimetype, 'bytes', octet_length(imagem), 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_fundo_imagens WHERE person_id = eu),
    'ligacoes_do_celular', (SELECT coalesce(jsonb_agg(jsonb_build_object('contato', coalesce(l.peer_phone, l.peer_jid), 'recebida', l.incoming, 'video', l.video, 'resultado', l.result, 'inicio', l.started_at, 'segundos', l.duration_s) ORDER BY l.started_at), '[]')
                              FROM whatsapp_call_log l JOIN whatsapp_numbers n ON n.id = l.number_id WHERE n.owner_person_id = eu),
    'whatsapp_conversas_favoritas', (SELECT coalesce(jsonb_agg(jsonb_build_object('conversa', chat_id, 'em', created_at) ORDER BY created_at), '[]') FROM whatsapp_chat_favorites WHERE person_id = eu),
    'pastas_pessoais', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'nome', nome) ORDER BY ordem), '[]') FROM pastas_pessoais WHERE person_id = eu),
    'alertas_de_risco', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', kind, 'motivo', reason, 'em', created_at, 'visto_em', reviewed_at) ORDER BY created_at), '[]') FROM risk_alerts WHERE person_id = eu),
    'auditoria', (SELECT coalesce(jsonb_agg(jsonb_build_object('acao', action, 'tipo', entity_type, 'em', at) ORDER BY at), '[]') FROM audit_log WHERE actor_person_id = eu)
  ) INTO r;
  RETURN r;
END $$;

