-- Apagar o meu status pelo Omni (07/12/2026), como no WhatsApp Web. Só o dono do número, e só os
-- status postados por ele (from_me): o dos contatos some quando quem postou apaga (webhook,
-- app.whatsapp_apagar_status_contato) ou vence em 24 h. A revogação vai ao WhatsApp pela ponte antes.

CREATE POLICY wa_status_apagar_o_meu ON whatsapp_statuses FOR DELETE TO omni_app
  USING (from_me AND number_id IN (SELECT id FROM whatsapp_numbers WHERE owner_person_id = app.current_person_id()));
GRANT DELETE ON whatsapp_statuses TO omni_app;
