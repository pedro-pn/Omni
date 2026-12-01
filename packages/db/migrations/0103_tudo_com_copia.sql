-- Caixa única: e-mail recebido em CÓPIA também conta (01/12/2026). A 0092 exigia a pessoa no Para;
-- agora o e-mail recebido de X entra no Tudo (resumo por correspondente) e na conversa com X (linha
-- do tempo, marcar como lido ao abrir) com a pessoa no Para OU em cópia. O que ela enviou continua
-- indo para a conversa só de quem está no Para; os Enviados seguem fora do resumo (0102).

-- Nova versão com a cópia; a de 5 argumentos (0092) fica para o web antigo durante o deploy.
CREATE FUNCTION app.email_da_conversa(p_pasta text, p_de text, p_para jsonb, p_cc jsonb, p_enderecos text[], p_eu text) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp
  AS $$
    SELECT CASE p_pasta
             WHEN 'inbox' THEN lower(p_de) = ANY (p_enderecos)
                               AND (app.destinatario_em(p_para, ARRAY[lower(p_eu)]) OR app.destinatario_em(p_cc, ARRAY[lower(p_eu)]))
             WHEN 'sentitems' THEN app.destinatario_em(p_para, p_enderecos)
             ELSE false
           END
  $$;
REVOKE ALL ON FUNCTION app.email_da_conversa(text, text, jsonb, jsonb, text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.email_da_conversa(text, text, jsonb, jsonb, text[], text) TO omni_app, omni_worker;

CREATE OR REPLACE FUNCTION app.recalcular_correspondentes(p_owner uuid, p_enderecos text[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_end text;
    v_eu text := (SELECT lower(email) FROM people WHERE id = p_owner);
  BEGIN
    FOREACH v_end IN ARRAY coalesce(p_enderecos, '{}') LOOP
      -- O próprio endereço (a caixa do dono) não é correspondente.
      CONTINUE WHEN v_end IS NULL OR v_end = '' OR v_end = v_eu;
      WITH candidatos AS MATERIALIZED (
        SELECT * FROM mail_items WHERE addresses @> ARRAY[v_end]
      ), pares AS (
        -- Só recebidos (0102), com o dono no Para ou em cópia (0103).
        SELECT c.id, c.from_name AS nome, coalesce(c.received_at, c.sent_at, c.created_at) AS em, NOT c.is_read AS nao_lido, c.subject, c.preview
          FROM candidatos c
         WHERE c.owner_person_id = p_owner AND c.folder = 'inbox' AND c.from_address = v_end
           AND (app.destinatario_em(c.to_recipients, ARRAY[v_eu]) OR app.destinatario_em(c.cc_recipients, ARRAY[v_eu]))
      ), ult AS (
        SELECT id, em, subject, preview FROM pares ORDER BY em DESC LIMIT 1
      ), agg AS (
        SELECT count(*)::int AS total, count(*) FILTER (WHERE nao_lido)::int AS unread,
               (array_agg(nome ORDER BY em DESC) FILTER (WHERE nome IS NOT NULL AND nome <> ''))[1] AS nome
          FROM pares
      )
      INSERT INTO mail_correspondents AS c (owner_person_id, address, name, last_at, last_item_id, last_subject, last_preview, unread, total)
      SELECT p_owner, v_end, agg.nome, ult.em, ult.id, ult.subject, ult.preview, agg.unread, agg.total FROM ult, agg
      ON CONFLICT (owner_person_id, address) DO UPDATE
        SET name = EXCLUDED.name, last_at = EXCLUDED.last_at, last_item_id = EXCLUDED.last_item_id, last_subject = EXCLUDED.last_subject,
            last_preview = EXCLUDED.last_preview, unread = EXCLUDED.unread, total = EXCLUDED.total;
      IF NOT FOUND THEN
        DELETE FROM mail_correspondents WHERE owner_person_id = p_owner AND address = v_end;
      END IF;
    END LOOP;
  END $$;

-- Refaz o resumo de todos: quem só mandou e-mails com a pessoa em cópia entra.
DELETE FROM mail_correspondents;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT owner_person_id, array_agg(DISTINCT from_address) AS ends
             FROM mail_items WHERE folder = 'inbox' AND from_address IS NOT NULL
            GROUP BY owner_person_id LOOP
    PERFORM app.recalcular_correspondentes(r.owner_person_id, r.ends);
  END LOOP;
END $$;
