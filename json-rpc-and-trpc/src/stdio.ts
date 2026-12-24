// 標準入力の1行を1つの要求として読み、標準出力に1行で返す
import { createInterface } from 'node:readline'
import { handleJsonRpc } from './json-rpc.js'
import { createStore } from './store.js'

const store = createStore()

for await (const line of createInterface({ input: process.stdin })) {
  const reply = handleJsonRpc(store, line)
  // ログは標準エラーに出す。標準出力には、応答だけを書く
  if (reply !== undefined) process.stdout.write(`${reply}\n`)
}
