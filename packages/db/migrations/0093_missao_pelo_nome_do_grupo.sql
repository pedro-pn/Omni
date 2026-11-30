-- Missões dentro do WhatsApp (30/11/2026): o grupo cujo nome começa com "Missão XXXX" é o grupo
-- da missão XXXX e se liga a ela sozinho (antes, só a sugestão pelo número no nome). Liga quando o
-- grupo chega ou muda de nome e quando a missão chega do filtroAPP depois do grupo. A recusa
-- ("Não é desta missão", ou desligar à mão) vale: em whatsapp_link_dismissals, não religa.

-- O código da missão no começo do nome do grupo ("Missão 5851 - Cliente", "MISSAO 5851", "Missão: 5851").
CREATE FUNCTION app.codigo_da_missao_no_grupo(p_nome text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp
  AS $$
    SELECT substring(p_nome FROM '^\s*[Mm][Ii][Ss][Ss][AaÃãÁáÂâ][Oo]\s*[-:#.nºNº°]*\s*(\d{4})(?:\D|$)')
  $$;
REVOKE ALL ON FUNCTION app.codigo_da_missao_no_grupo(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.codigo_da_missao_no_grupo(text) TO omni_app, omni_worker;

-- Liga os grupos com o nome desta missão (todos, ou só um) que não foram recusados.
CREATE FUNCTION app.ligar_grupos_da_missao(p_chat uuid DEFAULT NULL, p_mission uuid DEFAULT NULL) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v integer;
  BEGIN
    INSERT INTO whatsapp_chat_missions (chat_id, mission_id, linked_by)
    SELECT c.id, m.id, NULL
      FROM whatsapp_chats c
      JOIN missions m ON m.code = app.codigo_da_missao_no_grupo(c.name)
     WHERE c.is_group
       AND (p_chat IS NULL OR c.id = p_chat)
       AND (p_mission IS NULL OR m.id = p_mission)
       AND NOT EXISTS (SELECT 1 FROM whatsapp_link_dismissals d WHERE d.chat_id = c.id AND d.mission_id = m.id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v = ROW_COUNT;
    RETURN v;
  END $$;
REVOKE ALL ON FUNCTION app.ligar_grupos_da_missao(uuid, uuid) FROM PUBLIC;

CREATE FUNCTION app.grupo_da_missao_pelo_nome() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF TG_TABLE_NAME = 'whatsapp_chats' THEN
      IF NEW.is_group AND app.codigo_da_missao_no_grupo(NEW.name) IS NOT NULL THEN
        PERFORM app.ligar_grupos_da_missao(NEW.id, NULL);
      END IF;
    ELSE
      PERFORM app.ligar_grupos_da_missao(NULL, NEW.id);
    END IF;
    RETURN NULL;
  END $$;
REVOKE ALL ON FUNCTION app.grupo_da_missao_pelo_nome() FROM PUBLIC;

CREATE TRIGGER grupo_da_missao_pelo_nome AFTER INSERT OR UPDATE OF name ON whatsapp_chats
  FOR EACH ROW WHEN (NEW.is_group) EXECUTE FUNCTION app.grupo_da_missao_pelo_nome();
CREATE TRIGGER grupos_da_missao_nova AFTER INSERT OR UPDATE OF code ON missions
  FOR EACH ROW EXECUTE FUNCTION app.grupo_da_missao_pelo_nome();

-- Os grupos que já existem.
SELECT app.ligar_grupos_da_missao();
