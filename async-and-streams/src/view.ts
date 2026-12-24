import type { Job } from './jobs.js'

export const finished = (status: string) =>
  status === 'succeeded' || status === 'failed'

// 状態の URL と SSE・WebSocket で、同じ形を返す
export const toView = (job: Job) => ({
  id: job.id,
  status: job.status,
  // 知らない status が増えても、読み続けるかを判断できるようにする
  finished: finished(job.status),
  progress: job.progress,
  version: job.version,
  ...(job.status === 'succeeded'
    ? {
        result: { url: `/exports/${job.id}/file` },
        expiresAt: new Date(job.expiresAt ?? 0).toISOString(),
      }
    : {}),
  ...(job.error ? { error: job.error } : {}),
})
