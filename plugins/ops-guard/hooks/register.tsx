import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BlockEntry, GuardConfig } from '../types'
import { redact } from './redact'
import { base, parseCommands } from './shell'

type Engine = EngineInterface

const PANE = 'ops-guard'

const DEFAULTS: GuardConfig = {
  prodGuard: true,
  coauthorGuard: true,
  mainPushGuard: true,
  showContext: true,
  prodPatterns: [],
  mainDirectRepos: [],
}

const config = atom({ plugin: 'ops-guard', key: 'config' } as const, DEFAULTS, {
  shape: 'config-1',
})
const log = atom({ plugin: 'ops-guard', key: 'log' } as const, [] as BlockEntry[], {
  shape: 'log-1',
})
const context = atom({ plugin: 'ops-guard', key: 'context' } as const, '')

// ---------- 설정·기록 ----------

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : []

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])]

/** settings.json 의 pluginConfigs 에서 온 목록. 패널에서는 바꾸지 못한다. */
type Lists = Pick<GuardConfig, 'prodPatterns' | 'mainDirectRepos'>
let settings: Lists = { prodPatterns: [], mainDirectRepos: [] }

/** 저장된 값은 끄고 켠 상태와 패널에서 더한 목록이다 */
function stored(v: unknown): GuardConfig {
  const o = (v !== null && typeof v === 'object' ? v : {}) as Partial<GuardConfig>
  return {
    prodGuard: o.prodGuard ?? DEFAULTS.prodGuard,
    coauthorGuard: o.coauthorGuard ?? DEFAULTS.coauthorGuard,
    mainPushGuard: o.mainPushGuard ?? DEFAULTS.mainPushGuard,
    showContext: o.showContext ?? DEFAULTS.showContext,
    prodPatterns: strings(o.prodPatterns).filter(s => !settings.prodPatterns.includes(s)),
    mainDirectRepos: strings(o.mainDirectRepos).filter(s => !settings.mainDirectRepos.includes(s)),
  }
}

const withSettings = (c: GuardConfig): GuardConfig => ({
  ...c,
  prodPatterns: union(settings.prodPatterns, c.prodPatterns),
  mainDirectRepos: union(settings.mainDirectRepos, c.mainDirectRepos),
})

async function loadConfig($: Engine): Promise<GuardConfig> {
  const c = withSettings(stored(await $.store.get('config')))
  await update($, config, () => c)
  return c
}

async function saveConfig($: Engine, fn: (c: GuardConfig) => GuardConfig) {
  const next = fn(stored(await $.store.get('config')))
  await $.store.set('config', next)
  await update($, config, () => withSettings(next))
}

async function loadLog($: Engine): Promise<BlockEntry[]> {
  const v = await $.store.get('log')
  const list = Array.isArray(v) ? (v as BlockEntry[]) : []
  await update($, log, () => list)
  return list
}

async function record($: Engine, entry: BlockEntry) {
  const next = [...(await loadLog($)), entry].slice(-30)
  await $.store.set('log', next)
  await update($, log, () => next)
}

// ---------- 컨텍스트 ----------

/** 패턴이 하나도 없으면 운영인지 알 수 없으므로 모두 운영으로 본다 */
export const isProd = (ctx: string, patterns: string[]) =>
  patterns.length === 0 ||
  patterns.some(p => p.trim() !== '' && ctx.toLowerCase().includes(p.trim().toLowerCase()))

export function shortContext(ctx: string): string {
  const m = /^arn:aws:eks:([^:]+):\d+:cluster\/(.+)$/.exec(ctx)
  return m ? `${m[2]} (${m[1]})` : ctx
}

async function currentContext($: Engine): Promise<string> {
  try {
    const r = await $.process.run(['kubectl', 'config', 'current-context'], { timeoutMs: 5000 })
    return r.exitCode === 0 ? r.stdout.trim() : ''
  } catch {
    return ''
  }
}

async function refreshContext($: Engine) {
  const ctx = await currentContext($)
  await update($, context, () => ctx)
}

// ---------- 명령 해석 ----------

function parseArgs(args: string[], valueFlags: Set<string>) {
  const pos: string[] = []
  const flags = new Map<string, string>()
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a.startsWith('-') && a.length > 1) {
      const eq = a.indexOf('=')
      if (eq > 0) flags.set(a.slice(0, eq), a.slice(eq + 1))
      else if (valueFlags.has(a)) {
        flags.set(a, args[i + 1] ?? '')
        i++
      } else flags.set(a, '')
    } else pos.push(a)
  }
  return { pos, flags }
}

const KUBE_VALUE_FLAGS = new Set([
  '--context', '-n', '--namespace', '--kubeconfig', '--cluster', '--user',
  '-l', '--selector', '-f', '--filename', '-o', '--output', '-c', '--container',
  '--type', '-p', '--patch', '--replicas', '--image', '--field-manager',
  '--as', '--as-group', '--as-uid', '-s', '--server', '--token', '--username', '--password',
  '--tls-server-name', '--certificate-authority', '--client-certificate', '--client-key',
  '--cache-dir', '--request-timeout', '-v', '--v', '--vmodule', '--profile', '--profile-output',
])
const KUBE_MUTATING = new Set([
  'apply', 'create', 'delete', 'edit', 'patch', 'replace', 'scale', 'set',
  'label', 'annotate', 'taint', 'drain', 'cordon', 'uncordon', 'autoscale',
  'expose', 'run', 'cp', 'debug',
])
const ROLLOUT_MUTATING = new Set(['restart', 'undo', 'pause', 'resume'])
const HELM_VALUE_FLAGS = new Set([
  '--kube-context', '-n', '--namespace', '-f', '--values', '--set', '--set-string',
  '--version', '--kubeconfig', '--repo', '--timeout',
  '--kube-apiserver', '--kube-as-group', '--kube-as-user', '--kube-ca-file', '--kube-token',
  '--kube-tls-server-name', '--burst-limit', '--qps', '--registry-config',
  '--repository-cache', '--repository-config',
])
const HELM_MUTATING = new Set(['install', 'upgrade', 'uninstall', 'delete', 'rollback'])
const TF_MUTATING = new Set(['apply', 'destroy', 'import', 'taint', 'untaint', 'force-unlock'])
const TF_VALUE_FLAGS = new Set(['--terragrunt-working-dir', '--working-dir', '--terragrunt-config', '--config'])
const TF_STATE_MUTATING = new Set(['rm', 'mv', 'push', 'replace-provider'])

/** 클러스터 변경 명령. ctx: 명령 안에서 정해진 컨텍스트('?' 는 판단 불가), 없으면 현재 컨텍스트 */
export type KubeOp = { label: string; ctx?: string }

export function findOps(cmd: string): { kube: KubeOp[]; terraform: string[] } {
  const kube: KubeOp[] = []
  const terraform: string[] = []
  let switched: string | undefined
  for (const { words: t, env } of parseCommands(cmd)) {
    const w = base(t[0] ?? '')
    // 다른 kubeconfig 의 현재 컨텍스트는 알 수 없다
    const hasKubeconfig = env.includes('KUBECONFIG')
    if ((t.length === 0 && hasKubeconfig) || (w === 'export' && t.some(s => s.startsWith('KUBECONFIG=')))) {
      switched = '?'
      continue
    }
    if (w === 'kubectx' || w === 'x') {
      const a = t.slice(1).find(s => !s.startsWith('-') || s === '-')
      if (a) switched = a === '-' ? '?' : a.includes('=') ? '?' : a
      continue
    }
    if (w === 'kubectl' || w === 'k') {
      const { pos, flags } = parseArgs(t.slice(1), KUBE_VALUE_FLAGS)
      if (pos[0] === 'config' && pos[1] === 'use-context' && pos[2]) {
        switched = pos[2]
        continue
      }
      const isRollout = pos[0] === 'rollout' && ROLLOUT_MUTATING.has(pos[1] ?? '')
      if (KUBE_MUTATING.has(pos[0] ?? '') || isRollout) {
        kube.push({
          label: `kubectl ${isRollout ? `rollout ${pos[1]}` : pos[0]}`,
          ctx:
            flags.get('--context') ||
            flags.get('--cluster') ||
            (hasKubeconfig || ['--kubeconfig', '-s', '--server'].some(f => flags.has(f)) ? '?' : switched),
        })
      }
      continue
    }
    if (w === 'helm') {
      const { pos, flags } = parseArgs(t.slice(1), HELM_VALUE_FLAGS)
      if (HELM_MUTATING.has(pos[0] ?? '')) {
        kube.push({
          label: `helm ${pos[0]}`,
          ctx:
            flags.get('--kube-context') ||
            (hasKubeconfig || ['--kubeconfig', '--kube-apiserver'].some(f => flags.has(f)) ? '?' : switched),
        })
      }
      continue
    }
    if (w === 'terraform' || w === 'tofu' || w === 'terragrunt') {
      const { pos } = parseArgs(t.slice(1), TF_VALUE_FLAGS)
      const p = pos[0] === 'run-all' || pos[0] === 'run' ? pos.slice(1) : pos
      if (TF_MUTATING.has(p[0] ?? '') || (p[0] === 'state' && TF_STATE_MUTATING.has(p[1] ?? ''))) {
        terraform.push(`${w} ${p[0] === 'state' ? `state ${p[1]}` : p[0]}`)
      }
    }
  }
  return { kube, terraform }
}

export const hasClaudeCoauthor = (cmd: string) =>
  /\bgit\b[\s\S]*\bcommit\b/.test(cmd) && /Co-Authored-By\s*[:=]\s*Claude/i.test(cmd)

const GIT_GLOBAL_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])
const PUSH_VALUE_FLAGS = new Set(['--repo', '-o', '--push-option', '--receive-pack', '--exec'])

export type PushOp = {
  cds: string[]
  gitDirs: string[]
  remote?: string
  refspecs: string[]
  isAll: boolean
}

export function findPushes(cmd: string): PushOp[] {
  const pushes: PushOp[] = []
  const cds: string[] = []
  for (const { words: t } of parseCommands(cmd)) {
    const w = base(t[0] ?? '')
    if (w === 'cd' || w === 'pushd') {
      if (t[1]) cds.push(t[1])
      continue
    }
    if (w !== 'git') continue
    const gitDirs: string[] = []
    let i = 1
    while (i < t.length && (t[i] ?? '').startsWith('-')) {
      if (t[i] === '-C') gitDirs.push(t[i + 1] ?? '.')
      i += GIT_GLOBAL_VALUE.has(t[i] ?? '') ? 2 : 1
    }
    if (t[i] !== 'push') continue
    const { pos, flags } = parseArgs(t.slice(i + 1), PUSH_VALUE_FLAGS)
    pushes.push({
      cds: [...cds],
      gitDirs,
      remote: pos[0],
      refspecs: pos.slice(1),
      isAll: flags.has('--all') || flags.has('--mirror'),
    })
  }
  return pushes
}

const MAINS = new Set(['main', 'master'])

const shq = (s: string) =>
  s === '~' ? '"$HOME"' : s.startsWith('~/') ? `"$HOME"/'${s.slice(2).replace(/'/g, `'\\''`)}'` : `'${s.replace(/'/g, `'\\''`)}'`

type PushVerdict = { isMain: boolean; repo: string } | { error: string }

async function judgePush($: Engine, p: PushOp): Promise<PushVerdict> {
  const git = `git ${p.gitDirs.map(d => `-C ${shq(d)}`).join(' ')}`
  const remote = p.remote && !/[/:]/.test(p.remote) ? p.remote : 'origin'
  const script = [
    ...p.cds.map(d => `cd ${shq(d)} || exit 9`),
    `printf 'B=%s\\n' "$(${git} rev-parse --abbrev-ref HEAD 2>/dev/null)"`,
    `printf 'U=%s\\n' "$(${git} rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null)"`,
    `printf 'R=%s\\n' "$(${git} remote get-url ${shq(remote)} 2>/dev/null)"`,
  ].join('\n')
  const r = await $.process.run(['/bin/sh', '-c', script], { timeoutMs: 10000 })
  if (r.exitCode !== 0) return { error: '작업 폴더로 이동하지 못했습니다' }
  const field = (k: string) => (new RegExp(`^${k}=(.*)$`, 'm').exec(r.stdout)?.[1] ?? '').trim()
  const branch = field('B')
  const upstream = field('U')
  const url = p.remote && /[/:]/.test(p.remote) ? p.remote : field('R')
  if (!url) return { error: '원격 주소를 읽지 못했습니다' }
  const repo = url.replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).pop() ?? url

  let targets: string[]
  if (p.isAll) targets = ['main']
  else if (p.refspecs.length > 0) {
    targets = p.refspecs.map(rs => {
      const s = rs.replace(/^\+/, '')
      const dst = s.includes(':') ? s.slice(s.indexOf(':') + 1) : s
      const name = dst.replace(/^(refs\/)?heads\//, '')
      return name === 'HEAD' ? branch : name
    })
  } else {
    targets = [upstream ? upstream.slice(upstream.indexOf('/') + 1) : branch]
  }
  if (targets.some(b => b === '')) return { error: '푸시 대상 브랜치를 읽지 못했습니다' }
  return { isMain: targets.some(b => MAINS.has(b)), repo }
}

// ---------- 판정 ----------

type Verdict = { guard: string; reason: string }

async function judge($: Engine, cmd: string): Promise<Verdict | undefined> {
  const c = await loadConfig($)

  if (c.coauthorGuard && hasClaudeCoauthor(cmd)) {
    return {
      guard: '서명 줄 차단',
      reason: '커밋 메시지에 Co-Authored-By: Claude 줄이 있습니다. 이 줄을 빼고 다시 커밋하세요.',
    }
  }

  if (c.prodGuard) {
    const { kube, terraform } = findOps(cmd)
    if (terraform.length > 0) {
      return {
        guard: '운영 변경 가드',
        reason: `${terraform.join(', ')} 는 Bash 로 실행하지 않습니다. 계획을 세워 승인받은 뒤 iterm 탭에서 실행하세요.`,
      }
    }
    if (kube.length > 0) {
      const current = kube.some(op => op.ctx === undefined) ? await currentContext($) : ''
      for (const op of kube) {
        const ctx = op.ctx ?? current
        if (ctx === '' || ctx === '?') {
          return {
            guard: '운영 변경 가드',
            reason: `${op.label} 의 대상 컨텍스트를 판단하지 못해 막았습니다. --context 를 명시하거나 iterm 탭에서 승인받아 실행하세요.`,
          }
        }
        if (isProd(ctx, c.prodPatterns)) {
          return {
            guard: '운영 변경 가드',
            reason: `${op.label} 대상이 운영 컨텍스트(${shortContext(ctx)})입니다. 계획을 세워 승인받은 뒤 iterm 탭에서 실행하세요.`,
          }
        }
      }
    }
  }

  if (c.mainPushGuard) {
    for (const p of findPushes(cmd)) {
      const v = await judgePush($, p)
      if ('error' in v) {
        return { guard: 'main push 가드', reason: `push 대상을 확인하지 못해 막았습니다(${v.error}). 사용자가 직접 push 하세요.` }
      }
      if (v.isMain && !c.mainDirectRepos.includes(v.repo)) {
        return {
          guard: 'main push 가드',
          reason: `${v.repo} 는 main 직접 push 허용 레포가 아닙니다. 기능 브랜치로 push 하세요(upstream 이 main 으로 잡혀 있지 않은지도 확인).`,
        }
      }
    }
  }
  return undefined
}

// ---------- 화면 ----------

const pad = (n: number) => String(n).padStart(2, '0')
const kst = (ms: number) => {
  const d = new Date(ms + 9 * 3600 * 1000)
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

const GUARDS: { key: 'prodGuard' | 'coauthorGuard' | 'mainPushGuard' | 'showContext'; name: string; hint: string }[] = [
  { key: 'prodGuard', name: '운영 변경 가드', hint: 'prod 컨텍스트의 kubectl·helm 변경, terraform 변경을 Bash 로 못 하게 막음' },
  { key: 'coauthorGuard', name: '서명 줄 차단', hint: 'Co-Authored-By: Claude 가 든 커밋을 막음' },
  { key: 'mainPushGuard', name: 'main push 가드', hint: '허용 레포가 아닌데 main·master 로 가는 push 를 막음' },
  { key: 'showContext', name: '컨텍스트 표시', hint: '입력창 위에 현재 kube 컨텍스트를 보여 줌' },
]

export const register: Register = (on, options) => {
  settings = { prodPatterns: strings(options.prodPatterns), mainDirectRepos: strings(options.mainDirectRepos) }

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'guards', description: '운영 가드 관리 패널 열기' })
    await loadConfig($)
    await loadLog($)
    await refreshContext($)
    $.clock.every(20000, () => {
      void refreshContext($).catch(() => undefined)
    })
    return next(e)
  })

  on('command.run', { command: 'guards' }, async $ => {
    await loadConfig($)
    await loadLog($)
    await refreshContext($)
    await $.ui.open({ id: PANE, title: '운영 가드' })
    return { text: '운영 가드 패널을 열었습니다.' }
  })

  on('prompt.submit', async ($, e, next) => {
    void refreshContext($).catch(() => undefined)
    return next(e)
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const v = await judge($, e.command)
    if (v) {
      try {
        await record($, { at: await $.clock.now(), guard: v.guard, command: redact(e.command).slice(0, 300), reason: v.reason })
        $.ui.toast(`${v.guard}: 명령을 막았습니다`)
      } catch {
        // 기록이 실패해도 차단은 그대로
      }
      return { deny: `ops-guard(${v.guard}): ${v.reason}` }
    }
    const ran = await next(e)
    if (/\b(kubectx|x|use-context)\b/.test(e.command)) void refreshContext($).catch(() => undefined)
    return ran
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'ops-guard: 가드 판단 중 오류가 나서 막았습니다. 사용자에게 알리세요.' },
  )

  // 색은 하나(error: prod·차단)만 쓰고, 나머지는 기본 글자색과 흐린 글씨로 통일한다.
  const ACCENT = 'error'

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const c = await read($, config)
    const ctx = await read($, context)
    if (e.props.hasSurvey || !c.showContext || ctx === '') return next(e)
    const prod = isProd(ctx, c.prodPatterns)
    const off = GUARDS.filter(g => g.key !== 'showContext' && !c[g.key]).map(g => g.name)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box>
        <Text wrap="truncate-end">
          <Text color={prod ? ACCENT : undefined} dimColor={!prod} bold={prod}>
            {prod ? '⏺ PROD ' : '⏺ '}
          </Text>
          <Text dimColor>{shortContext(ctx)}</Text>
          {off.length > 0 && <Text dimColor>{` · 꺼진 가드: ${off.join(', ')}`}</Text>}
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const c = await read($, config)
    const ctx = await read($, context)
    const entries = await read($, log)
    const prod = ctx !== '' && isProd(ctx, c.prodPatterns)
    const guards = GUARDS.filter(g => g.key !== 'showContext')
    const onCount = guards.filter(g => c[g.key]).length
    const m = /^arn:aws:eks:([^:]+):\d+:cluster\/(.+)$/.exec(ctx)
    const cluster = m?.[2] ?? ctx
    const region = m?.[1] ?? ''

    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            <Text color={prod ? ACCENT : undefined} bold={prod}>{prod ? '⏺ PROD ' : '⏺ '}</Text>
            {ctx === '' ? '컨텍스트 ?' : cluster}
          </Text>
          <Text dimColor>  ⎿ 가드 {onCount}/{guards.length} 켬 · 차단 {entries.length}건</Text>
        </Box>
      )
    }

    const toggle = (key: (typeof GUARDS)[number]['key']) => () =>
      saveConfig($, cur => ({ ...cur, [key]: !cur[key] }))
    const addTo = (field: 'prodPatterns' | 'mainDirectRepos') => (value: string) => {
      const v = value.trim()
      if (v === '') return
      void saveConfig($, cur => ({ ...cur, [field]: union(cur[field], [v]) }))
    }
    const removeFrom = (field: 'prodPatterns' | 'mainDirectRepos', v: string) => () =>
      saveConfig($, cur => ({ ...cur, [field]: cur[field].filter(x => x !== v) }))

    const list = (field: 'prodPatterns' | 'mainDirectRepos') =>
      c[field].map(v =>
        settings[field].includes(v) ? (
          <Text key={`${field}-${v}`}>
            {'  '}{v}
            <Text dimColor>  설정 파일</Text>
          </Text>
        ) : (
          <Button key={`${field}-${v}`} plain onPress={removeFrom(field, v)}>
            <Text>  {v}</Text>
            <Text dimColor>  ×</Text>
          </Button>
        ),
      )

    const heading = (title: string, note?: string) => (
      <Box marginTop={1}>
        <Text bold>{title}</Text>
        {note !== undefined && <Text dimColor>  {note}</Text>}
      </Box>
    )

    return (
      <Box flexDirection="column">
        <Box justifyContent="space-between">
          <Text wrap="truncate-end">
            <Text color={prod ? ACCENT : undefined} bold>{prod ? '⏺ PROD' : '⏺'}</Text>
            <Text bold> {ctx === '' ? '컨텍스트 읽지 못함' : cluster}</Text>
          </Text>
          <Button key="refresh" plain onPress={() => refreshContext($)}>
            <Text dimColor>새로고침</Text>
          </Button>
        </Box>
        {region !== '' && <Text dimColor wrap="truncate-end">  ⎿ {region}</Text>}

        {heading('가드', `${onCount}/${guards.length} 켬`)}
        {GUARDS.map(g => {
          const isOn = c[g.key]
          return (
            <Box key={`row-${g.key}`} flexDirection="column">
              <Button key={`toggle-${g.key}`} plain onPress={toggle(g.key)}>
                <Text dimColor={!isOn}>{isOn ? '● ' : '○ '}</Text>
                <Text dimColor={!isOn}>{g.name}</Text>
                <Text dimColor>{isOn ? '' : '  꺼짐'}</Text>
              </Button>
              <Text dimColor wrap="truncate-end">  ⎿ {g.hint}</Text>
            </Box>
          )
        })}

        {heading('prod 로 볼 컨텍스트', '이름에 포함되면 prod · × 는 눌러서 삭제')}
        {list('prodPatterns')}
        <Input key="add-pattern" placeholder="패턴 추가 (예: live)" submitLabel="추가" onSubmit={addTo('prodPatterns')} />

        {heading('main 직접 push 허용 레포', '× 는 눌러서 삭제')}
        {list('mainDirectRepos')}
        <Input key="add-repo" placeholder="레포 이름 추가" submitLabel="추가" onSubmit={addTo('mainDirectRepos')} />

        {heading('최근 차단', entries.length > 0 ? `${entries.length}건 중 최근 10건` : undefined)}
        {entries.length === 0 && <Text dimColor>  ⎿ 아직 막은 명령이 없습니다</Text>}
        {entries
          .slice(-10)
          .reverse()
          .map(en => (
            <Box key={`log-${en.at}-${en.guard}`} flexDirection="column">
              <Text wrap="truncate-end">
                <Text color={ACCENT}>⏺ </Text>
                <Text bold>Bash</Text>
                <Text>({en.command.split('\n')[0]})</Text>
              </Text>
              <Text dimColor wrap="truncate-end">  ⎿ {en.guard}에 막힘 · {kst(en.at)}</Text>
            </Box>
          ))}
      </Box>
    )
  })
}
