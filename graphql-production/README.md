# graphql-production

第16章「GraphQL を公開する前に」のデモです。SQL の回数、実行前のコストの見積もり、量で数えるレート制限、登録したクエリだけを受ける設定、経路ごとの認可を確かめます。DB は `node:sqlite`（メモリ上）です。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i http://localhost:PORT/graphql \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer example-token-usr_1' \
  -d '{"query":"{ upcomingEvents(first: 3) { edges { node { title } } } }"}'
```

トークンと上限の値は例です。
