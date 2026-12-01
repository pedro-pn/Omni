import { User, Users } from "lucide-react";
import { useState } from "react";

/** Foto de um contato do próprio número (listas de escolha), pelo servidor. */
export const fotoDoContato = (numberId: string, telefone: string) => `/api/whatsapp/foto-contato/${numberId}?p=${encodeURIComponent(`${telefone}@s.whatsapp.net`)}`;

/**
 * Foto redonda como no WhatsApp: a imagem (carrega só quando aparece) ou, sem ela, as iniciais
 * (ou o ícone de pessoa/grupo).
 */
export function Avatar({ src, nome, grupo = false, tamanho = "size-9" }: { src: string | null; nome: string; grupo?: boolean; tamanho?: string }) {
  const [falhou, setFalhou] = useState<string | null>(null);
  const comFoto = src && falhou !== src;
  return (
    <span className={`flex ${tamanho} shrink-0 items-center justify-center overflow-hidden rounded-full bg-floresta text-white`}>
      {comFoto ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFalhou(src)} className="size-full object-cover" />
      ) : grupo ? (
        <Users size={18} aria-hidden />
      ) : (
        <span className="text-sm font-semibold">{/^\p{L}/u.test(nome) ? nome.slice(0, 2).toUpperCase() : <User size={18} aria-hidden />}</span>
      )}
    </span>
  );
}
