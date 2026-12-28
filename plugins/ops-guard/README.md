# ops-guard

Claude Code 가 Bash 로 하면 안 되는 일을 막는 훅이다.

- **운영 변경** — 운영 컨텍스트의 kubectl·helm 변경, 모든 terraform 변경. 대상을 알 수 없으면 막는다.
- **서명 줄** — `Co-Authored-By: Claude` 가 든 커밋
- **main push** — 허용하지 않은 레포의 main·master 로 가는 push

입력창 위에 현재 kube 컨텍스트를 보여 주고, `/guards` 패널에서 가드를 끄고 켜거나 최근에 막은 명령을 본다.

## 설정

`~/.claude/settings.json` 에 적는다. 키의 `@` 뒤는 플러그인을 불러온 방식이고, 폴더에서 바로 불러오면 `inline` 이다.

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

- `prodPatterns` — 컨텍스트 이름에 이 글자가 들어 있으면 운영으로 본다. 기본값은 `prod`
- `mainDirectRepos` — main 에 바로 push 해도 되는 레포 이름. 기본값은 없음

패널에서 더한 값은 설정 파일의 값과 합쳐서 쓴다.

## 한계

실수를 막는 장치이지 보안 경계가 아니다. `bash -c`, `sudo`, 명령 치환처럼 감싼 명령은 풀어서 보지만 변수로 만든 명령, 별칭, 이미 있는 스크립트 안의 명령, 다른 도구로 하는 변경은 보지 못한다. 꼭 막아야 하는 일은 클러스터와 클라우드 권한으로 막는다.
