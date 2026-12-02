-- Número que acabou de conectar (02/12/2026): o worker lê na hora os nomes, as fotos e a agenda
-- dele (job whatsapp-ao-conectar), sem esperar as rodadas de 30 min (nomes) e 6 h (agenda). Antes,
-- quem acabava de conectar via "Contato" e "Grupo" no lugar dos nomes por horas.
-- Vale para todo caminho que conecta: webhook (app.whatsapp_registrar_conexao) e a conferência
-- de 5 min do worker (whatsapp-estado). O aviso leva só o id do número.
CREATE FUNCTION app.whatsapp_avisar_conexao() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    PERFORM pg_notify('omni_whatsapp_conectado', NEW.id::text);
    RETURN NULL;
  END
  $$;
REVOKE ALL ON FUNCTION app.whatsapp_avisar_conexao() FROM PUBLIC;

CREATE TRIGGER whatsapp_numero_conectou
  AFTER UPDATE OF status ON whatsapp_numbers
  FOR EACH ROW WHEN (NEW.status = 'conectado' AND OLD.status IS DISTINCT FROM 'conectado')
  EXECUTE FUNCTION app.whatsapp_avisar_conexao();

CREATE TRIGGER whatsapp_numero_criado_conectado
  AFTER INSERT ON whatsapp_numbers
  FOR EACH ROW WHEN (NEW.status = 'conectado')
  EXECUTE FUNCTION app.whatsapp_avisar_conexao();
