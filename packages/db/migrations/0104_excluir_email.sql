-- Excluir e-mail pela tela do Omni (01/12/2026, como no Outlook): o e-mail vai para os Itens
-- Excluídos no Microsoft 365 e o cabeçalho guardado sai na hora (o Tudo se refaz pelo gatilho do
-- resumo, 0073), sem esperar a sincronização. Só o dono apaga a própria linha.
GRANT DELETE ON mail_items TO omni_app;
CREATE POLICY mail_items_dono_apagar ON mail_items FOR DELETE TO omni_app USING (owner_person_id = app.current_person_id());
