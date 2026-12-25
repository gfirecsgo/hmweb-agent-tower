# Connecting Hermes Agent

[Português](hermes.pt-BR.md)

Each employee is a Hermes **profile**. Tested with Hermes 1.1.0. The names below are the ones in
[`config/funcionarios.json`](../config/funcionarios.json): `ceo`, `development`, `revisao`, `prospeccao`,
`vendas`, `conteudo` and `operacao`. Start with one.

1. **Create the profile** and write its identity in its `SOUL.md`:

   ```bash
   hermes profile create ceo --clone --no-alias
   ```

2. **Turn on the Hermes API.** In the main Hermes `.env`, set `API_SERVER_ENABLED=true` and an
   `API_SERVER_KEY` of your own. Then:

   ```bash
   hermes config set gateway.multiplex_profiles true
   ```

3. **Create the keys of each profile.** This writes what is missing to the profile's `.env`, keeps a copy
   of the previous file and shows no value:

   ```bash
   node scripts/pc.mjs preparar
   ```

4. **Send events to the office.** In the profile's `config.yaml`:

   ```yaml
   hooks:
     outbound:
       - name: agent-tower
         url: http://127.0.0.1:4317/api/events/hermes
         secret_env: ESCRITORIO_WEBHOOK_SECRET
         events: [on_session_start, on_stream_start, pre_tool_call, post_tool_call, on_session_end,
                  on_human_input_request, on_human_input_resolved, subagent_start, subagent_stop]
   ```

5. **Restart Hermes and open the office**, each in its own window:

   ```bash
   hermes gateway run
   ```

   ```bash
   node scripts/pc.mjs abrir
   ```

Changed a profile's `SOUL.md`? Run `hermes -p ceo sessions refresh-prompts`, or the old identity stays.

## Letting an employee write files

1. In the **main** `.env` (a profile's `.env` is ignored for this), set `HERMES_WRITE_SAFE_ROOT` to the one
   folder it may write to.
2. Copy `hermes/hmweb-guarda` to `profiles/development/plugins/` in the Hermes folder and enable it:
   `hermes -p development plugins enable hmweb-guarda --no-allow-tool-override`.
3. Keep `approvals.mode` on `manual`, and `terminal` and `code_execution` off: the plugin does not cover them.

The first write of each task then asks you in the office. One yes covers that task only, up to 30 writes or
30 minutes. The previous version of an overwritten file is not kept.

To try it, use "Try it safely" in the Projects tab: it prepares a real task, marked TEST, that writes `teste.html`.
Nothing starts until you ask, and it uses some of your model calls.

## Team requests

Projects tab, "Ask the team". It needs `ceo`, `development` and `revisao`. Review can ask for up to two
corrections; after that you decide. In our rehearsal, a request with one correction used 9 model calls and one
with two used 13, which matters on a free daily limit.

## Emergency stop and free calls

"Stop everyone" interrupts what this office asked Hermes to do and refuses new work until you turn it back on,
even after a restart. It does not stop work started outside the office (terminal, Hermes schedules), and files
already written stay on disk. The free-call counter comes from OpenRouter itself; without a reading, the screen says so.

## Known limits

- With a real free model, team requests were only tried with small changes to one page. The latest one used 6 model
  calls and Review approved it at once. Larger work has not been tried.
- One yes covering several files was not tested on Windows.
- The emergency stop was tested in the middle of a real task, but not during a file write.
- Conversation, tasks and team requests are off with `--allow-remote`, so they do not work from a phone or
  behind a Docker port.
- The messages on screen disappear when the page reloads, although Hermes still remembers them.
