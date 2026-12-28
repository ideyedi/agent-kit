// 셸 명령 문자열을 실행될 단순 명령들로 푼다. 따옴표·치환·heredoc·래퍼(sudo, bash -c …) 안쪽까지 본다.
// 변수로 만든 명령, 별칭, 이미 있는 스크립트 파일 안은 풀지 못한다.

export type Command = {
  words: string[]
  /** 명령 앞에 붙은 VAR=값 의 이름 */
  env: string[]
}

type Raw = { words: string[]; stdin: string[]; writesTo?: string }

/** 같은 명령 안에서 heredoc 으로 쓴 파일의 내용. 뒤에서 실행하면 그 안도 본다 */
type Files = ReadonlyMap<string, string>

const MAX_DEPTH = 12
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{', '}'])

/** 앞에 붙어 다른 명령을 실행하는 명령. values: 값을 받는 옵션, skip: 실행할 명령 앞의 인자 수 */
const WRAPPERS: Record<string, { values?: string[]; skip?: number }> = {
  sudo: { values: ['-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '-D', '--chdir', '-R', '-T', '-U', '-r', '-t'] },
  doas: { values: ['-u', '-C'] },
  env: { values: ['-u', '--unset', '-C', '--chdir', '-P'] },
  command: {},
  builtin: {},
  exec: { values: ['-a'] },
  nohup: {},
  setsid: {},
  time: { values: ['-f', '-o'] },
  nice: { values: ['-n', '--adjustment'] },
  timeout: { values: ['-s', '--signal', '-k', '--kill-after'], skip: 1 },
  gtimeout: { values: ['-s', '--signal', '-k', '--kill-after'], skip: 1 },
  caffeinate: { values: ['-t', '-w'] },
  stdbuf: { values: ['-i', '-o', '-e'] },
  watch: { values: ['-n', '--interval'] },
  xargs: { values: ['-n', '-P', '-I', '-J', '-L', '-R', '-S', '-s', '-d', '-a', '-E', '--max-args', '--max-procs', '--replace', '--delimiter', '--arg-file'] },
}

export const base = (w: string) => w.split('/').pop() ?? w

/** 여는 괄호 다음 위치에서 짝이 맞는 닫는 괄호의 위치 */
function closing(src: string, from: number): number {
  let depth = 1
  for (let i = from; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') i++
    else if (c === "'") {
      const end = src.indexOf("'", i + 1)
      if (end < 0) return src.length
      i = end
    } else if (c === '"') {
      for (i++; i < src.length && src[i] !== '"'; i++) {
        if (src[i] === '\\') i++
        else if (src[i] === '$' && src[i + 1] === '(') i = closing(src, i + 2)
      }
    } else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return src.length
}

function backtick(src: string, from: number): number {
  for (let i = from; i < src.length; i++) {
    if (src[i] === '\\') i++
    else if (src[i] === '`') return i
  }
  return src.length
}

function scan(src: string, depth: number): Raw[] {
  if (depth > MAX_DEPTH) throw new Error('명령이 너무 깊게 중첩됨')
  const out: Raw[] = []
  let cmd: Raw = { words: [], stdin: [] }
  let word: string | undefined
  let redirect = false
  let heredocs: { end: string; tabs: boolean; expands: boolean; owner: Raw }[] = []
  let i = 0

  const add = (s: string) => {
    word = (word ?? '') + s
  }
  const endWord = () => {
    if (word === undefined) return
    if (redirect) {
      redirect = false
      cmd.writesTo = word
    } else cmd.words.push(word)
    word = undefined
  }
  const endCommand = () => {
    endWord()
    redirect = false
    if (cmd.words.length > 0) out.push(cmd)
    cmd = { words: [], stdin: [] }
  }
  /** $( ) 와 ` ` 안의 명령을 풀고, 다음에 읽을 위치를 돌려준다. 치환이 아니면 undefined */
  const substitution = (s: string, at: number): number | undefined => {
    const open = s[at] === '`' ? 1 : s[at] === '$' && s[at + 1] === '(' ? 2 : 0
    if (open === 0) return undefined
    const end = open === 1 ? backtick(s, at + 1) : closing(s, at + 2)
    out.push(...scan(s.slice(at + open, end), depth + 1))
    return end + 1
  }

  while (i < src.length) {
    const c = src[i] ?? ''
    const n = src[i + 1] ?? ''
    if (c === '\\') {
      if (n !== '\n') add(n)
      i += 2
    } else if (c === "'" || (c === '$' && n === "'")) {
      const from = c === '$' ? i + 2 : i + 1
      const end = src.indexOf("'", from)
      add(src.slice(from, end < 0 ? undefined : end))
      i = end < 0 ? src.length : end + 1
    } else if (c === '"') {
      add('')
      i++
      while (i < src.length && src[i] !== '"') {
        const next = substitution(src, i)
        if (next !== undefined) {
          add('$()')
          i = next
        } else if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1] ?? '')) {
          if (src[i + 1] !== '\n') add(src[i + 1] ?? '')
          i += 2
        } else add(src[i++] ?? '')
      }
      i++
    } else if (c === '`' || (c === '$' && n === '(')) {
      i = substitution(src, i) ?? i + 1
      add('$()')
    } else if ((c === '<' || c === '>') && n === '(') {
      const end = closing(src, i + 2)
      out.push(...scan(src.slice(i + 2, end), depth + 1))
      add('<()')
      i = end + 1
    } else if (c === '<' && n === '<' && src[i + 2] !== '<') {
      endWord()
      const m = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|(\\?)([^\s;|&<>()]+))/.exec(src.slice(i))
      if (m) {
        heredocs.push({
          end: m[2] ?? m[3] ?? m[5] ?? '',
          tabs: m[1] === '-',
          expands: m[5] !== undefined && m[4] === '',
          owner: cmd,
        })
      }
      i += m ? m[0].length : 2
    } else if (c === '<' || c === '>') {
      if (word !== undefined && /^\d+$/.test(word)) word = undefined
      endWord()
      if (src.startsWith('<<<', i)) {
        // here-string: 셸에 주면 실행되므로 낱말을 stdin 으로도 남긴다
        const m = /^<<<[ \t]*(?:'([^']*)'|"((?:\\.|[^"\\])*)"|(\S+))/.exec(src.slice(i))
        if (m) cmd.stdin.push(m[1] ?? m[2] ?? m[3] ?? '')
        i += 3
      } else i += /^(>>|>&|>\||<&|<>)/.test(src.slice(i, i + 2)) ? 2 : 1
      redirect = true
    } else if (c === '&' && n === '>') {
      endWord()
      i += src[i + 2] === '>' ? 3 : 2
      redirect = true
    } else if (c === '\n') {
      endCommand()
      i++
      for (const h of heredocs) {
        const body: string[] = []
        while (i < src.length) {
          const nl = src.indexOf('\n', i)
          const raw = src.slice(i, nl < 0 ? undefined : nl)
          i = nl < 0 ? src.length : nl + 1
          const line = h.tabs ? raw.replace(/^\t+/, '') : raw
          if (line === h.end) break
          body.push(line)
        }
        const text = body.join('\n')
        h.owner.stdin.push(text)
        if (h.expands) {
          for (let k = 0; k < text.length; ) k = text[k] === '\\' ? k + 2 : (substitution(text, k) ?? k + 1)
        }
      }
      heredocs = []
    } else if (c === ';' || c === '|' || c === '&' || c === '(' || c === ')') {
      endCommand()
      i++
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord()
      i++
    } else if (c === '#' && word === undefined) {
      const nl = src.indexOf('\n', i)
      i = nl < 0 ? src.length : nl
    } else {
      add(c)
      i++
    }
  }
  endCommand()
  return out
}

function unwrap(raw: Raw, depth: number, files: Files): Command[] {
  if (depth > MAX_DEPTH) throw new Error('명령이 너무 깊게 중첩됨')
  let words = raw.words
  const env: string[] = []
  const nested = (text: string) => expand(text, depth + 1, files).map(c => ({ ...c, env: [...env, ...c.env] }))

  for (;;) {
    const w = words[0]
    if (w === undefined) return env.length > 0 ? [{ words: [], env }] : []
    const assign = ASSIGN.exec(w)
    if (assign) {
      env.push(assign[1] ?? '')
      words = words.slice(1)
      continue
    }
    if (KEYWORDS.has(w)) {
      words = words.slice(1)
      continue
    }
    const name = base(w)
    if (name === 'eval') return nested(words.slice(1).join(' '))
    if (SHELLS.has(name)) {
      const at = words.findIndex((x, k) => k > 0 && /^-[A-Za-z]*c[A-Za-z]*$/.test(x))
      const script = at < 0 ? undefined : words.slice(at + 1).find(x => !/^[-+]/.test(x))
      if (script !== undefined) return [{ words, env }, ...nested(script)]
      const file = words.slice(1).find(x => files.has(x))
      return [{ words, env }, ...(file === undefined ? raw.stdin : [files.get(file) ?? '']).flatMap(s => nested(s))]
    }
    const run = w === '.' || w === 'source' ? words[1] : w
    if (run !== undefined && files.has(run)) return [{ words, env }, ...nested(files.get(run) ?? '')]
    if (name === 'find') {
      const runs = words.flatMap((x, k) => (/^-(exec|execdir|ok|okdir)$/.test(x) ? [words.slice(k + 1)] : []))
      return [{ words, env }, ...runs.flatMap(r => unwrap({ words: r, stdin: [] }, depth + 1, files))]
    }
    const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined
    if (!wrapper) return [{ words, env }]

    let i = 1
    while (i < words.length && (words[i] ?? '').startsWith('-')) {
      const flag = words[i] ?? ''
      // command -v 는 실행하지 않고 위치만 찾는다
      if (name === 'command' && /^-[vV]/.test(flag)) return [{ words, env }]
      if (name === 'env' && (flag === '-S' || flag === '--split-string')) return nested(words.slice(i + 1).join(' '))
      i += wrapper.values?.includes(flag) ? 2 : 1
      if (flag === '--') break
    }
    words = words.slice(i + (wrapper.skip ?? 0))
  }
}

function expand(src: string, depth: number, outer: Files): Command[] {
  const raws = scan(src, depth)
  const files = new Map(outer)
  for (const { words, stdin, writesTo } of raws) {
    if (stdin.length === 0) continue
    for (const f of [writesTo, ...(words[0] === 'tee' ? words.slice(1) : [])]) if (f !== undefined) files.set(f, stdin.join('\n'))
  }
  return raws.flatMap(r => unwrap(r, depth, files))
}

export const parseCommands = (src: string): Command[] => expand(src, 0, new Map())
