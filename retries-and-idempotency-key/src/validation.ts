import type { z } from 'zod'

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
