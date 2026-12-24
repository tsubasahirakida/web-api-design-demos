// 仕様の読み込み。デモは、仕様の一部を変えた写しを作る
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

type Schema = {
  type?: string
  required?: string[]
  enum?: string[]
  properties?: Record<string, Schema>
  additionalProperties?: boolean
  [key: string]: unknown
}

export type Spec = {
  openapi: string
  info: { title: string; version: string }
  paths: Record<
    string,
    Record<
      string,
      { responses: Record<string, unknown>; [key: string]: unknown }
    >
  >
  components: {
    schemas: Record<string, Schema>
    responses: Record<string, unknown>
    [key: string]: unknown
  }
}

export const specPath = new URL('../openapi.yaml', import.meta.url)

// リポジトリの仕様は自分で書いたもの。外から来る値ではないので、as で型を付ける
export const loadSpec = (path: URL = specPath) =>
  parse(readFileSync(path, 'utf8')) as Spec
