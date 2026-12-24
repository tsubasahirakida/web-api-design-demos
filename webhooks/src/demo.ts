import { createApp, type Options } from './app.js'
import { listen } from './listen.js'
import { createMessage, createSender, SCHEDULE_SECONDS } from './sender.js'
import { sign, verify } from './signature.js'

// 例の鍵。デモ用と分かる値（base64 を戻すと読める）
const OLD_SECRET = `whsec_${Buffer.from('demo-only-old-secret-do-not-use').toString('base64')}`
const NEW_SECRET = `whsec_${Buffer.from('demo-only-new-secret-do-not-use').toString('base64')}`

// 進めたい分だけ進める時計
const START = Date.parse('2026-12-24T09:00:00Z')
let time = START
const now = () => time
const advance = (seconds: number) => (time += seconds * 1000)

const created = () =>
  createMessage('msg_1', 'reservation.created', '2026-12-24T09:00:00Z', {
    reservationId: 'rsv_1',
    status: 'confirmed',
    version: 1,
  })
const cancelled = () =>
  createMessage('msg_2', 'reservation.cancelled', '2026-12-24T09:01:00Z', {
    reservationId: 'rsv_1',
    status: 'cancelled',
    version: 2,
  })

type Receiver = ReturnType<typeof createApp> & { url: string }

async function run(
  label: string,
  options: Omit<Options, 'secrets'> & { secrets?: string[] },
  scenario: (receiver: Receiver) => Promise<void>,
) {
  console.log(`\n--- ${label}`)
  time = START
  const receiver = createApp({ secrets: [OLD_SECRET], now, ...options })
  const server = await listen(receiver.app)
  try {
    await scenario({ ...receiver, url: `${server.url}/webhooks` })
  } finally {
    await server.close()
  }
}

// 閉じたばかりのポート。受け手が止まっている状態の代わり
const stopped = await listen(createApp({ secrets: [OLD_SECRET] }).app)
await stopped.close()
const DOWN_URL = `${stopped.url}/webhooks`

const senderTo = (url: string, secrets = () => [OLD_SECRET]) =>
  createSender({ url, secrets, now, log: console.log })

const show = (receiver: Receiver) => {
  const state = receiver.db.reservations.get('rsv_1')
  console.log(
    `受け手の予約: ${state ? `${state.status} (版${state.version})` : 'なし'}`,
  )
  console.log(`送ったメール: ${receiver.db.mails.join(' / ') || 'なし'}`)
}

// 1. 処理のあとで応答が失われる
async function lostResponse(label: string, options: Partial<Options>) {
  await run(
    label,
    { loseResponses: 1, checkVersion: false, ...options },
    async (receiver) => {
      const sender = senderTo(receiver.url)
      const message = created()
      await sender.attempt(message)
      advance(SCHEDULE_SECONDS[1])
      await sender.attempt(message)
      receiver.processPending()
      show(receiver)
    },
  )
}
await lostResponse('1a. ID を記録しない', { dedupe: false })
await lostResponse('1b. webhook-id を記録する', {})

// 2. 予約の通知が失敗して、取り消しの通知が先に届く
async function outOfOrder(label: string, options: Partial<Options>) {
  await run(label, options, async (receiver) => {
    const down = senderTo(DOWN_URL)
    const up = senderTo(receiver.url)
    const first = created()
    await down.attempt(first)
    await up.attempt(cancelled())
    receiver.processPending()
    advance(SCHEDULE_SECONDS[1])
    await up.attempt(first)
    receiver.processPending()
    show(receiver)
  })
}
await outOfOrder('2a. 版を比べない', { checkVersion: false })
await outOfOrder('2b. 版を比べる', {})

// 3. 処理を後に回して、落ちる
await run(
  '3a. 2xx を返してから、メモリの上で処理する',
  { mode: 'memory' },
  async (receiver) => {
    const message = created()
    await senderTo(receiver.url).attempt(message)
    console.log(`送り手の記録: ${message.state}`)
    // ここでプロセスが落ちる。db だけが残り、待ち行列は消える
    const restarted = createApp({ secrets: [OLD_SECRET], db: receiver.db })
    restarted.processPending()
    show({ ...restarted, url: receiver.url })
  },
)
await run('3b. 通知を保存してから 2xx を返す', {}, async (receiver) => {
  const message = created()
  await senderTo(receiver.url).attempt(message)
  console.log(`送り手の記録: ${message.state}`)
  const restarted = createApp({ secrets: [OLD_SECRET], db: receiver.db })
  restarted.processPending()
  show({ ...restarted, url: receiver.url })
})

async function failedProcessing(label: string, options: Partial<Options>) {
  await run(label, { failProcessing: 1, ...options }, async (receiver) => {
    const sender = senderTo(receiver.url)
    const message = created()
    await sender.attempt(message)
    receiver.processPending()
    advance(SCHEDULE_SECONDS[1])
    if (message.state !== 'delivered') await sender.attempt(message)
    receiver.processPending()
    show(receiver)
  })
}
await failedProcessing('3c. ID を先に記録して、その場の処理が失敗する', {
  mode: 'inline',
})
await failedProcessing('3d. 通知を保存して、後の処理が失敗する', {})

// 4. 署名と時刻
console.log('\n--- 4. 署名と時刻')
// 日本語を \uXXXX で書く送り手（Python の json.dumps の既定がこの形）
const raw = '{"type":"example","title":"\\u52c9\\u5f37\\u4f1a"}'
const timestamp = Math.floor(now() / 1000)
const signatures = sign(OLD_SECRET, 'msg_9', timestamp, raw)
const check = (body: string, at = now()) =>
  verify({
    secrets: [OLD_SECRET],
    id: 'msg_9',
    timestamp: String(timestamp),
    signatures,
    body,
    now: at,
  })
console.log(`届いた本文のまま: ${check(raw)}`)
const rewritten = JSON.stringify(JSON.parse(raw))
console.log(`作り直した本文 ${rewritten}: ${check(rewritten)}`)
console.log(`同じ要求を10分後に送り付ける: ${check(raw, now() + 10 * 60_000)}`)

await run('5. 受け手が長く止まっていた', {}, async (receiver) => {
  const down = senderTo(DOWN_URL)
  const message = created()
  for (const seconds of SCHEDULE_SECONDS.slice(0, 8)) {
    advance(seconds)
    await down.attempt(message)
  }
  advance(SCHEDULE_SECONDS[8])
  const hours = ((now() - START) / 3_600_000).toFixed(1)
  console.log(`受け手が直ったあと（最初の送信から${hours}時間後）`)
  const last = await senderTo(receiver.url).attempt(message)
  console.log(
    `その回の webhook-timestamp: ${new Date(last.timestamp * 1000).toISOString()}`,
  )
  console.log(
    `本文の timestamp: ${(JSON.parse(message.body) as { timestamp: string }).timestamp}`,
  )
})

// 6. 鍵の入れ替え。送り手は新旧の両方で署名する
for (const [label, secrets] of [
  ['6a. 古い鍵だけの受け手', [OLD_SECRET]],
  ['6b. 新しい鍵に替えた受け手', [NEW_SECRET]],
] as const) {
  await run(label, { secrets: [...secrets] }, async (receiver) => {
    await senderTo(receiver.url, () => [NEW_SECRET, OLD_SECRET]).attempt(
      created(),
    )
  })
}
await run(
  '6c. 移行の期間が終わっても、古い鍵のままの受け手',
  {},
  async (receiver) => {
    await senderTo(receiver.url, () => [NEW_SECRET]).attempt(created())
  },
)
