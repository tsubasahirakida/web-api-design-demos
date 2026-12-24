// 「別の利用者のトークンで、同じ操作を試す」ための操作の一覧。
// route は、app.ts に登録したパス。一覧の漏れをテストで見つける
type Operation = {
  name: string
  method: string
  route: string
  path: string
  headers?: Record<string, string>
  body?: string
}

export const operations: Operation[] = [
  {
    name: '予約を読む',
    method: 'GET',
    route: '/reservations/:id',
    path: '/reservations/rsv_1',
  },
  {
    name: '利用者の予約の一覧',
    method: 'GET',
    route: '/users/:userId/reservations',
    path: '/users/usr_1/reservations',
  },
  {
    name: '勉強会の予約の一覧',
    method: 'GET',
    route: '/events/:eventId/reservations',
    path: '/events/evt_1/reservations',
  },
  {
    name: '書き出しを作る',
    method: 'POST',
    route: '/events/:eventId/exports',
    path: '/events/evt_1/exports',
  },
  {
    name: '書き出しを読む',
    method: 'GET',
    route: '/exports/:exportId',
    path: '/exports/exp_1',
  },
  {
    name: '編集用の内容を読む',
    method: 'GET',
    route: '/events/:eventId/settings',
    path: '/events/evt_1/settings',
  },
  {
    name: '編集用の内容を更新する',
    method: 'PATCH',
    route: '/events/:eventId/settings',
    path: '/events/evt_1/settings',
    headers: {
      'content-type': 'application/merge-patch+json',
      'if-match': '"v1"',
    },
    body: '{"description":"変更"}',
  },
  {
    name: '予約を取り消す',
    method: 'POST',
    route: '/reservations/:id/cancel',
    path: '/reservations/rsv_1/cancel',
  },
]
