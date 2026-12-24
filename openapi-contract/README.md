# openapi-contract

第13章「OpenAPI」のデモです。仕様から作った型、実際の応答の検査、公開中の仕様との差分の検査を確かめます。認証は省いています。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

- `openapi.yaml`：今の仕様。`released/openapi.yaml` は公開中の仕様の写し
- `npm run generate`：仕様から `src/generated/` を作り直す（Orval。指定は `orval.config.js`）
- `npm test`：実際の応答が仕様のとおりか、生成した型が仕様と一致するかを調べる
- `npm run breaking`：公開中の仕様と比べて、壊れる変更があれば失敗する

生成物が変わらないように、Orval は版を 8.55.0 に固定しています。

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i http://localhost:PORT/events/evt_1
```
