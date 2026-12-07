# ADR 0006 — App nativo (Android e iOS) em React Native com Expo, distribuído só para a equipe

- **Data:** 07/12/2026 · **Situação:** proposta, com tecnologia, recorte e distribuição escolhidos em 07/12/2026; falta a prova técnica (etapa A0)
- **Substitui:** "app nativo depois (Expo/React Native)" do INSTRUCOES §10 e "Expo ou Capacitor" do PLANEJAMENTO §5.3
- **Plano completo:** `docs/app-nativo/planejamento.md` · **Escopo:** `docs/app-nativo/escopo.tsv`

## Contexto

O Omni roda no navegador e como PWA. No celular, a PWA esbarra em limites:
- a ligação do WhatsApp não toca com a tela bloqueada;
- o microfone é cortado quando o app vai para o fundo;
- no iPhone, o push só funciona com o ícone na Tela de Início;
- a sessão vence em 12 h;
- não dá para compartilhar um arquivo de outro app para o Omni.

Uma casca que abrisse o site dentro do app foi descartada em 07/12/2026: a interface seria a mesma do navegador, sem o desempenho de um app nativo. O app tem telas nativas de verdade nos dois sistemas.

O app é só para os colaboradores. São menos de 100 pessoas, provavelmente menos de 20 com iPhone. Não há MDM, e a maioria dos celulares é pessoal.

## Decisão

- **React Native com Expo**, nas versões estáveis do momento (hoje, o SDK 58, com a New Architecture). As telas usam componentes nativos do iOS e do Android. É um código só para os dois sistemas, em TypeScript, como o resto do Omni.
- **O que se reaproveita do Omni:** as regras de `packages/core` (calendário útil, parsers e recorrência das tarefas, telefone canônico…), os esquemas de validação e os tipos. As regras puras que hoje estão em `apps/web/src/lib` e que o app usa passam para `packages/core`, com os testes.
- **O app não decide permissão.** O app fala com uma **API própria** (`/api/app/v1`, token no cabeçalho). Ela chama as mesmas funções que o web chama: "uma regra, duas portas". Valem as mesmas regras do web: RLS por `withPerson`, `exigirModulo`, limites, erros para a tela e termo de uso.
- **Código nativo próprio (Swift e Kotlin) onde o crítico não pode depender de biblioteca de terceiros:**
  - ligações: CallKit/PushKit no iOS, Core-Telecom no Android, áudio PCM de 16 kHz no WebSocket `/omni/audio`;
  - extensão que decifra as notificações;
  - compartilhar de outro app.
- **Distribuição privada, sem as lojas:**
  - **iPhone:** distribuição Ad Hoc pela conta Apple Developer da empresa (até 100 iPhones por ano). Cada aparelho é cadastrado, e o iOS 16+ exige o Modo de Desenvolvedor ligado.
  - **Android:** APK assinado, registrado no Android Developer Console da empresa (verificação do Google, que vale no Brasil desde 30/09/2026 para as lojas e chega ao APK instalado direto em 2027), baixado pela página "Instalar o app" do Omni.
- **Atualização das telas sem reinstalar:** um servidor de atualização próprio, assinado (`expo-updates`). Só as mudanças nativas pedem um novo binário.
- **Aparelho pessoal, sem MDM:**
  - o app guarda pouco, num banco local cifrado;
  - a chave desse banco depende de uma parte que só o servidor entrega a um aparelho ativo;
  - desconectar o aparelho deixa os dados do Omni ilegíveis e apagados na próxima abertura;
  - o resto do celular nunca é tocado;
  - usar o app é escolha da pessoa: o navegador continua valendo.

## Alternativas descartadas

| Opção | Por que não |
|---|---|
| Casca com o site dentro (Capacitor) | A interface seria a do navegador, sem o desempenho nativo (decisão de 07/12/2026). |
| Swift (iOS) + Kotlin (Android) separados | São dois apps inteiros, cerca do dobro do trabalho, sem reaproveitar nada do Omni. Só o crítico fica em Swift/Kotlin, como módulo. |
| Flutter ou Kotlin Multiplatform | Desempenho bom, mas em outra linguagem, sem reaproveitar regras, tipos e validações. |
| Publicar nas lojas (App Store, Play Store, app personalizado da Apple) | Passa pela revisão, com o risco da integração não oficial do WhatsApp. Com menos de 20 iPhones, o Ad Hoc atende. |
| Enterprise Program da Apple | Exige 100 ou mais funcionários e aprovação da Apple a critério dela. Na prática, exige também MDM. |

## Consequências

- **Trabalho bem maior que uma casca:**
  - a API do app (cerca de 120 das 286 funções do web entram na primeira versão);
  - as telas do recorte, refeitas em nativo;
  - as funções nativas.
  - Estimativa: cerca de 40 semanas para uma pessoa com Claude Code.
- **Paridade:** o web continua mudando toda semana. Cada função nova diz se entra no app (`docs/app-nativo/escopo.tsv`), e o contrato da API é versionado: não quebra o app instalado.
- **Operação:**
  - contas da empresa: Apple, US$ 99 por ano; Android Developer Console, US$ 25 uma vez; D-U-N-S;
  - build na nuvem (EAS: grátis até 15 builds por sistema por mês, ou US$ 19 por mês);
  - um Mac recomendado a partir das ligações;
  - aparelhos de teste;
  - renovar a cada ano a autorização Ad Hoc e o SDK.
- **Quem usa o iPhone:** cadastra o aparelho uma vez e liga o Modo de Desenvolvedor. O iOS avisa que isso reduz a segurança, e o guia de instalação explica. O TestFlight interno serve para o piloto sem esses passos.
