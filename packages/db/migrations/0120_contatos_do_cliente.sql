-- 0120 · Contatos do cliente na missão (11/12/2026).
--
-- O Prisma diz quem são as pessoas do cliente em cada venda: o contato principal e as
-- pessoas da oportunidade (aba Pessoas, com os papéis) e os participantes que o Omni
-- enviou à missão. O Omni passa a guardar essas listas e copia só os contatos citados
-- por elas — não a base de contatos do Prisma — para a aba Contatos da missão.
--
-- * prisma_deals.contact_id / stakeholders e prisma_missions.participants: as listas
--   atuais (só o worker escreve; ausente no evento mantém o que o Omni tem).
-- * prisma_contacts: nome, cargo, empresa, e-mails e telefones dos contatos citados
--   por uma missão do Omni. Sai quando nenhuma missão o cita mais (o worker a cada
--   rodada; a retenção é a rede). Excluído no Prisma vira só a marca, sem os dados.
-- * A tela não lê essas tabelas: app.contatos_do_cliente(missão) devolve os contatos
--   só para quem vê o Interno da missão (a mesma regra dos Participantes).

ALTER TABLE prisma_deals
  ADD COLUMN contact_id   text,
  ADD COLUMN stakeholders jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(stakeholders) = 'array');
ALTER TABLE prisma_missions
  ADD COLUMN participants jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(participants) = 'array');
CREATE INDEX prisma_deals_mission ON prisma_deals (prisma_mission_id) WHERE prisma_mission_id IS NOT NULL;

CREATE TABLE prisma_contacts (
  id                 text PRIMARY KEY,
  -- Contato consolidado em outro no Prisma (alias): o principal, que também é copiado.
  canonical_id       text,
  name               text,
  title              text,
  company_id         text,
  emails             text[] NOT NULL DEFAULT '{}',
  phones             text[] NOT NULL DEFAULT '{}',
  deleted_at         timestamptz,
  prisma_updated_at  timestamptz,
  synced_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prisma_contacts_synced ON prisma_contacts (synced_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON prisma_contacts TO omni_worker;
ALTER TABLE prisma_contacts ENABLE ROW LEVEL SECURITY;
-- Só o worker; a tela usa app.contatos_do_cliente (sem GRANT nem política para omni_app).
CREATE POLICY pcontacts_worker ON prisma_contacts FOR ALL TO omni_worker USING (true) WITH CHECK (true);

-- Na próxima rodada, o worker relê tudo do Prisma (carga completa) e preenche as listas novas.
UPDATE sync_state SET last_full_at = NULL WHERE source = 'prisma' AND resource = 'carga';

-- ---------------------------------------------------------------- quem cada missão cita

-- Contatos que cada missão do Omni cita no Prisma: o contato principal e as pessoas das
-- oportunidades da missão (pelo vínculo da oportunidade ou pela lista da missão) e os
-- participantes da missão. Sem p_mission, todas.
CREATE FUNCTION app.prisma_contatos_citados(p_mission uuid DEFAULT NULL)
  RETURNS TABLE (mission_id uuid, contact_id text, origem text, papeis text[])
  LANGUAGE sql STABLE SET search_path = public, pg_temp
  AS $$
    WITH missoes AS (
      SELECT l.mission_id, pm.id, pm.deal_ids, pm.participants
        FROM prisma_mission_links l
        JOIN prisma_missions pm ON pm.id = l.prisma_mission_id AND pm.deleted_at IS NULL
       WHERE p_mission IS NULL OR l.mission_id = p_mission
    ), oportunidades AS (
      SELECT DISTINCT m.mission_id, d.id, d.contact_id, d.stakeholders
        FROM missoes m
        JOIN prisma_deals d ON (d.prisma_mission_id = m.id OR d.id = ANY (m.deal_ids)) AND d.deleted_at IS NULL
    )
    SELECT o.mission_id, o.contact_id, 'oportunidade', '{}'::text[]
      FROM oportunidades o
     WHERE nullif(o.contact_id, '') IS NOT NULL
    UNION ALL
    SELECT o.mission_id, s->>'contactId', 'pessoa',
           ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(s->'roles') = 'array' THEN s->'roles' ELSE '[]'::jsonb END))
      FROM oportunidades o
      CROSS JOIN LATERAL jsonb_array_elements(o.stakeholders) s
     WHERE nullif(s->>'contactId', '') IS NOT NULL
    UNION ALL
    SELECT m.mission_id, p->>'contactId', 'participante', '{}'::text[]
      FROM missoes m
      CROSS JOIN LATERAL jsonb_array_elements(m.participants) p
     WHERE nullif(p->>'contactId', '') IS NOT NULL
  $$;
REVOKE ALL ON FUNCTION app.prisma_contatos_citados(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.prisma_contatos_citados(uuid) TO omni_worker;

-- Os ids que a cópia guarda: os citados e o principal de cada citado consolidado.
CREATE FUNCTION app.prisma_contatos_citados_ids()
  RETURNS TABLE (id text)
  LANGUAGE sql STABLE SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT x.contact_id FROM app.prisma_contatos_citados() x
    UNION
    SELECT c.canonical_id
      FROM app.prisma_contatos_citados() x
      JOIN prisma_contacts c ON c.id = x.contact_id
     WHERE c.canonical_id IS NOT NULL
  $$;
REVOKE ALL ON FUNCTION app.prisma_contatos_citados_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.prisma_contatos_citados_ids() TO omni_worker;

-- ---------------------------------------------------------------- para a tela

-- Contatos do cliente da missão, um por citação (a tela junta): só para quem vê o Interno.
-- Contato consolidado aparece pelo principal; excluído no Prisma não aparece.
CREATE FUNCTION app.contatos_do_cliente(p_mission uuid)
  RETURNS TABLE (contact_id text, nome text, cargo text, empresa text, emails text[], telefones text[], origem text, papeis text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH pode AS (SELECT app.ve_interno(p_mission, app.current_person_id()) AS ok)
    SELECT coalesce(k.id, c.id), coalesce(k.name, c.name), coalesce(k.title, c.title), e.name,
           coalesce(k.emails, c.emails), coalesce(k.phones, c.phones), x.origem, x.papeis
      FROM pode
      CROSS JOIN app.prisma_contatos_citados(p_mission) x
      JOIN prisma_contacts c ON c.id = x.contact_id AND c.deleted_at IS NULL
      LEFT JOIN prisma_contacts k ON k.id = c.canonical_id AND k.id <> c.id AND k.deleted_at IS NULL
      LEFT JOIN prisma_companies e ON e.id = coalesce(k.company_id, c.company_id) AND e.deleted_at IS NULL
     WHERE pode.ok
  $$;
REVOKE ALL ON FUNCTION app.contatos_do_cliente(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.contatos_do_cliente(uuid) TO omni_app;

-- ---------------------------------------------------------------- retenção (base: 0119)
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

  -- Pastas e estado das figurinhas (0119): da pessoa desativada há 2 anos, como as figurinhas.
  IF p_aplicar THEN
    DELETE FROM whatsapp_figurinha_pastas f USING people p WHERE p.id = f.person_id AND NOT p.active AND p.deactivated_at < now() - interval '2 years';
    GET DIAGNOSTICS n = ROW_COUNT;
    DELETE FROM whatsapp_figurinhas_estado f USING people p WHERE p.id = f.person_id AND NOT p.active AND p.deactivated_at < now() - interval '2 years';
  ELSE
    SELECT count(*) INTO n FROM whatsapp_figurinha_pastas f JOIN people p ON p.id = f.person_id WHERE NOT p.active AND p.deactivated_at < now() - interval '2 years';
  END IF;
  r := r || jsonb_build_object('pastas_de_figurinhas', n);

  -- Imagens de fundo das conversas (0113): da pessoa desativada há 2 anos (o fundo que usa a
  -- imagem sai junto, pela chave estrangeira).
  IF p_aplicar THEN
    DELETE FROM whatsapp_fundo_imagens i USING people p WHERE p.id = i.person_id AND NOT p.active AND p.deactivated_at < now() - interval '2 years';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM whatsapp_fundo_imagens i JOIN people p ON p.id = i.person_id WHERE NOT p.active AND p.deactivated_at < now() - interval '2 years';
  END IF;
  r := r || jsonb_build_object('imagens_de_fundo', n);

  -- Avisos de novidade vistos (0115): um ano depois de vistos (a novidade já saiu do ar há muito).
  IF p_aplicar THEN
    DELETE FROM novidades_vistas WHERE vista_em < now() - interval '1 year';
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM novidades_vistas WHERE vista_em < now() - interval '1 year';
  END IF;
  r := r || jsonb_build_object('novidades_vistas', n);

  -- Contatos do Prisma (0120): a cópia só vale enquanto uma missão do Omni cita o contato (ou é o
  -- principal de um citado). O worker já tira a cada rodada; isto é a rede quando ele para.
  IF p_aplicar THEN
    DELETE FROM prisma_contacts c WHERE c.id NOT IN (SELECT id FROM app.prisma_contatos_citados_ids());
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    SELECT count(*) INTO n FROM prisma_contacts c WHERE c.id NOT IN (SELECT id FROM app.prisma_contatos_citados_ids());
  END IF;
  r := r || jsonb_build_object('contatos_prisma', n);
  IF p_aplicar THEN
    INSERT INTO arquivos_para_apagar (sp_drive_id, sp_item_id, origem)
      SELECT sp_drive_id, sp_item_id, 'tarefa' FROM task_attachments WHERE task_id = ANY (v_tarefas)
      ON CONFLICT DO NOTHING;
    DELETE FROM tasks WHERE id = ANY (v_tarefas);
  END IF;

  SELECT count(*) INTO n FROM arquivos_para_apagar;
  RETURN r || jsonb_build_object('arquivos_na_fila', n, 'aplicado', p_aplicar);
END $$;
