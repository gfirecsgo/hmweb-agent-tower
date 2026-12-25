<div align="center">

<img src="public/favicon.svg" alt="HMWEB Agent Tower logo" width="88" height="88" />

# HMWEB Agent Tower

**Your AI agents at work, in a 3D building you can walk through.**

[![License: MIT](https://img.shields.io/badge/license-MIT-37c8ff.svg)](LICENSE)
[![Node >= 20.19](https://img.shields.io/badge/node-%3E%3D20.19-37c8ff?logo=node.js&logoColor=white)](https://nodejs.org/)

**English** · [Português (BR)](README.pt-BR.md)

</div>

![The five-floor building in demo mode, seen in cross-section](docs/screenshots/building.jpg)

Each employee in the building is an AI agent. You see who is working, who is waiting for you and who is
stopped, talk to them, give them tasks and decide what gets approved.

> **Early version (0.1).** It runs on your own computer, for one person. The free AI models we tried
> sometimes answer with missing fields; the task then stops and shows you what came back.

![The Command floor in live mode, before any agent is connected](docs/screenshots/command-floor.jpg)

## What it does

- **Five floors:** Command, Development, Sales, Content and Operations. Orbit the building, enter a
  floor or walk in first person.
- **Honest states.** What you see comes from real agent events or registered tasks. Employees without an
  agent behind them say "Not hired yet". Demo mode is always labeled as simulated.
- **Conversation and tasks** with [Hermes Agent](https://github.com/NousResearch/hermes-agent) profiles.
- **Team requests.** Ask once: Coordination plans, Development builds, Review checks, and it stops at you.
- **One place for your decisions.** "Waiting for you" gathers every request: who asks, what for, the folder, what
  changes and the risk, with the code closed until you open it. You can deny or approve once; there is no "always".
- **Proof of delivery.** After the work, the office looks in the folder and records the files it found.
- **Emergency stop**, which interrupts the team and blocks new work until you turn it back on.
- **Claude Code sessions** can also appear in the building ([how](docs/claude-code-integration.md)).
- English and Portuguese.

Approving a task only records your decision. The office itself does not publish, send or merge anything.

## What works and what does not yet

| Works | Checked how |
| --- | --- |
| Demo, building, floors, first person | Automated tests and a browser |
| Conversation with an employee | Windows 11, Hermes 1.1.0, real free model |
| Approving one file write in one folder | Windows 11, Hermes 1.1.0, real free model |
| Team request, from Coordination to your decision | Windows 11, Hermes 1.1.0, real free model: small requests, one line changed in one page |
| Review comparing before and after | Windows 11, Hermes 1.1.0, real free model, in one of those requests |
| Emergency stop in the middle of a task | Windows 11, real Hermes, while Coordination was working. **Not tested during a file write** |
| Free-call counter | Windows 11, compared with the real OpenRouter calls of one request |
| "Try it safely", corrections asked by Review, proof of delivery | Linux, real Hermes, **scripted model** |

Not there yet: Docker, use from a phone with real agents, spending limits, meetings between employees, and hiring
from the screen. Performance on phones and modest graphics cards has not been measured.

## See it now, without any AI

You need [Node.js](https://nodejs.org/) 20.19 or newer, Git and a browser with WebGL.

```bash
git clone https://github.com/gfirecsgo/hmweb-agent-tower.git
cd hmweb-agent-tower
npm install
npm start
```

Then open <http://127.0.0.1:4317/#/office?demo=1>. Everything there is simulated in your browser.

## With real agents

- **Hermes Agent**, for conversation, tasks and team requests: [docs/hermes.md](docs/hermes.md).
- **Claude Code**, to watch your sessions: `npm run setup`, then
  [docs/claude-code-integration.md](docs/claude-code-integration.md).

The team, its floors and its projects are in
[`config/funcionarios.json`](config/funcionarios.json). The projects there are examples: replace them.

## Before you give agents real work

Read [SECURITY.md](SECURITY.md) and [docs/privacy.md](docs/privacy.md). In short: keep it on
`127.0.0.1`, keep the agents' terminal off unless Hermes is isolated, and give them a folder under
version control.

It uses the `~/.agent-office-3d` folder and port 4317, like the original project. Do not run both at once.

## Credits

Created by **Henrique Martins**, HMWEB Digital Studio.

HMWEB Agent Tower is a modified version of
**[Agent Office 3D](https://github.com/vitormenoli/agent-office-3d)**, created by
**[Vitor Menoli](https://vitormenoli.com/)**. The people come from the
**[Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox)**.
Everything else is listed in [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

## License

Code under the [MIT License](LICENSE). The HMWEB name and logo are not included: see
[TRADEMARKS.md](TRADEMARKS.md).

An independent project, not affiliated with Nous Research, Anthropic or Microsoft.
