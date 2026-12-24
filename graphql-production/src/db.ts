// この章のデータ。node:sqlite のメモリ上の DB で、実行した SQL を記録する
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { z } from 'zod'

export function createDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      organizer_id TEXT NOT NULL REFERENCES users (id)
    );
    CREATE TABLE reservations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events (id),
      user_id TEXT NOT NULL REFERENCES users (id),
      status TEXT NOT NULL
    );
  `)

  const addUser = db.prepare('INSERT INTO users VALUES (?, ?)')
  addUser.run('usr_1', '佐藤')
  addUser.run('usr_2', '田中')
  const addEvent = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)')
  // 主催者が10人いる勉強会を10件
  for (let n = 1; n <= 10; n += 1) {
    const day = String(n).padStart(2, '0')
    addUser.run(`org_${n}`, `主催者${n}`)
    addEvent.run(
      `evt_${n}`,
      `勉強会${n}`,
      `2027-04-${day}T10:00:00Z`,
      `org_${n}`,
    )
  }
  const addReservation = db.prepare(
    'INSERT INTO reservations VALUES (?, ?, ?, ?)',
  )
  addReservation.run('rsv_1', 'evt_1', 'usr_1', 'RESERVED')
  addReservation.run('rsv_2', 'evt_1', 'usr_2', 'RESERVED')

  const log: string[] = []

  // 行は、使う前に形を確かめる
  function all<T>(
    schema: z.ZodType<T>,
    sql: string,
    ...params: SQLInputValue[]
  ): T[] {
    log.push(sql)
    return db
      .prepare(sql)
      .all(...params)
      .map((row) => schema.parse(row))
  }
  function run(sql: string, ...params: SQLInputValue[]) {
    log.push(sql)
    return Number(db.prepare(sql).run(...params).changes)
  }

  return { all, run, log }
}

export type Db = ReturnType<typeof createDb>
