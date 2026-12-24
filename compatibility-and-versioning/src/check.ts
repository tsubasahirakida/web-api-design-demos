// 変更ごとに古いクライアントを動かし、正しい画面と比べる
import { createChangedApp, type Change } from './changes.js'
import { listen } from './listen.js'
import { runOldClient, type Screen } from './old-client.js'

export const correct: Screen = {
  detail: '受付中 残り8',
  next: 'API 設計の勉強会',
  count: 3,
  attendees: '参加者 1人',
  reserve: '予約できた',
}

type Case = {
  change: Change
  label: string
  strict?: boolean
  // 正しい画面が、変更前と違う場合
  expected?: Partial<Screen>
  // 古いクライアントより先に、新しいクライアントが送る予約
  newClientSends?: object
}

export const cases: Case[] = [
  { change: 'add-response-field', label: '応答に項目を足す' },
  {
    change: 'add-response-field',
    label: '応答に項目を足す（知らない項目を拒む）',
    strict: true,
  },
  { change: 'remove-response-field', label: '応答の項目を消す' },
  { change: 'change-type', label: '応答の型を変える' },
  { change: 'nullable-response', label: '応答が null になりうる' },
  {
    change: 'add-response-value',
    label: '応答の値の種類を足す',
    expected: { detail: '満席 残り0' },
  },
  { change: 'add-optional-request', label: '要求に任意の項目を足す' },
  { change: 'add-required-request', label: '要求に必須の項目を足す' },
  { change: 'accept-more-values', label: '要求だけの項目で、値を増やす' },
  {
    change: 'accept-stored-value',
    label: '応答にも出る項目で、値を増やす',
    newClientSends: { attendance: 'online' },
    expected: { attendees: '参加者 2人' },
  },
  { change: 'tighten-request', label: '要求の制限を厳しくする' },
  { change: 'change-default-order', label: '既定の並び順を変える' },
  { change: 'lower-default-limit', label: '省略時の件数を減らす' },
]

const keys = ['detail', 'next', 'count', 'attendees', 'reserve'] as const

export async function check(item: Case) {
  const { change, strict, expected, newClientSends } = item
  const server = await listen(createChangedApp(change))
  try {
    if (newClientSends) {
      const sent = await fetch(`${server.url}/events/evt_1/reservations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(newClientSends),
      })
      await sent.body?.cancel()
    }
    const actual = await runOldClient(server.url, { strict })
    const want: Screen = { ...correct, ...expected }
    const wrong = keys
      .filter((key) => actual[key] !== want[key])
      .map((key) => `${actual[key]}`)
    return wrong.length === 0 ? '壊れない' : `壊れる（${wrong.join('、')}）`
  } finally {
    await server.close()
  }
}
