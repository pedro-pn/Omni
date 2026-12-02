-- Arquivo grande pelo WhatsApp (02/12/2026): até 500 MB. Acima de 16 MB, o arquivo sobe em partes
-- para o servidor do Omni e sai como documento pela ponte de ações dentro da Evolution, em fluxo
-- (sem base64). O registro do envio guarda o tamanho; o teto do registro sobe de 16 MB para 500 MB.
ALTER TABLE whatsapp_outbox DROP CONSTRAINT whatsapp_outbox_file_size_check;
ALTER TABLE whatsapp_outbox ADD CONSTRAINT whatsapp_outbox_file_size_check CHECK (file_size BETWEEN 1 AND 524288000);
