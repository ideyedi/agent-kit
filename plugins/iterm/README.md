# iterm-mcp-tool

Lets agents work with iTerm2 sessions safely. A core library holds the terminal control and the guards, and the MCP server is a thin layer on top of it.

See the [integration guide](docs/integration.md) (Korean only) for connecting it to Claude Code or Claude Desktop.

## What is different

- **Sessions are addressed by ID.** It never types into "the front tab". A client writes only to sessions it opened; sessions opened by the user or by another client are read-only. Tabs it opens carry a badge with the client's name and a color.
- **The shell reports when a command has finished.** The exit code comes from iTerm2 shell integration. Tabs opened by this tool get shell integration automatically; the [integration guide](docs/integration.md#셸-통합) has the details.
- **It does not get stuck in a pager.** Its own tabs open with the pager turned off, and if one still opens, it is read and closed.
- **Stopped and waiting are different.** When a command pauses for input, it is not treated as finished; the waiting state is returned as is.
- **People approve changes.** Read-only commands run right away, even against protected targets (prod by default). Commands that change state and answers to yes/no approval prompts are typed only after the user approves. It never deletes files or enters passwords.
- **Output stays small.** It returns only what was added since the last read, keeps just the beginning and end when that is long, and masks values that look like secrets.

## Tools

- `list_sessions` — list sessions with their working directory, host and running job
- `open_session` — open a tab that belongs to the client
- `close_session` — close a tab the client opened. When the client's session ends, idle tabs are closed by the tool after their text is saved
- `approve` — run a command that came back as needing approval, once the user allows it
- `run_command` — run a command, wait for it to finish, and return its exit code and output
- `send_input` — type into a running program such as a REPL
- `send_key` — send a single key such as Ctrl-C
- `read_output` — read the output added since the last read
- `wait_for` — wait for a command to finish, for output to stop, or for a pattern to appear

The same features are available from the shell as `iterm-tool`.

## Quick start

You need iTerm2 and [uv](https://docs.astral.sh/uv/). In iTerm2, turn on Settings > General > Magic > Enable Python API, then start the server.

```bash
uvx --from "git+https://github.com/ideyedi/agent-kit#subdirectory=plugins/iterm" iterm-mcp-tool
```

## Structure

`core` knows nothing about MCP. Terminal-specific code sits behind `TerminalBackend`, the guards are in `Policy`, and owned sessions, read positions and the audit log are kept in files (`StateStore`). Because state lives in files, a front end that starts a new process for every call can use the same `TerminalService`.

```
src/iterm_mcp_tool/
├── core/
│   ├── service.py        # run, type, read, wait (the API front ends call)
│   ├── policy.py         # guard rules
│   ├── backend.py        # terminal backend interface
│   ├── iterm_backend.py  # iTerm2 Python API implementation
│   ├── store.py          # owned sessions, read positions, audit log
│   ├── output.py         # output trimming
│   └── redact.py         # secret masking
└── mcp_server.py         # MCP tool registration
```

## Development

```bash
uv sync
uv run pytest
```

The tests run against a fake terminal backend, so iTerm2 is not required.
