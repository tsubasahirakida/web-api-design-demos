# four-styles-side-by-side

第2章「同じ予約を4つの形式で呼ぶ」のデモです。REST、GraphQL、JSON-RPC、gRPC で同じ操作を呼び、途中に置いた記録係が見た通信を並べます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示されたポートを呼びます。gRPC は別のポートで、HTTP/2（TLS なし）です。

```bash
npm run dev
```

`src/gen/` は `proto/` から生成したコードです。`.proto` を変えたら `npm run generate` で作り直します。
