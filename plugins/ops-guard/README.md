# ops-guard

A Claude Code hook that stops things that should not be done through Bash.

- **Production changes** — kubectl and helm changes in a production context, and every terraform change. If the target cannot be determined, the command is blocked.
- **Signature lines** — commits that contain `Co-Authored-By: Claude`
- **Pushes to main** — pushes to main or master in repositories that are not on the allow list

It shows the current kube context above the prompt. The `/guards` panel turns guards on and off and lists recently blocked commands. Messages and the panel are in Korean.

## Settings

Put them in `~/.claude/settings.json`. The part of the key after `@` depends on how the plugin was loaded; it is `inline` when loaded straight from a folder.

```json
{
  "pluginConfigs": {
    "ops-guard@inline": {
      "options": {
        "prodPatterns": ["prod"],
        "mainDirectRepos": ["my-notes"]
      }
    }
  }
}
```

- `prodPatterns` — a context whose name contains one of these strings counts as production. Default: `prod`
- `mainDirectRepos` — names of repositories where pushing straight to main is allowed. Default: none

Values added in the panel are combined with the ones in the settings file.

## Limits

This prevents mistakes; it is not a security boundary. It looks inside wrapped commands such as `bash -c`, `sudo` and command substitution, but it does not see commands built from variables, aliases, commands inside existing script files, or changes made with other tools. Use cluster and cloud permissions for anything that must not happen.
