-- Dados do grupo pelo Omni (30/11/2026): renomeado no painel de dados, o nome novo aparece na hora
-- (o job whatsapp-perfis só relê a cada 30 min). Só o dono do número; só grupo. Renomear para
-- "Missão XXXX" liga o grupo à missão pelo gatilho da 0093.

CREATE FUNCTION app.whatsapp_nome_do_grupo(p_chat uuid, p_nome text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE v_ok boolean;
  BEGIN
    IF p_nome IS NULL OR length(btrim(p_nome)) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'Nome inválido.' USING ERRCODE = '22023';
    END IF;
    UPDATE whatsapp_chats c SET name = btrim(p_nome)
     WHERE c.id = p_chat AND c.is_group AND app.ve_numero_whatsapp(c.number_id);
    GET DIAGNOSTICS v_ok = ROW_COUNT;
    RETURN v_ok;
  END $$;
REVOKE ALL ON FUNCTION app.whatsapp_nome_do_grupo(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_nome_do_grupo(uuid, text) TO omni_app;
