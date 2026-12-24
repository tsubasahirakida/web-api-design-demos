// 書き出しのジョブ。デモでは保存がメモリで、処理の進みは外から動かす
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export type Job = {
  id: string
  eventId: string
  status: JobStatus
  progress: number
  version: number // 変わるたびに増やす。古い状態で上書きしないために使う
  expiresAt?: number // 結果を取れる期限（ミリ秒）
  error?: { type: string; title: string; status: number; detail: string }
}

const RESULT_TTL_MS = 24 * 60 * 60 * 1000

export function createJobs(now: () => number) {
  const jobs = new Map<string, Job>()
  const history = new Map<string, Job[]>()
  const listeners = new Map<string, Set<(job: Job) => void>>()

  function update(id: string, change: Partial<Job>) {
    const current = jobs.get(id)
    if (!current) throw new Error(`no job: ${id}`)
    const next = { ...current, ...change, version: current.version + 1 }
    jobs.set(id, next)
    history.get(id)?.push(next)
    listeners.get(id)?.forEach((listener) => listener(next))
  }

  return {
    create(eventId: string): Job {
      const id = `exp_${jobs.size + 1}`
      const job: Job = {
        id,
        eventId,
        status: 'queued',
        progress: 0,
        version: 1,
      }
      jobs.set(id, job)
      history.set(id, [job])
      return job
    },
    get: (id: string) => jobs.get(id),
    history: (id: string) => history.get(id) ?? [],
    subscribe(id: string, listener: (job: Job) => void) {
      const set = listeners.get(id) ?? new Set()
      listeners.set(id, set.add(listener))
      return () => set.delete(listener)
    },
    // ここからは、ワーカー（裏で処理するプログラム）の代わり
    start: (id: string) => update(id, { status: 'running' }),
    progress: (id: string, progress: number) => update(id, { progress }),
    succeed: (id: string) =>
      update(id, {
        status: 'succeeded',
        progress: 100,
        expiresAt: now() + RESULT_TTL_MS,
      }),
    fail: (id: string, detail: string) =>
      update(id, {
        status: 'failed',
        error: {
          type: 'https://example.com/problems/export-failed',
          title: 'Export failed',
          status: 500,
          detail,
        },
      }),
  }
}
