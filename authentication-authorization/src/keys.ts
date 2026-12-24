// API キーの発行と照合の例。保存するのはハッシュだけ。
// このデモでは、利用者のトークンの代わりにも使う（簡略版）
import { createHash, randomBytes } from 'node:crypto'

const hash = (key: string) => createHash('sha256').update(key).digest('hex')

export function createKeyRing() {
  // ハッシュ -> 持ち主。キーそのものは保存しない
  const owners = new Map<string, string>()

  return {
    // 同じ持ち主が、複数のキーを同時に持てる（入れ替えのため）
    issue(
      userId: string,
      key = `example_key_${randomBytes(32).toString('base64url')}`,
    ) {
      owners.set(hash(key), userId)
      return key // 見せるのは、この1回だけ
    },
    find: (key: string) => owners.get(hash(key)),
    revoke: (key: string) => owners.delete(hash(key)),
  }
}

export type KeyRing = ReturnType<typeof createKeyRing>
