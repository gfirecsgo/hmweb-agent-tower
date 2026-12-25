# Ligar o Hermes Agent

[English](hermes.md)

Cada funcionário é um **perfil** do Hermes. Testado com o Hermes 1.1.0. Os nomes são os de
[`config/funcionarios.json`](../config/funcionarios.json): `ceo`, `development`, `revisao`, `prospeccao`,
`vendas`, `conteudo` e `operacao`. Comece com um.

1. **Crie o perfil** e escreva a identidade dele no `SOUL.md`:

   ```bash
   hermes profile create ceo --clone --no-alias
   ```

2. **Ligue a API do Hermes.** No `.env` principal do Hermes, defina `API_SERVER_ENABLED=true` e uma
   `API_SERVER_KEY` sua. Depois:

   ```bash
   hermes config set gateway.multiplex_profiles true
   ```

3. **Crie as chaves de cada perfil.** O comando grava o que faltar no `.env` do perfil, guarda uma cópia do
   arquivo anterior e não mostra nenhum valor:

   ```bash
   node scripts/pc.mjs preparar
   ```

4. **Envie os eventos ao escritório.** No `config.yaml` do perfil:

   ```yaml
   hooks:
     outbound:
       - name: agent-tower
         url: http://127.0.0.1:4317/api/events/hermes
         secret_env: ESCRITORIO_WEBHOOK_SECRET
         events: [on_session_start, on_stream_start, pre_tool_call, post_tool_call, on_session_end,
                  on_human_input_request, on_human_input_resolved, subagent_start, subagent_stop]
   ```

5. **Reinicie o Hermes e abra o escritório**, cada um em sua janela:

   ```bash
   hermes gateway run
   ```

   ```bash
   node scripts/pc.mjs abrir
   ```

Mudou o `SOUL.md` de um perfil? Rode `hermes -p ceo sessions refresh-prompts`, senão a identidade antiga continua.

## Deixar um funcionário gravar arquivos

1. No `.env` **principal** (o do perfil é ignorado para isto), defina `HERMES_WRITE_SAFE_ROOT` com a única
   pasta em que ele pode gravar.
2. Copie `hermes/hmweb-guarda` para `profiles/development/plugins/`, na pasta do Hermes, e ative:
   `hermes -p development plugins enable hmweb-guarda --no-allow-tool-override`.
3. Deixe `approvals.mode` em `manual`, e `terminal` e `code_execution` desligados: o plugin não os cobre.

A primeira gravação de cada tarefa passa a pedir o seu sim no escritório. Um sim vale só para aquela tarefa,
até 30 gravações ou 30 minutos. A versão anterior de um arquivo sobrescrito não é guardada.

Para experimentar, use "Testar com segurança" na aba Projetos: ele prepara uma tarefa de verdade, marcada como TESTE,
que grava `teste.html`. Nada começa até você pedir, e ela gasta algumas chamadas do modelo.

## Pedido à equipe

Aba Projetos, "Pedir à equipe". Precisa de `ceo`, `development` e `revisao`. A Revisão pode pedir até duas
correções; depois disso, você decide. No nosso ensaio, um pedido com uma correção usou 9 chamadas ao modelo e
um com duas usou 13, o que pesa em um limite grátis diário.

## Parada de emergência e chamadas grátis

"Parar todos" interrompe o que este escritório pediu ao Hermes e recusa trabalho novo até você religar, mesmo depois
de reabrir. Não para o que começou fora do escritório (terminal, agendamentos do Hermes), e o que já foi gravado fica
no disco. O contador de chamadas grátis usa o número do próprio OpenRouter; sem leitura, a tela diz que não sabe.

## Limites conhecidos

- Com um modelo grátis real, o pedido à equipe só foi testado com mudanças pequenas em uma página. O mais recente
  usou 6 chamadas ao modelo e a Revisão aprovou de primeira. Trabalhos maiores não foram testados.
- Um "sim" valendo para vários arquivos não foi testado no Windows.
- A parada de emergência foi testada no meio de uma tarefa real, mas não durante uma gravação.
- Conversa, tarefas e pedidos à equipe ficam desligados com `--allow-remote`. Por isso não funcionam pelo
  celular nem atrás de uma porta do Docker.
- As mensagens na tela somem ao recarregar a página, embora o Hermes continue lembrando.
