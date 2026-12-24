import { createApp, type Shape } from './app.js'
import { listen } from './listen.js'
import { runOldClient } from './old-client.js'
import { runValidatingClient } from './validating-client.js'

// サーバを起動し、クライアントを1回動かして、停止する
async function run(
  label: string,
  shape: Shape,
  client: (baseUrl: string) => Promise<void>,
) {
  const server = await listen(createApp(shape))
  try {
    console.log(`\n--- ${label}`)
    await client(server.url)
  } finally {
    await server.close()
  }
}

await run('1. 変更前のサーバ + 古いクライアント', 'original', runOldClient)
await run('2. 項目名を変えた + 古いクライアント', 'renamed', runOldClient)
await run('3. 両方の項目を返す + 古いクライアント', 'both', runOldClient)
await run(
  '4. 項目名を変えた + 検証するクライアント',
  'renamed',
  runValidatingClient,
)
