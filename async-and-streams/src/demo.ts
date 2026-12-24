import { randomUUID } from 'node:crypto'
import { createApp, type Options } from './app.js'
import { pollExport, watchExport, type JobView } from './client.js'
import { listen } from './listen.js'

type Server = ReturnType<typeof createApp> & { url: string }

async function run(
  label: string,
  options: Options,
  scenario: (server: Server) => Promise<void>,
) {
  console.log(`\n--- ${label}`)
  const built = createApp({ retryMs: 100, ...options })
  const server = await listen(built.app)
  try {
    await scenario({ ...built, url: server.url })
  } finally {
    built.dropStreams()
    await server.close()
  }
}

async function until(condition: () => boolean, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > end) throw new Error('timeout')
    await new Promise((done) => setTimeout(done, 5))
  }
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function createExport(url: string, key: string = randomUUID()) {
  const res = await fetch(`${url}/events/evt_1/exports`, {
    method: 'POST',
    headers: { 'idempotency-key': `"${key}"` },
  })
  const location = res.headers.get('location') ?? ''
  console.log(
    `POST → ${res.status} Location: ${location} Retry-After: ${res.headers.get('retry-after')}`,
  )
  return { id: location.split('/').pop() ?? '', status: `${url}${location}` }
}

const line = (job: JobView) => `${job.status} ${job.progress}%`

await run('1. 202 を受けて、ポーリングで追う', {}, async (server) => {
  const key = randomUUID()
  const { id, status } = await createExport(server.url, key)
  console.log('202 が届かなかったとして、同じキーで送り直す')
  await createExport(server.url, key)

  const steps = [
    () => server.jobs.start(id),
    () => server.jobs.progress(id, 40),
    () => server.jobs.succeed(id),
  ]
  await pollExport({
    url: status,
    onJob: (job) => console.log(`GET → 200 ${line(job)}`),
    // 実際には待たず、そのかわりにワーカーを1段階進める
    sleep: () => steps.shift()?.(),
  })
  const file = await fetch(`${status}/file`)
  console.log(`GET file → ${file.status} ${file.headers.get('content-type')}`)

  const failed = await createExport(server.url)
  server.jobs.fail(failed.id, '参加者の一覧を読み出せませんでした')
  const res = await fetch(failed.status)
  console.log(`GET → ${res.status} ${await res.text()}`)
})

// SSE を途中で切り、切れている間にジョブを終わらせる
async function cutAndResume(
  server: Server,
  refreshOnOpen: boolean,
): Promise<void> {
  const { id, status } = await createExport(server.url)
  let shown = ''
  const watch = watchExport({
    url: status,
    refreshOnOpen,
    log: console.log,
    onJob: (job) => {
      shown = line(job)
      console.log(`  画面: ${shown}`)
    },
  })
  await until(() => watch.source.readyState === EventSource.OPEN)
  await pause(50)
  server.jobs.start(id)
  server.jobs.progress(id, 40)
  await until(() => shown === 'running 40%')

  console.log('接続を切り、切れている間に 80% → 完了まで進める')
  server.dropStreams()
  server.jobs.progress(id, 80)
  server.jobs.succeed(id)
  const reconnects = () =>
    server.requests.filter((r) => r.includes('/events (Last-Event-ID'))
  await until(() => reconnects().length > 0)
  await pause(200) // 再接続のあとに届くものを待つ
  console.log(`サーバに届いた再接続: ${reconnects()[0]}`)

  const current = (await (await fetch(status)).json()) as JobView
  console.log(`画面: ${shown} / GET で読んだ状態: ${line(current)}`)
  watch.close()
}

await run(
  '2a. サーバが過去のイベントを持たず、読み直しもしない',
  { keepHistory: false },
  (server) => cutAndResume(server, false),
)
await run(
  '2b. サーバが過去のイベントを持っている',
  { keepHistory: true },
  (server) => cutAndResume(server, false),
)
await run(
  '2c. 過去分はないが、接続のたびに GET で読み直す',
  { keepHistory: false },
  (server) => cutAndResume(server, true),
)

await run('3. つなぎ直しに、サーバが 503 を返す', {}, async (server) => {
  const { id, status } = await createExport(server.url)
  const watch = watchExport({
    url: status,
    log: console.log,
    onJob: (job) => console.log(`  画面: ${line(job)}`),
    sleep: () => server.jobs.succeed(id),
  })
  await until(() => watch.source.readyState === EventSource.OPEN)
  server.jobs.start(id)
  await pause(50)
  server.rejectNextStream(503)
  server.dropStreams()
  const result = await watch.outcome
  console.log(`結果: ${result.state}`)
})

// 30秒かかるジョブ。秒ごとのワーカーの進み
function tick(server: Server, id: string, second: number) {
  if (second === 1) server.jobs.start(id)
  if (second === 10) server.jobs.progress(id, 40)
  if (second === 20) server.jobs.progress(id, 80)
  if (second === 30) server.jobs.succeed(id)
}

const countRequests = (server: Server) => {
  const gets = server.requests.filter((r) => r.startsWith('GET'))
  const open = gets.filter((r) => /\/(events|ws)/.test(r)).length
  console.log(
    `要求の数: POST 1、接続 ${open}、状態の GET ${gets.length - open}`,
  )
}

await run('4a. 30秒の処理を待つ: ポーリング', {}, async (server) => {
  const { id, status } = await createExport(server.url)
  let second = 0
  await pollExport({
    url: status,
    sleep: (ms) => {
      for (let i = 0; i < ms / 1000; i += 1) tick(server, id, (second += 1))
    },
  })
  countRequests(server)
})

await run('4b. 30秒の処理を待つ: SSE', {}, async (server) => {
  const { id, status } = await createExport(server.url)
  const watch = watchExport({ url: status })
  await until(() => watch.source.readyState === EventSource.OPEN)
  await pause(50)
  for (let second = 1; second <= 30; second += 1) tick(server, id, second)
  await watch.outcome
  countRequests(server)
})

await run('4c. 30秒の処理を待つ: WebSocket', {}, async (server) => {
  const { id, status } = await createExport(server.url)
  const socket = new WebSocket(`${status.replace('http', 'ws')}/ws`)
  let last = ''
  socket.addEventListener('message', (event) => {
    last = (JSON.parse(String(event.data)) as JobView).status
  })
  await new Promise((done) => socket.addEventListener('open', done))
  await fetch(status) // 接続する前の変化を拾うために、1回読む
  for (let second = 1; second <= 30; second += 1) tick(server, id, second)
  await until(() => last === 'succeeded')
  socket.close()
  countRequests(server)
})

await run('5. WebSocket が切れたとき', {}, async (server) => {
  const { status } = await createExport(server.url)
  const socket = new WebSocket(`${status.replace('http', 'ws')}/ws`)
  await new Promise((done) => socket.addEventListener('open', done))
  const closed = new Promise<CloseEvent>((done) =>
    socket.addEventListener('close', done),
  )
  server.dropSockets()
  console.log(`close の code: ${(await closed).code}`)
  await pause(500)
  const opened = server.requests.filter((r) => r.includes('/ws')).length
  console.log(`500ms 後の接続の要求の数: ${opened}（つなぎ直さない）`)
})
