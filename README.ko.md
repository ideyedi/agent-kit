# agent-kit

[English](README.md) | 한국어

AI 코딩 도구에 붙여 쓰는 개인 도구 모음. 도구 하나가 `plugins/` 아래 폴더 하나다.

| 폴더 | 종류 | 하는 일 |
|---|---|---|
| [`plugins/ops-guard`](plugins/ops-guard/README.md) | 훅 | 운영 변경·서명 줄·main push 를 Bash 에서 막고 kube 컨텍스트를 보여 줌 |
| [`plugins/unslop`](plugins/unslop/README.md) | 스킬 | AI 티 나는 화면 다듬기. [heydamir/unslop](https://github.com/heydamir/unslop)(CC BY 4.0)에 한국어 규칙을 더한 것 |
| [`plugins/iterm`](plugins/iterm/README.md) | MCP | iTerm2 탭을 가드와 함께 제어 |

### 다른 레포의 플러그인

[`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json) 에 남이 만든 플러그인을 적는다. 원본 레포를 가리키기만 하므로 코드를 복사하지 않고, 업데이트도 원본에서 바로 받는다.

| 플러그인 | 종류 | 하는 일 |
|---|---|---|
| [nb3-pixel-prop-craft](https://github.com/cayden970207/nb3-pixel-craft) | 스킬 | Blender 로 2:1 쿼터뷰 도트 소품을 만듦 (코드 MIT, 그림 CC0) |

```bash
claude plugin marketplace add ideyedi/agent-kit
claude plugin install nb3-pixel-prop-craft@agent-kit
```

원본을 자동으로 따라가려면 `/plugin` → Marketplaces 에서 `agent-kit` 의 자동 업데이트를 켠다. 손으로 받을 때는 `claude plugin update nb3-pixel-prop-craft@agent-kit`. 새 판은 여기서 검토하지 않고 그대로 쓰인다. 한 판에 묶어 두려면 `ref` 옆에 커밋 전체를 `sha` 로 적는다.

## 연동

Claude Code 는 `CLAUDE_CODE_PLUGIN_DIRS` 를 이 레포의 `plugins` 폴더로 지정한다. `.claude-plugin/plugin.json` 이 있는 하위 폴더가 모두 플러그인으로 로드된다.
`plugins/iterm` 은 다른 앱에서도 쓰므로 플러그인이 아니라 앱마다 MCP 서버로 등록한다.

각 폴더는 코드·테스트·의존성을 따로 갖고, 폴더 밖의 파일을 참조하지 않는다. 클러스터나 레포 이름처럼 환경마다 다른 값은 코드가 아니라 사용자 설정에 둔다.

## 라이선스

- `plugins/ops-guard`, `plugins/iterm` — [MIT](plugins/ops-guard/LICENSE)
- `plugins/unslop` — [CC BY 4.0](plugins/unslop/LICENSE). 원작은 Damir Sokolovsky 의 [heydamir/unslop](https://github.com/heydamir/unslop)이고, 한국어 규칙(`references/ko.md`)을 더하는 등 일부를 고쳤다.
