# grpc-and-protobuf

第17章「gRPC と Protocol Buffers」のデモです。項目番号を変えたサーバを古いクライアントで読み、`buf breaking`、期限切れ、Connect の呼び出しを試します。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された Connect の URL を呼びます。

```bash
npm run dev
curl -H 'Content-Type: application/json' \
  -d '{"eventId":"evt_2"}' \
  <URL>/booking.v1.BookingService/GetEvent
```

- `proto/` は現在の定義、`released/` は公開中の写し、`variants/` は変更案です
- `src/gen/` と `src/gen-variants/` は生成したコードです。`.proto` を変えたら `npm run generate` で作り直します
- `npm run breaking` は、`proto/` を `released/` と比べます
