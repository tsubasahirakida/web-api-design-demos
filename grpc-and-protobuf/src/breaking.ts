// 変更案を、公開中の定義と buf breaking で比べる
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const buf = fileURLToPath(new URL('../node_modules/.bin/buf', import.meta.url))

export const categories = ['WIRE', 'WIRE_JSON', 'FILE'] as const

export function breaking(variant: string, category: string) {
  const config = {
    version: 'v2',
    modules: [{ path: `variants/${variant}` }],
    breaking: { use: [category] },
  }
  const result = spawnSync(
    buf,
    [
      'breaking',
      `variants/${variant}`,
      '--against',
      'released',
      '--config',
      JSON.stringify(config),
      // 比べる相手の released/ を、モジュールとして指定する
      '--against-config',
      JSON.stringify({ version: 'v2', modules: [{ path: 'released' }] }),
    ],
    { cwd: root, encoding: 'utf8' },
  )
  if (result.error) throw result.error
  // 0 は問題なし、100 は指摘あり。ほかは buf 自体の失敗
  if (result.status !== 0 && result.status !== 100) {
    throw new Error(result.stderr)
  }
  return { exitCode: result.status, output: result.stdout.trim() }
}
