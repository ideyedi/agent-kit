// 차단 기록에 남기기 전에 비밀값 모양을 가린다.

const MASK = '[REDACTED]'

const TOKENS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
]
const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi
const URL_PASSWORD = /(:\/\/[^\s/:@]*:)[^\s/@]+@/g
const ASSIGN =
  /([A-Z0-9_.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[A-Z0-9_.-]*)(\s*[:=]\s*|\s+)(?:"[^"]+"|'[^']+'|[^\s"']+)/gi

export function redact(text: string): string {
  const out = TOKENS.reduce((s, re) => s.replace(re, MASK), text)
  return out
    .replace(BEARER, `$1 ${MASK}`)
    .replace(URL_PASSWORD, `$1${MASK}@`)
    .replace(ASSIGN, `$1$2${MASK}`)
}
