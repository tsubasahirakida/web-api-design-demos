# async-and-streams

第19章「時間のかかる処理」のデモです。参加者一覧の書き出しを 202 で受け付け、ポーリング、SSE、WebSocket で状態を追います。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

クライアントは、Node.js の `EventSource` と `WebSocket` を使います。Node.js 26 の `EventSource` は実験的な機能なので、`npm run demo` では `--experimental-eventsource` を付けています。

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。ジョブは3秒ごとに1段階進みます。

```bash
npm run dev
curl -i -X POST http://localhost:PORT/events/evt_1/exports -H 'idempotency-key: "8e03978e-40d5-43e8-bc93-6894a57f9324"'
curl -i http://localhost:PORT/exports/exp_1
curl -N http://localhost:PORT/exports/exp_1/events
```

認証と認可は省いています。保存はメモリです。`https://example.com/problems/...` は、例として書いた URI です。
