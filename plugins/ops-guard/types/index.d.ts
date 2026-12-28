export type GuardConfig = {
  /** kubectl·helm 변경(prod 컨텍스트), terraform 변경 차단 */
  prodGuard: boolean
  /** 커밋 메시지의 Co-Authored-By: Claude 차단 */
  coauthorGuard: boolean
  /** 허용 레포 외 main·master push 차단 */
  mainPushGuard: boolean
  /** 입력창 위에 kube 컨텍스트 표시 */
  showContext: boolean
  /** 컨텍스트 이름에 이 문자열이 들어 있으면 prod (대소문자 무시) */
  prodPatterns: string[]
  /** main 직접 push 가 허용된 레포 이름 (origin URL 의 마지막 이름) */
  mainDirectRepos: string[]
}

export type BlockEntry = {
  at: number
  guard: string
  command: string
  reason: string
}

declare module 'claude-code' {
  interface PluginState {
    'ops-guard': {
      config: Shaped<GuardConfig>
      log: Shaped<BlockEntry[]>
      context: string
    }
  }
}
