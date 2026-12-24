import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { z } from 'zod'

// カーソルに入れる値：最後に返した行の位置と、そのときの絞り込み条件
const position = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  id: z.string(),
  titleContains: z.string(),
  minCapacity: z.int(),
})

export type Position = z.infer<typeof position>

// 暗号化して、クライアントには読めず、書き換えられない文字列にする。
// 鍵は、すべてのサーバで同じものを使い、再起動しても保つ必要がある
export function createCursorCodec(key: Buffer = randomBytes(32)) {
  return {
    encode(value: Position): string {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const data = Buffer.concat([
        cipher.update(JSON.stringify(value), 'utf8'),
        cipher.final(),
      ])
      return Buffer.concat([iv, cipher.getAuthTag(), data]).toString(
        'base64url',
      )
    },

    // 壊れた値や、書き換えられた値は undefined
    decode(text: string): Position | undefined {
      try {
        const bytes = Buffer.from(text, 'base64url')
        const decipher = createDecipheriv(
          'aes-256-gcm',
          key,
          bytes.subarray(0, 12),
          { authTagLength: 16 },
        )
        decipher.setAuthTag(bytes.subarray(12, 28))
        const json = Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString('utf8')
        return position.parse(JSON.parse(json))
      } catch {
        return undefined
      }
    },
  }
}
