import {
  createApp,
  createSeededTokens,
  exampleToken,
  type Options,
} from './app.js'
import { operations } from './client.js'
import { listen } from './listen.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

const auth = (userId: string) => ({
  authorization: `Bearer ${exampleToken(userId)}`,
})

console.log(
  '\n--- 1. usr_2（別の参加者）のトークンで、usr_1 と主催者の操作を呼ぶ',
)
const results: string[][] = []
for (const checkOwner of [false, true]) {
  await run({ checkOwner }, async (url) => {
    for (const [i, op] of operations.entries()) {
      const res = await fetch(`${url}${op.path}`, {
        method: op.method,
        headers: { ...auth('usr_2'), ...op.headers },
        body: op.body,
      })
      results[i] ??= [`${op.name}（${op.method} ${op.path}）`]
      results[i].push(String(res.status))
    }
  })
}
console.log('操作 | 認証だけ | 持ち主を確認')
for (const row of results) console.log(row.join(' | '))

console.log('\n--- 2. 401、404、403 の分け方（持ち主を確認するサーバ）')
await run({}, async (url) => {
  const call = async (
    who: string,
    method: string,
    path: string,
    headers: Record<string, string>,
  ) => {
    const res = await fetch(`${url}${path}`, { method, headers })
    const challenge = res.headers.get('www-authenticate')
    console.log(
      `${who}: ${method} ${path} -> ${res.status}${challenge ? `  WWW-Authenticate: ${challenge}` : ''}`,
    )
  }
  await call('トークンなし', 'GET', '/reservations/rsv_1', {})
  await call('誤ったトークン', 'GET', '/reservations/rsv_1', {
    authorization: 'Bearer example_token_wrong',
  })
  await call('別の主催者', 'GET', '/reservations/rsv_1', auth('usr_4'))
  await call('ない予約', 'GET', '/reservations/rsv_999', auth('usr_4'))
  await call('この勉強会の主催者', 'GET', '/reservations/rsv_1', auth('usr_3'))
  await call(
    'この勉強会の主催者',
    'POST',
    '/reservations/rsv_1/cancel',
    auth('usr_3'),
  )
})

console.log('\n--- 3. organizerId を含む PATCH（送るのは今の主催者 usr_3）')
for (const allowList of [false, true]) {
  console.log(
    allowList ? '[許す項目だけを受け取る]' : '[届いた JSON を保存する]',
  )
  await run({ allowList }, async (url) => {
    const path = `${url}/events/evt_1/settings`
    const read = await fetch(path, { headers: auth('usr_3') })
    const body = { title: 'API 設計の勉強会', organizerId: 'usr_2' }
    const res = await fetch(path, {
      method: 'PATCH',
      headers: {
        ...auth('usr_3'),
        'content-type': 'application/merge-patch+json',
        'if-match': read.headers.get('etag') ?? '',
      },
      body: JSON.stringify(body),
    })
    console.log(`PATCH ${JSON.stringify(body)}`)
    console.log(`  -> ${res.status} ${await res.text()}`)
    for (const user of ['usr_3', 'usr_2']) {
      const after = await fetch(path, { headers: auth(user) })
      console.log(`  ${user} が編集用の内容を読む -> ${after.status}`)
    }
  })
}

console.log('\n--- 4. HTTP で届いたトークンを失効させる')
const tokens = createSeededTokens()
// 入れ替えのために、同じ利用者にもう1つ発行しておく
tokens.issue('usr_1', 'example_token_usr_1_next')
await run({ tokens }, async (url) => {
  const call = async (label: string, token: string, proto: string) => {
    const res = await fetch(`${url}/reservations/rsv_1`, {
      headers: {
        authorization: `Bearer ${token}`,
        'x-forwarded-proto': proto,
      },
    })
    console.log(`${label} -> ${res.status}`)
  }
  await call('HTTP で、正しいトークン', exampleToken('usr_1'), 'http')
  await call('HTTP で、誤ったトークン', 'example_token_wrong', 'http')
  await call('HTTPS で、同じトークン', exampleToken('usr_1'), 'https')
  await call('HTTPS で、もう1つのトークン', 'example_token_usr_1_next', 'https')
})
