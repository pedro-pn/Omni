/**
 * Enviados separados pela caixa de origem (16/12/2026): quem também envia por outra caixa (de setor,
 * por exemplo) tem tudo nos mesmos Itens Enviados. As caixas saem dos cabeçalhos dos Enviados
 * guardados no Omni (0067): o "De" de cada e-mail que a pessoa enviou.
 */
export type CaixaDeEnvio = { endereco: string; nome: string; principal: boolean };

/** As caixas pelas quais a pessoa enviou: a dela primeiro, depois as mais usadas. Só a dela: lista vazia. */
export function caixasDeEnvio(usadas: { endereco: string; nome: string | null; vezes: number }[], minha: string): CaixaDeEnvio[] {
  const eu = minha.trim().toLowerCase();
  const porEndereco = new Map<string, { endereco: string; nome: string | null; vezes: number }>();
  for (const u of usadas) {
    const endereco = u.endereco.trim().toLowerCase();
    // Sem "@" é o endereço interno do Exchange ("/o=exchangelabs/…"), não uma caixa.
    if (!endereco.includes("@") || endereco.startsWith("/")) continue;
    const antes = porEndereco.get(endereco);
    porEndereco.set(endereco, { endereco, nome: antes?.nome ?? (u.nome?.trim() || null), vezes: (antes?.vezes ?? 0) + u.vezes });
  }
  const meuNome = porEndereco.get(eu)?.nome?.toLowerCase();
  porEndereco.delete(eu);
  const outras = [...porEndereco.values()].sort((a, b) => b.vezes - a.vezes || a.endereco.localeCompare(b.endereco));
  if (!outras.length) return [];
  // Nome que não distingue (igual ao meu, num segundo endereço meu, ou ao de outra caixa): o endereço.
  const vezesDoNome = new Map<string, number>();
  for (const o of outras) if (o.nome) vezesDoNome.set(o.nome.toLowerCase(), (vezesDoNome.get(o.nome.toLowerCase()) ?? 0) + 1);
  const nomeDe = (o: { endereco: string; nome: string | null }) => {
    const chave = o.nome?.toLowerCase();
    return !o.nome || chave === meuNome || vezesDoNome.get(chave!)! > 1 ? o.endereco : o.nome;
  };
  return [{ endereco: eu, nome: "Minha caixa", principal: true }, ...outras.map((o) => ({ endereco: o.endereco, nome: nomeDe(o), principal: false }))];
}
