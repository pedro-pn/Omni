import { schema, withPerson } from "@omni/db";
import { eq } from "drizzle-orm";

import { getPool } from "./db.ts";

/**
 * "Meus contatos" do status do WhatsApp: os salvos na agenda do celular do número da pessoa (0088),
 * pelo telefone quando há (senão pelo JID da agenda). Postar e apagar vão à mesma lista.
 */
export async function contatosDoMeuStatus(personId: string): Promise<string[]> {
  const contatos = await withPerson(getPool(), personId, (db) =>
    db
      .select({ jid: schema.whatsappContacts.jid, telefone: schema.whatsappContacts.phone })
      .from(schema.whatsappContacts)
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappContacts.numberId))
      .where(eq(schema.whatsappNumbers.ownerPersonId, personId)),
  );
  return [...new Set(contatos.map((c) => (c.telefone && /^\d{8,15}$/.test(c.telefone) ? `${c.telefone}@s.whatsapp.net` : c.jid)))];
}
