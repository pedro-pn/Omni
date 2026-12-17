import { User, Users } from "lucide-react";
import { useState } from "react";

/** Foto de um contato do próprio número (listas de escolha), pelo servidor. */
export const fotoDoContato = (numberId: string, telefone: string) => `/api/whatsapp/foto-contato/${numberId}?p=${encodeURIComponent(`${telefone}@s.whatsapp.net`)}`;

/**
 * Foto redonda como no WhatsApp: a imagem (carrega só quando aparece) por cima das iniciais (ou do
 * ícone de pessoa/grupo), que ficam à vista enquanto ela não chega ou se não há foto.
 */
export function Avatar({ src, nome, grupo = false, tamanho = "size-9", grande = false }: { src: string | null; nome: string; grupo?: boolean; tamanho?: string; grande?: boolean }) {
  const [falhou, setFalhou] = useState<string | null>(null);
  const comFoto = src && falhou !== src;
  return (
    <span className={`relative flex ${tamanho} shrink-0 items-center justify-center overflow-hidden rounded-full bg-floresta text-white`}>
      {grupo ? (
        <Users size={grande ? 48 : 18} aria-hidden />
      ) : (
        <span className={grande ? "text-4xl font-semibold" : "text-sm font-semibold"}>
          {/^\p{L}/u.test(nome) ? nome.slice(0, 2).toUpperCase() : <User size={grande ? 48 : 18} aria-hidden />}
        </span>
      )}
      {comFoto && <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFalhou(src)} className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}
