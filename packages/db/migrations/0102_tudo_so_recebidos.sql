-- Caixa única (Tudo) só com e-mail RECEBIDO (01/12/2026): o resumo por correspondente (0073/0092)
-- contava também os Enviados — os destinatários do que a pessoa mandou, inclusive em nome de uma
-- caixa de setor (a cópia fica nos Enviados dela) — e esses apareciam em Tudo. Agora só entra quem
-- mandou um e-mail PARA a pessoa (Entrada, com ela no Para; cópia não conta, 0092). Hora, prévia,
-- não lidos e total também só dos recebidos.
-- A linha do tempo do contato (app.email_da_conversa) continua com os dois lados da conversa.

-- Endereços que contam para o resumo: só o remetente do que chegou (Entrada).
CREATE OR REPLACE FUNCTION app.enderecos_do_resumo(i mail_items) RETURNS text[]
  LANGUAGE sql IMMUTABLE
  AS $$
    SELECT CASE WHEN i.folder = 'inbox' THEN ARRAY[i.from_address] ELSE '{}'::text[] END
  $$;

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
        -- Só o que a pessoa mandou PARA o dono (0092: cópia não conta); os Enviados não entram (0102).
        SELECT c.id, c.from_name AS nome, coalesce(c.received_at, c.sent_at, c.created_at) AS em, NOT c.is_read AS nao_lido, c.subject, c.preview
          FROM candidatos c
         WHERE c.owner_person_id = p_owner AND c.folder = 'inbox' AND c.from_address = v_end
           AND app.destinatario_em(c.to_recipients, ARRAY[v_eu])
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

-- Refaz o resumo de todos só com os recebidos: quem só aparecia pelos Enviados sai.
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
