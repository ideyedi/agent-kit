# agent-kit

English | [한국어](README.ko.md)

Personal add-ons for AI coding tools. Each tool lives in its own folder under `plugins/`.

| Folder | Type | What it does |
|---|---|---|
| [`plugins/ops-guard`](plugins/ops-guard/README.md) | Hook | Blocks production changes, Claude signature lines and pushes to main from Bash, and shows the current kube context |
| [`plugins/unslop`](plugins/unslop/README.md) | Skill | Cleans up AI-looking UI. [heydamir/unslop](https://github.com/heydamir/unslop) (CC BY 4.0) with Korean-language rules added |
| [`plugins/iterm`](plugins/iterm/README.md) | MCP | Controls iTerm2 tabs, with guards |

## Setup

For Claude Code, point `CLAUDE_CODE_PLUGIN_DIRS` at this repository's `plugins` folder. Every subfolder with a `.claude-plugin/plugin.json` is loaded as a plugin.
`plugins/iterm` is also used from other apps, so it is not a plugin. Register it as an MCP server in each app.

Each folder keeps its own code, tests and dependencies, and does not refer to files outside itself. Values that differ between environments, such as cluster or repository names, belong in user settings, not in the code.

## License

- `plugins/ops-guard`, `plugins/iterm` — [MIT](plugins/ops-guard/LICENSE)
- `plugins/unslop` — [CC BY 4.0](plugins/unslop/LICENSE). Based on [heydamir/unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, with modifications, including added Korean-language rules (`references/ko.md`).
