# Attributions

HMWEB Agent Tower is a modified version of [Agent Office 3D](https://github.com/vitormenoli/agent-office-3d) v0.2.0
(commit `922afd8`) by [Vitor Menoli](https://vitormenoli.com/). Both are released under the [MIT License](LICENSE);
the HMWEB name and logo are not, see [TRADEMARKS.md](TRADEMARKS.md).
This file lists third-party software, fonts and trademarks used by the project, and credits its
inspirations.

## Original work

- **The building, the furniture, the plants and the city are procedural and original**, built from
  primitive geometry and materials in code (`src/office/`). The people are not: see below.
- **Icons and logo** are original inline SVG drawings.
- **No third-party code was copied** into this repository; dependencies are used through npm.

## People (HMWEB)

The people in the office (`public/pessoas/*.glb`) and their movements come from the
[Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), under the
MIT License. HMWEB changed them: smaller textures, fewer movements in one shared file, darker suit
and tie on the CEO. The CEO's sunglasses are modeled in code.

| File | Original avatar |
| --- | --- |
| `ceo.glb` | Business_Male_03 |
| `desenvolvimento.glb` | Male_Adult_04 |
| `revisao.glb` | Female_Adult_09 |
| `prospeccao.glb` | Business_Male_06 |
| `vendas.glb` | Business_Female_01 |
| `conteudo.glb` | Female_Adult_14 |
| `operacao.glb` | Male_Adult_08 |

```text
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Flags (HMWEB)

The arms of Spain (`public/bandeiras/escudo-espanha.svg`) and the sky of the Brazilian flag
(`public/bandeiras/ceu-brasil.svg`) are cut from [flag-icons](https://github.com/lipis/flag-icons)
7.10.0, under the MIT License. HMWEB cropped both and adjusted the colors of the Brazilian one. The rest of
the three flags is drawn in code.

```text
The MIT License (MIT)

Copyright (c) 2013 Panayiotis Lipiridis

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Runtime dependencies

These are bundled into the application or run in the local service.

| Package | License | Project |
| --- | --- | --- |
| react, react-dom | MIT | <https://react.dev/> |
| three | MIT | <https://threejs.org/> |
| @react-three/fiber | MIT | <https://github.com/pmndrs/react-three-fiber> |
| @react-three/drei | MIT | <https://github.com/pmndrs/drei> |
| @react-three/postprocessing | MIT | <https://github.com/pmndrs/react-postprocessing> |
| postprocessing | Zlib | <https://github.com/pmndrs/postprocessing> |
| zustand | MIT | <https://github.com/pmndrs/zustand> |
| ws | MIT | <https://github.com/websockets/ws> |
| @fontsource-variable/space-grotesk | OFL-1.1 | <https://fontsource.org/fonts/space-grotesk> |
| @fontsource-variable/jetbrains-mono | OFL-1.1 | <https://fontsource.org/fonts/jetbrains-mono> |

Transitive dependencies keep their own licenses; see `node_modules/<package>/LICENSE` or
`npm ls --all`.

## Fonts

- **Space Grotesk** — © The Space Grotesk Project Authors, licensed under the
  [SIL Open Font License 1.1](https://openfontlicense.org/).
- **JetBrains Mono** — © The JetBrains Mono Project Authors, licensed under the
  [SIL Open Font License 1.1](https://openfontlicense.org/).

Both fonts are self-hosted from the bundle (via Fontsource); no font is loaded from a CDN.

## Development dependencies

Used to build, lint and test; not shipped to users.

| Package | License |
| --- | --- |
| vite, @vitejs/plugin-react | MIT |
| tailwindcss, @tailwindcss/vite | MIT |
| typescript | Apache-2.0 |
| esbuild | MIT |
| vitest, jsdom | MIT |
| eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals | MIT |
| @types/* | MIT |

## Trademarks

- "Claude" and "Claude Code" are trademarks of **Anthropic, PBC**. HMWEB Agent Tower is an
  independent project and is **not affiliated with, endorsed by or sponsored by Anthropic**. The
  names are used only to describe compatibility.
- "Hermes Agent" is a project of **Nous Research**. This project is independent and not endorsed by it.
- "Codex", "OpenCode", "Gemini CLI", "OpenClaw", "GitHub", "Node.js", "Windows", "macOS" and other
  names are trademarks of their respective owners and are used only descriptively.

## Inspirations

Agent Office 3D was **conceptually** inspired by **Claw3D** and by office-simulation games — the
idea of watching workers move around a cozy office. It has its own visual identity, code and
assets; nothing was copied from those works.

## Thanks

To the maintainers of React, three.js, the Poimandres (pmndrs) ecosystem, Vite, Tailwind CSS, ws,
Fontsource and every other open source project this one stands on.
