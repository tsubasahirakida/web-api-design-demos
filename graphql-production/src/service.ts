// 業務の層。誰が何を読めるかは、ここで決める（resolver に書かない）
import DataLoader from 'dataloader'
import { GraphQLError } from 'graphql'
import { z } from 'zod'
import type { Db } from './db.js'

const userRow = z.object({ id: z.string(), name: z.string() })
const eventRow = z.object({
  id: z.string(),
  title: z.string(),
  starts_at: z.string(),
  organizer_id: z.string(),
})
const reservationRow = z.object({
  id: z.string(),
  event_id: z.string(),
  user_id: z.string(),
  status: z.enum(['RESERVED', 'CANCELLED']),
})

export type UserRow = z.infer<typeof userRow>
export type EventRow = z.infer<typeof eventRow>
export type ReservationRow = z.infer<typeof reservationRow>

// ID の一覧をまとめて読み、ID と同じ順で返す
function loaderOf<T extends { id: string }>(
  db: Db,
  schema: z.ZodType<T>,
  table: 'users' | 'events',
) {
  // table はコードで固定した名前で、外から来る値ではない
  return new DataLoader<string, T | undefined>((ids) => {
    const rows = db.all(
      schema,
      `SELECT * FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids),
    )
    const byId = new Map(rows.map((row) => [row.id, row]))
    return Promise.resolve(ids.map((id) => byId.get(id)))
  })
}

// 要求ごとに作る。共有すると、ある要求で読んだ結果が別の人に返る
export function createService(
  db: Db,
  viewerId: string,
  options: { dataLoader: boolean },
) {
  const users = loaderOf(db, userRow, 'users')
  const events = loaderOf(db, eventRow, 'events')
  const one = <T>(rows: T[]) => rows[0]

  const user = async (id: string) => {
    const found = options.dataLoader
      ? await users.load(id)
      : one(db.all(userRow, 'SELECT * FROM users WHERE id = ?', id))
    if (!found) throw new Error(`user not found: ${id}`)
    return found
  }

  const event = async (id: string) => {
    const found = options.dataLoader
      ? await events.load(id)
      : one(db.all(eventRow, 'SELECT * FROM events WHERE id = ?', id))
    if (!found) throw new Error(`event not found: ${id}`)
    return found
  }

  // 本人か、その勉強会の主催者だけが読める。条件は SQL に入れる（第10章）
  const reservation = (id: string) =>
    one(
      db.all(
        reservationRow,
        `SELECT r.* FROM reservations r JOIN events e ON e.id = r.event_id
         WHERE r.id = ? AND (r.user_id = ? OR e.organizer_id = ?)`,
        id,
        viewerId,
        viewerId,
      ),
    )

  return {
    viewerId,
    user,
    event,
    reservation,
    findEvent: (id: string) =>
      one(db.all(eventRow, 'SELECT * FROM events WHERE id = ?', id)),
    // (starts_at, id) の次から limit 件（第7章）
    eventsAfter: (after: [string, string], limit: number) =>
      db.all(
        eventRow,
        `SELECT * FROM events WHERE (starts_at, id) > (?, ?)
         ORDER BY starts_at, id LIMIT ?`,
        ...after,
        limit,
      ),
    eventReservationsAfter(of: EventRow, after: string, limit: number) {
      if (of.organizer_id !== viewerId) {
        throw new GraphQLError('主催者だけが読めます', {
          extensions: { code: 'FORBIDDEN' },
        })
      }
      return db.all(
        reservationRow,
        `SELECT * FROM reservations WHERE event_id = ? AND id > ?
         ORDER BY id LIMIT ?`,
        of.id,
        after,
        limit,
      )
    },
    myReservationsAfter: (after: string, limit: number) =>
      db.all(
        reservationRow,
        `SELECT * FROM reservations WHERE user_id = ? AND id > ?
         ORDER BY id LIMIT ?`,
        viewerId,
        after,
        limit,
      ),
    // 取り消せるのは本人だけ
    cancel(id: string) {
      const changed = db.run(
        `UPDATE reservations SET status = 'CANCELLED'
         WHERE id = ? AND user_id = ? AND status = 'RESERVED'`,
        id,
        viewerId,
      )
      const found = reservation(id)
      if (!found) return { kind: 'not-found' as const }
      if (found.user_id !== viewerId) return { kind: 'forbidden' as const }
      return changed === 1
        ? { kind: 'cancelled' as const, reservation: found }
        : { kind: 'already-cancelled' as const }
    },
  }
}

export type Service = ReturnType<typeof createService>
