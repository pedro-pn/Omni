-- Motivo da desconexão do WhatsApp (07/12/2026). Quando o WhatsApp tira o aparelho do Omni do número
-- ("device_removed", código 401) ou recusa a conexão (403), a Evolution encerra a sessão e não tenta de
-- novo; o webhook só gravava "desconectado", e quem responde pelo número não sabia por quê. O código vem
-- no connection.update (statusReason) e vira um texto fixo em last_error — nada do que o WhatsApp mandou
-- é guardado. Conectar de novo (app.whatsapp_registrar_conexao) limpa o texto.

CREATE FUNCTION app.whatsapp_motivo_da_desconexao(p_instancia text, p_codigo integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_texto text := CASE p_codigo
      WHEN 401 THEN 'O WhatsApp tirou o Omni dos aparelhos conectados deste número. Conecte de novo pelo QR code.'
      WHEN 403 THEN 'O WhatsApp recusou a conexão deste número. Confira a conta no celular antes de conectar de novo.'
    END;
  BEGIN
    IF v_texto IS NULL THEN RETURN; END IF;
    UPDATE whatsapp_numbers SET last_error = v_texto
     WHERE instance_name = p_instancia AND status = 'desconectado';
  END $$;

REVOKE ALL ON FUNCTION app.whatsapp_motivo_da_desconexao(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.whatsapp_motivo_da_desconexao(text, integer) TO omni_app;
