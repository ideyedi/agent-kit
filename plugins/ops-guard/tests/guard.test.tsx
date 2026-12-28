import { expect, mock, test } from 'claude-code/testing'

import { findOps, findPushes, hasClaudeCoauthor, isProd } from '../hooks/register'

const PROD = 'arn:aws:eks:ap-northeast-2:111111111111:cluster/prod-example'
const STG = 'arn:aws:eks:ap-northeast-2:222222222222:cluster/stg-example'

test('명령 해석: kubectl·helm·terraform 변경만 잡는다', async () => {
  expect(findOps('kubectl get pods -A').kube).toEqual([])
  expect(findOps('k rollout status deploy/x').kube).toEqual([])
  expect(findOps('kubectl -n a rollout restart deploy/x').kube[0]?.label).toBe('kubectl rollout restart')
  expect(findOps(`kubectl --context ${STG} apply -f a.yaml`).kube[0]?.ctx).toBe(STG)
  expect(findOps(`x ${PROD} && k delete pod p`).kube[0]?.ctx).toBe(PROD)
  expect(findOps('kubectx - && k scale deploy/x --replicas 0').kube[0]?.ctx).toBe('?')
  expect(findOps('helm upgrade a b --kube-context c').kube[0]).toEqual({ label: 'helm upgrade', ctx: 'c' })
  expect(findOps('terraform plan').terraform).toEqual([])
  expect(findOps('cd x && terraform apply -auto-approve').terraform).toEqual(['terraform apply'])
  expect(findOps('terraform state list').terraform).toEqual([])
  expect(findOps('terraform state rm a.b').terraform).toEqual(['terraform state rm'])
  expect(isProd(PROD, ['prod'])).toBe(true)
  expect(isProd(STG, ['prod'])).toBe(false)
  expect(isProd(STG, [])).toBe(true)
})

test('명령 해석: 서명 줄과 push', async () => {
  expect(hasClaudeCoauthor(`git commit -m "$(cat <<'EOF'\nfix\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nEOF\n)"`)).toBe(true)
  expect(hasClaudeCoauthor('git commit -m "fix"')).toBe(false)
  expect(hasClaudeCoauthor('git log --grep "Co-Authored-By: Claude"')).toBe(false)
  const [p] = findPushes('cd repo && git -C sub push origin HEAD:main')
  expect(p).toEqual({ cds: ['repo'], gitDirs: ['sub'], remote: 'origin', refspecs: ['HEAD:main'], isAll: false })
  expect(findPushes('git status')).toEqual([])
})

function setup(on: Parameters<typeof mock.store>[0], context: string, git = '', store: Record<string, unknown> = {}) {
  mock.store(on, store)
  mock.clock(on, { now: 1765238400000 })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'kubectl') return { value: { exitCode: 0, stdout: `${context}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    return { value: { exitCode: 0, stdout: git, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('tool.call', () => ({ result: {} }))
}

test('prod 컨텍스트에서 kubectl 변경은 막고, 조회는 통과', async ($, on) => {
  setup(on, PROD)
  const denied = await $.tool.call({ tool: 'Bash', command: 'kubectl delete pod p' })
  expect(denied.deny).toContain('운영 변경 가드')
  const read = await $.tool.call({ tool: 'Bash', command: 'kubectl get pod' })
  expect(read.deny).toBeUndefined()
})

test('stg 컨텍스트 변경은 통과, terraform apply 는 막음', async ($, on) => {
  setup(on, STG)
  expect((await $.tool.call({ tool: 'Bash', command: 'kubectl apply -f a.yaml' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'terraform apply' })).deny).toContain('iterm')
})

test('허용 안 된 레포의 main push 는 막고, 허용 레포는 통과', async ($, on) => {
  setup(on, STG, 'B=feature/x\nU=origin/main\nR=git@github.com:example-org/sample-app.git\n')
  expect((await $.tool.call({ tool: 'Bash', command: 'git push' })).deny).toContain('sample-app')
})

test('허용 레포 main push 는 통과', { options: { mainDirectRepos: ['sample-deploy'] } }, async ($, on) => {
  setup(on, STG, 'B=main\nU=origin/main\nR=https://github.com/example-org/sample-deploy.git\n')
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin main' })).deny).toBeUndefined()
})

test('heads/main 으로 적은 push 도 막음', async ($, on) => {
  setup(on, STG, 'B=x\nU=\nR=git@github.com:example-org/sample-app.git\n')
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin HEAD:heads/main' })).deny).toContain('sample-app')
})

test('설정 파일의 목록과 패널에서 더한 목록을 합쳐 쓴다', { options: { prodPatterns: ['live'] } }, async ($, on) => {
  setup(on, 'live-1', 'B=main\nU=origin/main\nR=git@github.com:example-org/sample-app.git\n', {
    config: { mainDirectRepos: ['sample-app'] },
  })
  expect((await $.tool.call({ tool: 'Bash', command: 'kubectl delete pod p' })).deny).toContain('live-1')
  expect((await $.tool.call({ tool: 'Bash', command: 'git push' })).deny).toBeUndefined()
})

test('해석하지 못할 만큼 중첩된 명령은 막는다', async ($, on) => {
  setup(on, STG)
  const command = `${'$('.repeat(20)}ls${')'.repeat(20)}`
  expect((await $.tool.call({ tool: 'Bash', command })).deny).toContain('오류')
})

test('기능 브랜치 push 는 통과', async ($, on) => {
  setup(on, STG, 'B=feature/x\nU=\nR=git@github.com:example-org/sample-app.git\n')
  expect((await $.tool.call({ tool: 'Bash', command: 'git push -u origin feature/x' })).deny).toBeUndefined()
})

test('끈 가드는 막지 않는다', async ($, on) => {
  setup(on, PROD, '', { config: { prodGuard: false } })
  expect((await $.tool.call({ tool: 'Bash', command: 'kubectl delete pod p' })).deny).toBeUndefined()
})

test('관리 패널과 띠가 모든 화면에서 그려진다', async ($, on) => {
  setup(on, PROD)
  on('command.register', () => ({ value: { command: 'guards' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'DB_PASSWORD=hunter2hunter2 kubectl delete pod p' })

  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const pane = await $.ui.mount({
      plugin: 'ops-guard', component: 'Pane', requestId: 'ops-guard', surface,
      props: { title: '운영 가드', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
    })
    expect((await pane.find({ type: 'Text', text: /PROD/ }))?.text).toBe('⏺ PROD prod-example')
    expect((await pane.find({ type: 'Text', text: /운영 변경 가드에 막힘/ }))).toBeTruthy()
    expect((await pane.find({ type: 'Text', text: /^운영 변경 가드$/ }))).toBeTruthy()
    expect((await pane.find({ type: 'Text', text: /DB_PASSWORD=\[REDACTED\] kubectl delete/ }))).toBeTruthy()
    expect((await pane.find({ type: 'Text', text: /^ {2}prod/ }))).toBeTruthy()
    await pane.unmount()

    const widget = await $.ui.mount({
      plugin: 'ops-guard', component: 'Pane', requestId: 'ops-guard', surface,
      props: { title: '운영 가드', isFocused: false, bodyColumns: 30, placement: 'widget', scroll: { offset: 0, bodyRows: 4 }, view: {} },
    })
    expect((await widget.find({ type: 'Text', text: /가드 3\/3 켬/ }))).toBeTruthy()
    await widget.unmount()
  }
})
