# agent-kit

[English](README.md) | 한국어

AI 코딩 도구에 붙여 쓰는 개인 도구 모음. 도구 하나가 `plugins/` 아래 폴더 하나다.

| 폴더 | 종류 | 하는 일 |
|---|---|---|
| [`plugins/ops-guard`](plugins/ops-guard/README.md) | 훅 | 운영 변경·서명 줄·main push 를 Bash 에서 막고 kube 컨텍스트를 보여 줌 |
| [`plugins/unslop`](plugins/unslop/README.md) | 스킬 | AI 티 나는 화면 다듬기. [heydamir/unslop](https://github.com/heydamir/unslop)(CC BY 4.0)에 한국어 규칙을 더한 것 |
| [`plugins/iterm`](plugins/iterm/README.md) | MCP | iTerm2 탭을 가드와 함께 제어 |

## 연동

Claude Code 는 `CLAUDE_CODE_PLUGIN_DIRS` 를 이 레포의 `plugins` 폴더로 지정한다. `.claude-plugin/plugin.json` 이 있는 하위 폴더가 모두 플러그인으로 로드된다.
`plugins/iterm` 은 다른 앱에서도 쓰므로 플러그인이 아니라 앱마다 MCP 서버로 등록한다.

각 폴더는 코드·테스트·의존성을 따로 갖고, 폴더 밖의 파일을 참조하지 않는다. 클러스터나 레포 이름처럼 환경마다 다른 값은 코드가 아니라 사용자 설정에 둔다.

## 라이선스

- `plugins/ops-guard`, `plugins/iterm` — [MIT](plugins/ops-guard/LICENSE)
- `plugins/unslop` — [CC BY 4.0](plugins/unslop/LICENSE). 원작은 Damir Sokolovsky 의 [heydamir/unslop](https://github.com/heydamir/unslop)이고, 한국어 규칙(`references/ko.md`)을 더하는 등 일부를 고쳤다.
