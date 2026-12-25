<div align="center">

<img src="public/favicon.svg" alt="Logo do HMWEB Agent Tower" width="88" height="88" />

# HMWEB Agent Tower

**Seus agentes de IA trabalhando em um prédio 3D por onde você pode caminhar.**

[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-37c8ff.svg)](LICENSE)
[![Node >= 20.19](https://img.shields.io/badge/node-%3E%3D20.19-37c8ff?logo=node.js&logoColor=white)](https://nodejs.org/)

[English](README.md) · **Português (BR)**

</div>

![O prédio de cinco andares no modo demonstração, visto em corte](docs/screenshots/building.jpg)

Cada funcionário do prédio é um agente de IA. Você vê quem está trabalhando, quem espera por você e quem
parou, conversa com eles, passa tarefas e decide o que é aprovado.

> **Versão inicial (0.1).** Roda no seu computador, para uma pessoa. Os modelos de IA grátis que testamos
> às vezes respondem com campos faltando; nesse caso a tarefa para e mostra o que veio.

![O andar Comando no modo ao vivo, antes de ligar qualquer agente](docs/screenshots/command-floor.jpg)

## O que ele faz

- **Cinco andares:** Comando, Desenvolvimento, Vendas, Conteúdo e Operação. Gire o prédio, entre em um
  andar ou caminhe em primeira pessoa.
- **Estados honestos.** O que aparece vem de eventos reais dos agentes ou de tarefas registradas. Quem
  não tem um agente por trás aparece como "Ainda não contratado". O modo demonstração sempre avisa que é
  simulado.
- **Conversa e tarefas** com perfis do [Hermes Agent](https://github.com/NousResearch/hermes-agent).
- **Pedido à equipe.** Você pede uma vez: a Coordenação planeja, o Desenvolvimento faz, a Revisão confere
  e o resultado para em você.
- **Um lugar só para decidir.** "Esperando você" reúne todos os pedidos: quem pede, para quê, a pasta, o que muda e
  o risco, com o código fechado até você abrir. Dá para negar ou aprovar uma vez; não existe "aprovar sempre".
- **Prova da entrega.** Depois do trabalho, o escritório olha a pasta e registra os arquivos que encontrou.
- **Parada de emergência**, que interrompe a equipe e bloqueia trabalho novo até você religar.
- **Sessões do Claude Code** também podem aparecer no prédio ([como](docs/claude-code-integration.md)).
- Português e inglês.

Aprovar uma tarefa só registra a sua decisão. O escritório não publica, não envia e não faz merge.

## O que já funciona e o que ainda não

| Funciona | Como foi conferido |
| --- | --- |
| Demonstração, prédio, andares, primeira pessoa | Testes automáticos e navegador |
| Conversa com um funcionário | Windows 11, Hermes 1.1.0, modelo grátis real |
| Aprovar a gravação de um arquivo em uma pasta | Windows 11, Hermes 1.1.0, modelo grátis real |
| Pedido à equipe, da Coordenação até a sua decisão | Windows 11, Hermes 1.1.0, modelo grátis real: pedidos pequenos, uma linha mudada em uma página |
| Revisão comparando o antes e o depois | Windows 11, Hermes 1.1.0, modelo grátis real, em um desses pedidos |
| Parada de emergência no meio de uma tarefa | Windows 11, Hermes real, com a Coordenação trabalhando. **Não testada durante uma gravação** |
| Contador de chamadas grátis | Windows 11, comparado com as chamadas reais ao OpenRouter de um pedido |
| "Testar com segurança", correções pedidas pela Revisão, prova da entrega | Linux, Hermes real, **modelo roteirizado** |

Ainda não tem: Docker, uso pelo celular com agentes reais, limite de gastos, reunião entre funcionários e contratação
pela tela. O desempenho em celulares e placas de vídeo modestas não foi medido.

## Ver agora, sem nenhuma IA

Você precisa do [Node.js](https://nodejs.org/) 20.19 ou mais novo, do Git e de um navegador com WebGL.

```bash
git clone https://github.com/gfirecsgo/hmweb-agent-tower.git
cd hmweb-agent-tower
npm install
npm start
```

Depois abra <http://127.0.0.1:4317/#/office?demo=1>. Tudo ali é simulado no seu navegador.

## Com agentes de verdade

- **Hermes Agent**, para conversa, tarefas e pedidos à equipe: [docs/hermes.pt-BR.md](docs/hermes.pt-BR.md).
- **Claude Code**, para acompanhar suas sessões: `npm run setup` e depois
  [docs/claude-code-integration.md](docs/claude-code-integration.md) (em inglês).

A equipe, os andares e os projetos ficam em
[`config/funcionarios.json`](config/funcionarios.json). Os projetos que vêm ali são exemplos: troque
pelos seus.

## Antes de dar trabalho real aos agentes

Leia [SECURITY.md](SECURITY.md) e [docs/privacy.md](docs/privacy.md). Em resumo: use só em `127.0.0.1`,
deixe o terminal dos agentes desligado se o Hermes não estiver isolado e dê a eles uma pasta com controle
de versão.

Ele usa a pasta `~/.agent-office-3d` e a porta 4317, como o projeto original. Não use os dois ao mesmo tempo.

## Créditos

Criado por **Henrique Martins**, HMWEB Digital Studio.

O HMWEB Agent Tower é uma versão modificada do
**[Agent Office 3D](https://github.com/vitormenoli/agent-office-3d)**, criado por
**[Vitor Menoli](https://vitormenoli.com/)**. As pessoas vêm da
**[Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox)**.
O resto está em [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

## Licença

Código sob a [licença MIT](LICENSE). O nome e o logo da HMWEB não estão incluídos: veja
[TRADEMARKS.md](TRADEMARKS.md).

Projeto independente, sem vínculo com Nous Research, Anthropic ou Microsoft.
