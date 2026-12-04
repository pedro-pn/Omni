-- Motivo do fim das ligações pelo Omni (04/12/2026). O serviço de voz já mandava (`endReason`) e o
-- Omni descartava: a ligação feita que ninguém atendeu aparecia como "Feita", igual a uma conversa.
-- Com o motivo, a lista mostra "Não atendida" (45 s chamando sem resposta, o contato recusou ou quem
-- ligou desistiu) separada de "Não completada" (a ligação nem chegou a tocar, ex.: falha ao discar).
-- Só o código do motivo, sem texto livre; motivo novo do serviço de voz entra sem migration.
ALTER TABLE whatsapp_calls ADD COLUMN end_reason text CHECK (end_reason IS NULL OR end_reason ~ '^[a-z_]{1,40}$');

-- Mesmo corpo da 0050, com o motivo. O parâmetro novo tem padrão: o web da versão anterior, ainda no
-- ar durante a publicação, continua chamando com 13 argumentos.
DROP FUNCTION app.chamada_registrar(uuid,uuid,text,text,text,text,timestamptz,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz);
CREATE FUNCTION app.chamada_registrar(
  p_number uuid, p_owner uuid, p_record text, p_peer text, p_direction text,
  p_state text, p_created timestamptz, p_started timestamptz, p_ended timestamptz,
  p_recording boolean, p_audio boolean, p_error boolean, p_expires timestamptz,
  p_end_reason text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_call whatsapp_calls; v_allowed boolean;
BEGIN
  IF p_end_reason IS NOT NULL AND p_end_reason !~ '^[a-z_]{1,40}$' THEN p_end_reason := NULL; END IF;
  SELECT * INTO v_call FROM whatsapp_calls WHERE number_id=p_number AND owner_person_id=p_owner AND recording_id=p_record FOR UPDATE;
  SELECT coalesce((SELECT can_record FROM whatsapp_call_permissions WHERE person_id=p_owner),false) INTO v_allowed;
  IF v_call.id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM whatsapp_numbers n JOIN people p ON p.id=n.owner_person_id
      WHERE n.id=p_number AND n.owner_person_id=p_owner AND n.status<>'removido' AND p.active) THEN RETURN false; END IF;
    IF p_recording AND NOT v_allowed THEN RETURN false; END IF;
    INSERT INTO whatsapp_calls(number_id,owner_person_id,recording_id,peer,direction,state,created_at,started_at,ended_at,recording,audio,recording_error,expires_at,end_reason)
      VALUES(p_number,p_owner,p_record,p_peer,p_direction,p_state,p_created,p_started,p_ended,p_recording,p_audio AND p_recording,p_error,least(p_expires,p_created+interval '10 years'),
        CASE WHEN p_ended IS NOT NULL THEN p_end_reason END);
  ELSE
    IF v_call.ended_at IS NOT NULL AND p_ended IS NULL THEN RETURN true; END IF;
    IF p_recording AND NOT v_call.recording AND NOT v_allowed THEN RETURN false; END IF;
    UPDATE whatsapp_calls SET state=p_state, started_at=coalesce(p_started,started_at), ended_at=coalesce(p_ended,ended_at),
      recording=recording OR p_recording, audio=p_audio AND p_recording AND deleted_at IS NULL,
      recording_error=p_error,
      end_reason=coalesce(end_reason, CASE WHEN p_ended IS NOT NULL THEN p_end_reason END) WHERE id=v_call.id;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION app.chamada_registrar(uuid,uuid,text,text,text,text,timestamptz,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.chamada_registrar(uuid,uuid,text,text,text,text,timestamptz,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,text) TO omni_app;
