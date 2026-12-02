-- Missão liberada para quem está no grupo do WhatsApp dela (02/12/2026). Quem tem, no próprio
-- número do Omni, um grupo ligado à missão passa a ver a missão (como em 0045: a missão, RDOs,
-- relatórios, Entrega B e pastas da missão; canais, e-mails e Gestão seguem as regras próprias) —
-- desde que o MESMO grupo também esteja ligado a ela no número de outra pessoa que já vê a missão
-- pelas regras de sempre (diretoria, administração, gerentes, Interno, responsáveis, equipe
-- alocada, membros, liberados). Assim, criar sozinho um grupo "Missão XXXX" (que se liga à
-- missão pelo nome, 0093) ou ligar um grupo à mão não abre a missão.

-- As regras de sempre (0045), para uma pessoa qualquer: quem confirma o grupo.
CREATE FUNCTION app.ve_missao_de(p_mission uuid, p_person uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (SELECT 1 FROM people WHERE id = p_person AND active) AND (
         EXISTS (SELECT 1 FROM person_profiles WHERE person_id = p_person AND profile IN ('diretoria', 'admin', 'gerente'))
      OR app.ve_interno(p_mission, p_person)
      OR EXISTS (SELECT 1 FROM mission_members m
                  WHERE m.mission_id = p_mission AND m.person_id = p_person AND m.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM mission_responsibles r JOIN people p ON lower(p.email) = lower(r.email)
                  WHERE r.mission_id = p_mission AND p.id = p_person)
      OR EXISTS (SELECT 1 FROM mission_allocations a JOIN people p ON p.filtroapp_collaborator_id = a.collaborator_id
                  WHERE a.mission_id = p_mission AND a.deleted_at IS NULL AND p.id = p_person)
      OR EXISTS (SELECT 1 FROM mission_viewers v WHERE v.mission_id = p_mission AND v.person_id = p_person)
    )
  $$;
REVOKE ALL ON FUNCTION app.ve_missao_de(uuid, uuid) FROM PUBLIC;

-- Missões que a pessoa atual vê pelo grupo do WhatsApp (com a confirmação acima).
CREATE FUNCTION app.missoes_pelo_grupo() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp ROWS 20
  AS $$
    SELECT DISTINCT l.mission_id
      FROM people eu
      JOIN whatsapp_numbers n ON n.owner_person_id = eu.id AND n.status <> 'removido'
      JOIN whatsapp_chats c ON c.number_id = n.id AND c.is_group
      JOIN whatsapp_chat_missions l ON l.chat_id = c.id
     WHERE eu.id = app.current_person_id() AND eu.active
       AND EXISTS (
         SELECT 1
           FROM whatsapp_chats c2
           JOIN whatsapp_numbers n2 ON n2.id = c2.number_id AND n2.status <> 'removido'
           JOIN whatsapp_chat_missions l2 ON l2.chat_id = c2.id AND l2.mission_id = l.mission_id
          WHERE c2.jid = c.jid AND c2.is_group AND n2.owner_person_id <> eu.id
            AND app.ve_missao_de(l.mission_id, n2.owner_person_id))
  $$;
REVOKE ALL ON FUNCTION app.missoes_pelo_grupo() FROM PUBLIC;

-- O mesmo grupo em outros números (pelo endereço do grupo).
CREATE INDEX whatsapp_chats_grupo_jid ON whatsapp_chats (jid) WHERE is_group;

-- A regra por linha e a em conjunto (0072) ganham o caminho pelo grupo; continuam equivalentes.
CREATE OR REPLACE FUNCTION app.ve_missao(p_mission uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (SELECT 1 FROM people WHERE id = app.current_person_id() AND active) AND (
         app.has_profile('diretoria') OR app.has_profile('admin') OR app.has_profile('gerente')
      OR app.ve_interno(p_mission, app.current_person_id())
      OR EXISTS (SELECT 1 FROM mission_members m
                  WHERE m.mission_id = p_mission AND m.person_id = app.current_person_id() AND m.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM mission_responsibles r JOIN people p ON lower(p.email) = lower(r.email)
                  WHERE r.mission_id = p_mission AND p.id = app.current_person_id())
      OR EXISTS (SELECT 1 FROM mission_allocations a JOIN people p ON p.filtroapp_collaborator_id = a.collaborator_id
                  WHERE a.mission_id = p_mission AND a.deleted_at IS NULL AND p.id = app.current_person_id())
      OR EXISTS (SELECT 1 FROM mission_viewers v WHERE v.mission_id = p_mission AND v.person_id = app.current_person_id())
      OR p_mission IN (SELECT app.missoes_pelo_grupo())
    )
  $$;

CREATE OR REPLACE FUNCTION app.missoes_que_vejo() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp ROWS 200
  AS $$
    WITH eu AS (SELECT id, email FROM people WHERE id = app.current_person_id() AND active)
    SELECT m.id FROM missions m, eu
     WHERE app.has_profile('diretoria') OR app.has_profile('admin') OR app.has_profile('gerente')
    UNION SELECT x FROM app.internos_que_vejo() x
    UNION SELECT mm.mission_id FROM mission_members mm JOIN eu ON eu.id = mm.person_id WHERE mm.removed_at IS NULL
    UNION SELECT r.mission_id FROM mission_responsibles r JOIN eu ON lower(eu.email) = lower(r.email)
    UNION SELECT a.mission_id FROM mission_allocations a JOIN people p ON p.filtroapp_collaborator_id = a.collaborator_id JOIN eu ON eu.id = p.id
           WHERE a.deleted_at IS NULL
    UNION SELECT v.mission_id FROM mission_viewers v JOIN eu ON eu.id = v.person_id
    UNION SELECT x FROM app.missoes_pelo_grupo() x
  $$;
