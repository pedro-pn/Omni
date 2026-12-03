-- Desempenho da missão pelo grupo do WhatsApp (03/12/2026). Na produção, a 0107 levou o
-- Postgres a 240–400% de CPU: listar conversas chegou a 114 s e listar missões a 69 s.
--
-- Causa: em app.missoes_pelo_grupo(), o planejador avaliava app.ve_missao_de() para CADA
-- número de WhatsApp antes de conferir se o número estava no grupo (filtro do Seq Scan em
-- whatsapp_numbers) — milhares de chamadas de ~0,5 ms numa execução só —, e
-- app.missoes_que_vejo() fazia isso em toda consulta com RLS de missão, até para diretoria,
-- administração e gerentes, que já veem todas. A regra por linha app.ve_missao() recalculava
-- o conjunto inteiro a cada missão.
--
-- Aqui a REGRA É A MESMA (0107); muda só a ordem do cálculo:
--   1. os grupos dos meus números ligados a missões (poucos);
--   2. os donos dos outros números em que o mesmo grupo está ligado à mesma missão;
--   3. a confirmação pelas regras de sempre (0045, as de app.ve_missao_de) como consultas
--      pelos índices, só nesses pares — nada de função por linha.
-- O teste desempenho-rls.test.ts confere que o resultado é igual ao da 0107 (com
-- app.ve_missao_de, que continua como a referência) e ao da regra por linha.

DROP FUNCTION app.missoes_pelo_grupo();

-- p_mission: só essa missão (para a regra por linha); NULL: todas.
CREATE FUNCTION app.missoes_pelo_grupo(p_mission uuid DEFAULT NULL) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp ROWS 20
  AS $$
    WITH eu AS MATERIALIZED (
      SELECT id FROM people WHERE id = app.current_person_id() AND active
    ), meus AS MATERIALIZED (
      SELECT DISTINCT c.jid, l.mission_id
        FROM eu
        JOIN whatsapp_numbers n ON n.owner_person_id = eu.id AND n.status <> 'removido'
        JOIN whatsapp_chats c ON c.number_id = n.id AND c.is_group
        JOIN whatsapp_chat_missions l ON l.chat_id = c.id
       WHERE p_mission IS NULL OR l.mission_id = p_mission
    ), outros AS MATERIALIZED (
      SELECT DISTINCT meus.mission_id, n2.owner_person_id AS dono
        FROM meus
        JOIN whatsapp_chats c2 ON c2.jid = meus.jid AND c2.is_group
        JOIN whatsapp_chat_missions l2 ON l2.chat_id = c2.id AND l2.mission_id = meus.mission_id
        JOIN whatsapp_numbers n2 ON n2.id = c2.number_id AND n2.status <> 'removido'
       WHERE n2.owner_person_id <> (SELECT id FROM eu)
    )
    -- As regras de app.ve_missao_de (0107) — perfis, app.ve_interno e as da 0045 — para o dono.
    SELECT DISTINCT o.mission_id
      FROM outros o
      JOIN people p ON p.id = o.dono AND p.active
     WHERE EXISTS (SELECT 1 FROM person_profiles pp WHERE pp.person_id = o.dono AND pp.profile IN ('diretoria', 'admin', 'gerente'))
        OR EXISTS (SELECT 1 FROM mission_members m
                    WHERE m.mission_id = o.mission_id AND m.person_id = o.dono AND m.removed_at IS NULL)
        OR EXISTS (SELECT 1 FROM mission_responsibles r
                    WHERE r.mission_id = o.mission_id AND lower(r.email) = lower(p.email))
        OR EXISTS (SELECT 1 FROM mission_allocations a
                    WHERE a.mission_id = o.mission_id AND a.collaborator_id = p.filtroapp_collaborator_id AND a.deleted_at IS NULL)
        OR EXISTS (SELECT 1 FROM mission_viewers v WHERE v.mission_id = o.mission_id AND v.person_id = o.dono)
        OR EXISTS (SELECT 1 FROM mission_function_access fa JOIN function_assignments f ON f.function_code = fa.function_code
                    WHERE fa.mission_id = o.mission_id AND f.person_id = o.dono
                      AND f.starts_on <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
                      AND (f.ends_on IS NULL OR f.ends_on >= (now() AT TIME ZONE 'America/Sao_Paulo')::date))
  $$;
REVOKE ALL ON FUNCTION app.missoes_pelo_grupo(uuid) FROM PUBLIC;

-- A regra por linha: só a missão pedida, não o conjunto inteiro a cada linha.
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
      OR EXISTS (SELECT 1 FROM app.missoes_pelo_grupo(p_mission))
    )
  $$;

-- O conjunto (usado pelas políticas de missions, RDOs, Entrega B…): diretoria, administração e
-- gerentes veem todas, sem calcular as outras regras; para os demais, as mesmas uniões da 0107.
CREATE OR REPLACE FUNCTION app.missoes_que_vejo() RETURNS SETOF uuid
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp ROWS 200
  AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM people WHERE id = app.current_person_id() AND active) THEN
      RETURN;
    END IF;
    IF app.has_profile('diretoria') OR app.has_profile('admin') OR app.has_profile('gerente') THEN
      RETURN QUERY SELECT m.id FROM missions m;
      RETURN;
    END IF;
    RETURN QUERY
      WITH eu AS (SELECT id, email FROM people WHERE id = app.current_person_id() AND active)
      SELECT x FROM app.internos_que_vejo() x
      UNION SELECT mm.mission_id FROM mission_members mm JOIN eu ON eu.id = mm.person_id WHERE mm.removed_at IS NULL
      UNION SELECT r.mission_id FROM mission_responsibles r JOIN eu ON lower(eu.email) = lower(r.email)
      UNION SELECT a.mission_id FROM mission_allocations a JOIN people p ON p.filtroapp_collaborator_id = a.collaborator_id JOIN eu ON eu.id = p.id
             WHERE a.deleted_at IS NULL
      UNION SELECT v.mission_id FROM mission_viewers v JOIN eu ON eu.id = v.person_id
      UNION SELECT x FROM app.missoes_pelo_grupo() x;
  END
  $$;
