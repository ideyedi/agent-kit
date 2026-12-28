import { expect, test } from 'claude-code/testing'

import { redact } from '../hooks/redact'
import { findOps, findPushes } from '../hooks/register'

const labels = (cmd: string) => {
  const { kube, terraform } = findOps(cmd)
  return [...kube.map(k => k.label), ...terraform].join()
}

test('감싸거나 중첩한 명령도 잡는다', async () => {
  const applied = [
    'bash -c "terraform apply"',
    `sh -c 'cd x && terraform apply'`,
    'bash -lc "terraform apply"',
    'bash -c "sudo -u root bash -c \'terraform apply\'"',
    'eval "terraform apply"',
    'eval terraform apply',
    'echo $(terraform apply -auto-approve)',
    'echo "$(terraform apply)"',
    'echo `terraform apply`',
    'cat <(terraform apply)',
    'sudo -u root terraform apply',
    'env -i A=1 terraform apply',
    'env -S "terraform apply"',
    'timeout 60 terraform apply',
    'timeout -k 5 60 terraform apply',
    'nice -n 10 terraform apply',
    'nohup terraform apply &',
    'time terraform apply',
    'exec -a tf terraform apply',
    '\\terraform apply',
    'ter"raf"orm apply',
    'terraform \\\n  apply',
    '/usr/local/bin/terraform apply',
    'terraform -chdir=x apply',
    'if true; then terraform apply; fi',
    '! terraform apply',
    '{ terraform apply; }',
    '(cd x; terraform apply)',
    'sleep 1 & terraform apply',
    'true&&terraform apply',
    'terraform apply>out.txt',
    'terraform apply 2>&1 | tee log',
    'bash <<EOF\nterraform apply\nEOF',
    `sudo bash <<'EOF'\nterraform apply\nEOF`,
    'bash <<< "terraform apply"',
    'cat <<EOF\n$(terraform apply)\nEOF',
    'cat <<EOF > a.txt\ntext\nEOF\nterraform apply',
    `cat > $S/a.sh <<'EOF'\nterraform apply\nEOF\nbash $S/a.sh dev`,
    `cat <<'EOF' > a.sh\nterraform apply\nEOF\nchmod +x a.sh && a.sh`,
    'tee a.sh <<EOF\nterraform apply\nEOF\nsource a.sh',
  ]
  expect(applied.filter(c => labels(c) !== 'terraform apply')).toEqual([])

  const deleted = [
    'xargs kubectl delete pod',
    'echo p | xargs -n 1 -I {} kubectl delete pod {}',
    'kubectl --as admin delete pod p',
    'kubectl -v 6 delete pod p',
    'kubectl --token t -n a delete pod p',
    'find . -name "*.yaml" -exec kubectl delete -f {} \\;',
    'for p in a b; do kubectl delete pod $p; done',
  ]
  expect(deleted.filter(c => labels(c) !== 'kubectl delete')).toEqual([])
})

test('글자로만 들어 있는 명령은 잡지 않는다', async () => {
  const harmless = [
    'echo "terraform apply"',
    `grep 'a; terraform apply' x`,
    'git commit -m "정리\nterraform apply 문서"',
    `cat > a.md <<'EOF'\nterraform apply\n$(terraform apply)\nEOF`,
    'cat <<EOF\nkubectl delete pod p\nEOF',
    'ls # terraform apply',
    'command -v terraform apply',
    'terraform plan',
    '',
  ]
  expect(harmless.filter(c => labels(c) !== '')).toEqual([])
  expect(findPushes('git commit -m "a\ngit push origin main"')).toEqual([])
})

test('다른 kubeconfig 나 서버를 쓰면 대상을 모르는 것으로 본다', async () => {
  const ctx = (cmd: string) => findOps(cmd).kube[0]?.ctx
  expect(ctx('KUBECONFIG=/x kubectl delete pod p')).toBe('?')
  expect(ctx('export KUBECONFIG=/x; kubectl delete pod p')).toBe('?')
  expect(ctx('KUBECONFIG=/x bash -c "kubectl delete pod p"')).toBe('?')
  expect(ctx('kubectl --kubeconfig /x delete pod p')).toBe('?')
  expect(ctx('kubectl -s https://h delete pod p')).toBe('?')
  expect(ctx('KUBECONFIG=/x helm upgrade a b')).toBe('?')
  expect(ctx('kubectl --kubeconfig /x --context c delete pod p')).toBe('c')
  expect(ctx('kubectl --cluster c delete pod p')).toBe('c')
  expect(ctx('kubectl delete pod p')).toBeUndefined()
})

test('감싼 push 도 읽는다', async () => {
  expect(findPushes('bash -c "cd a && git push origin main"')[0]).toEqual({
    cds: ['a'], gitDirs: [], remote: 'origin', refspecs: ['main'], isAll: false,
  })
})

test('비밀값 모양을 가린다', async () => {
  const hidden = [
    'curl -H "Authorization: Bearer abcdefghijklmnop1234" h',
    'export DB_PASSWORD=hunter2hunter2',
    `mysql --password 'hunter2 x'`,
    'git clone https://u:hunter2hunter2@h/r.git',
    'aws configure set aws_secret_access_key hunter2/efgh+ijkl',
    `echo AKIA${'A'.repeat(16)}`,
    `echo ghp_${'a'.repeat(36)}`,
    `echo glpat-${'a'.repeat(20)}`,
  ]
  expect(hidden.filter(c => !redact(c).includes('[REDACTED]') || /hunter2|abcdefgh|AAAA|aaaa/.test(redact(c)))).toEqual([])
  expect(redact('kubectl delete pod p -n a')).toBe('kubectl delete pod p -n a')
})
