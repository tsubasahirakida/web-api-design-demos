// デモとテストで使うクエリ
import { createHash } from 'node:crypto'

export const LIST = `query EventList {
  upcomingEvents(first: 10) {
    edges { node { title organizer { name } } }
  }
}`

// 浅く見えるが、件数の掛け算で重くなる
export const NESTED = `query Nested($n: Int!) {
  upcomingEvents(first: $n) {
    edges { node { reservations(first: $n) { edges { node { id } } } } }
  }
}`

// 同じ項目を、別名で50回
export const ALIASES = `{
  ${Array.from(
    { length: 50 },
    (_, i) => `a${i}: upcomingEvents(first: 100) { edges { node { title } } }`,
  ).join('\n  ')}
}`

// edges をフラグメントに入れる
export const FRAGMENT = `{ upcomingEvents(first: 100) { ...Page } }
fragment Page on EventConnection {
  edges { node { title organizer { name } } }
}`

// フラグメントが、次のフラグメントを2回ずつ使う（20段）
export const DOUBLING = `{ viewer { ...F0 } }
${Array.from(
  { length: 20 },
  (_, i) => `fragment F${i} on Viewer { ...F${i + 1} ...F${i + 1} }`,
).join('\n')}
fragment F20 on Viewer { reservations(first: 100) { edges { node { id } } } }`

export const hashOf = (query: string) =>
  createHash('sha256').update(query).digest('hex')

// クライアントのビルドで作って、サーバに配る一覧
export const trustedDocuments = new Map(
  [LIST, NESTED].map((query) => [hashOf(query), query]),
)
