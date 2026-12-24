import { Hono } from 'hono'

// この本の応答の形
export const event = {
  id: '9007199254740993', // ID は文字列
  title: '型の勉強会',
  startsAt: '2027-04-01T19:00:00+09:00', // 未来の予定は、現地の日時と
  timeZone: 'Asia/Tokyo', // タイムゾーン名の両方を持つ
  registrationDeadline: '2027-03-31', // 日付だけの値
  durationMinutes: 90, // 単位は名前に入れる
  fee: { amount: 1500, currency: 'JPY' }, // 最小単位の整数と通貨
  createdAt: '2026-12-24T03:00:00Z', // 起きた時刻は UTC
  cancelledAt: null, // 中止していない。項目は省かない
}

// 新しいサーバでは、status に waitlisted が増える
export function createApp(
  options: { waitlist: boolean } = { waitlist: false },
) {
  return (
    new Hono()
      // 64ビット整数を使う言語のサーバが、ID を数値で返す様子
      .get('/legacy/events/1', (c) =>
        c.body('{"id":9007199254740993,"title":"型の勉強会"}', 200, {
          'content-type': 'application/json',
        }),
      )
      .get('/events/1', (c) => c.json(event))
      .get('/reservations/rsv_1', (c) =>
        c.json({
          id: 'rsv_1',
          status: options.waitlist ? 'waitlisted' : 'reserved',
        }),
      )
  )
}
