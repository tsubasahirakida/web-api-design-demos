import { z } from 'zod'

export const newEvent = z.object({
  title: z
    .string({ error: '文字列で指定してください' })
    .min(1, { error: '1文字以上にしてください' }),
  capacity: z
    .int({ error: '整数で指定してください' })
    .positive({ error: '1以上にしてください' }),
  startsAt: z.iso.datetime({
    offset: true,
    error: 'RFC 3339 の日時（例 2027-04-01T19:00:00+09:00）にしてください',
  }),
})

// 誤りの場所を JSON Pointer（RFC 6901）で表す。~ と / は置き換える
const pointer = (path: PropertyKey[]) =>
  '#' +
  path
    .map((key) => '/' + String(key).replaceAll('~', '~0').replaceAll('/', '~1'))
    .join('')

export const toErrors = (error: z.ZodError) =>
  error.issues.map((issue) => ({
    pointer: pointer(issue.path),
    detail: issue.message,
  }))
