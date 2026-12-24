# retries-and-idempotency-key

第8章「再送」のデモです。サーバが予約を作ったあとで応答を失わせ、送り直したときの予約の数を、冪等キーの有無で比べます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。`npm run dev` のサーバは、冪等キーが必須です。

```bash
npm run dev
curl -i -X POST http://localhost:PORT/events/evt_2/reservations \
  -H 'content-type: application/json' \
  -H 'idempotency-key: "8e03978e-40d5-43e8-bc93-6894a57f9324"' \
  -d '{"userId":"usr_1"}'
```

`https://example.com/problems/...` は、例として書いた URI です。
