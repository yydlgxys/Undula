#!/usr/bin/env node
/* 依次运行 scripts/selftest-*.mjs，汇总 PASS / FAIL。
 * 用法：node scripts/run-selftests.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const files = fs.readdirSync(dir).filter((f) => /^selftest-.*\.mjs$/.test(f)).sort()
if (!files.length) { console.error('未找到 selftest-*.mjs'); process.exit(1) }
let failed = 0
const summary = []
for (const f of files) {
  console.log('\n========== ' + f + ' ==========')
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit', cwd: path.resolve(dir, '..') })
  const ok = r.status === 0
  if (!ok) failed++
  summary.push((ok ? '[PASS] ' : '[FAIL] ') + f)
}
console.log('\n========== 汇总 ==========')
summary.forEach((x) => console.log(x))
console.log(failed ? ('有 ' + failed + ' 个自测脚本失败') : '全部自测脚本通过')
process.exit(failed ? 1 : 0)
