# api-is-a-promise

第1章「API は約束」のデモです。応答の項目名を変えると、古いクライアントの表示がどうなるかを確かめます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で応答を見るときは、`SHAPE`（`original`、`renamed`、`both`）を指定して起動し、表示された URL を呼びます。

```bash
SHAPE=renamed npm run dev
```
