-- Arquivo grande pelo WhatsApp: de 500 MB para 2 GB, o limite do próprio WhatsApp (16/12/2026).
-- 2 GB (2147483648) não cabe em integer (vai até 2147483647): a coluna passa a bigint.
ALTER TABLE whatsapp_outbox DROP CONSTRAINT whatsapp_outbox_file_size_check;
ALTER TABLE whatsapp_outbox ALTER COLUMN file_size TYPE bigint;
ALTER TABLE whatsapp_outbox ADD CONSTRAINT whatsapp_outbox_file_size_check CHECK (file_size BETWEEN 1 AND 2147483648);
