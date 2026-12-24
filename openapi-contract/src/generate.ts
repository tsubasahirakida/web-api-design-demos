// デモとテストで、仕様から型を作り直す。orval.config.js と同じ指定
import { generate as orval } from 'orval'

export async function generate(
  target: string | Record<string, unknown>,
  schemas: string,
) {
  await orval(
    { input: { target }, output: { schemas, clean: true } },
    undefined,
    { logLevel: 'error' }, // デモの出力に、生成の表示を混ぜない
  )
}
