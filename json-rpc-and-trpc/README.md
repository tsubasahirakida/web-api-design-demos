# json-rpc-and-trpc

第18章「JSON-RPC と tRPC」のデモです。tRPC の通信を REST と比べ、古いクライアントを変更後のサーバに当て、JSON-RPC を HTTP と標準入出力で呼びます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは `npm run dev` で起動し、表示されたポートを呼びます。

- `src/router.ts` が変更前、`src/router-v2.ts` が変更後のサーバです
- `type-check/client.ts` は、型エラーになることを見せるファイルです
