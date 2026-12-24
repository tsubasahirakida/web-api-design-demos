import { z } from 'zod'

// status は知らない値も受け付ける（第12章）。終わったかは finished で決める
const jobSchema = z.object({
  id: z.string(),
  status: z.string(),
  finished: z.boolean(),
  progress: z.number(),
  version: z.number(),
})
export type JobView = z.infer<typeof jobSchema>

export type Outcome =
  | { state: 'done'; job: JobView }
  | { state: 'unrecognized'; job: JobView } // 終わったが、知らない状態
  | { state: 'stopped'; status: number } // 送り直しても直らない
  | { state: 'unknown' } // まだ終わっていないかもしれない

export type PollOptions = {
  url: string
  onJob?: (job: JobView) => void
  maxWaitMs?: number
  sleep?: (ms: number) => void | Promise<void>
  now?: () => number
  timeoutMs?: number // 1回の要求の時間切れ
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const outcomeOf = (job: JobView): Outcome =>
  job.status === 'succeeded' || job.status === 'failed'
    ? { state: 'done', job }
    : { state: 'unrecognized', job }

// 時間切れは、本文を読み終えるまでにかかる
async function readJob(url: string, timeoutMs = 10_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  const job = res.ok ? jobSchema.parse(await res.json()) : undefined
  return { res, job }
}

const hopeless = (status: number) => [401, 403, 404, 410].includes(status)

export async function pollExport(options: PollOptions): Promise<Outcome> {
  const { url, onJob, maxWaitMs = 10 * 60_000, timeoutMs } = options
  const { sleep = wait, now = Date.now } = options
  const started = now()
  for (;;) {
    // 応答なし、時間切れ、本文の切れ、429・5xx は、待って読み直す
    const read = await readJob(url, timeoutMs).catch(() => undefined)
    const job = read?.job
    if (job) {
      onJob?.(job)
      if (job.finished) return outcomeOf(job)
    } else if (read && hopeless(read.res.status)) {
      return { state: 'stopped', status: read.res.status }
    }
    const seconds = Number(read?.res.headers.get('retry-after') ?? 2)
    const ms = (Number.isFinite(seconds) ? Math.max(1, seconds) : 2) * 1000
    // 上限は、要求にかかった時間も含めた、開始からの経過で測る
    if (now() - started + ms > maxWaitMs) return { state: 'unknown' }
    await sleep(ms)
  }
}

export type WatchOptions = PollOptions & {
  // 接続（再接続）のたびに、状態を読み直すか
  refreshOnOpen?: boolean
  // 何も届かなくても、この間隔で状態を読む
  safetyMs?: number
  log?: (line: string) => void
}

export function watchExport(options: WatchOptions) {
  const {
    url,
    onJob,
    refreshOnOpen = true,
    safetyMs = 30_000,
    log = () => {},
  } = options
  const source = new EventSource(`${url}/events`)
  let version = 0
  let settled = false

  let safety: ReturnType<typeof setInterval> | undefined

  // 画面を離れるときなどに呼ぶ
  const close = () => {
    clearInterval(safety)
    source.close() // 閉じないと、サーバが終えたあともつなぎ直す
  }

  const outcome = new Promise<Outcome>((resolve) => {
    const settle = (result: Outcome) => {
      if (settled) return
      settled = true
      close()
      resolve(result)
    }
    const apply = (job: JobView) => {
      if (settled || job.version <= version) return // 古い状態は捨てる
      version = job.version
      onJob?.(job)
      if (job.finished) settle(outcomeOf(job))
    }
    const refresh = async () => {
      // 読めなかった分は、次の safety の回で読み直す
      const read = await readJob(url, options.timeoutMs).catch(() => undefined)
      if (read?.job) apply(read.job)
      else if (read && hopeless(read.res.status)) {
        settle({ state: 'stopped', status: read.res.status })
      }
    }
    safety = setInterval(() => void refresh(), safetyMs)

    source.addEventListener('open', () => {
      log('  SSE: 接続した')
      if (refreshOnOpen) void refresh()
    })
    source.addEventListener('job', (event) => {
      try {
        apply(jobSchema.parse(JSON.parse(String(event.data))))
      } catch {
        void refresh() // 読めないイベントは捨てて、GET で確かめる
      }
    })
    source.addEventListener('error', () => {
      if (source.readyState !== EventSource.CLOSED) {
        log('  SSE: 切れた。EventSource が自動でつなぎ直す')
        return
      }
      // 200 以外の応答を受けた EventSource は、つなぎ直さない
      log('  SSE: 失敗が確定した。ポーリングに切り替える')
      close()
      void pollExport({ ...options, onJob: apply })
        .then(settle)
        .catch(() => settle({ state: 'unknown' }))
    })
  })

  return { outcome, close, source }
}
