// 実際の応答が、仕様のとおりかを調べる
import { Ajv2020 } from 'ajv/dist/2020.js'
import type { Spec } from './spec.js'

type Response_ = {
  content?: Record<string, { schema?: object }>
  $ref?: string
}

// テストのときだけ、書いていない項目を許さないようにした写しを作る
export function closed(spec: Spec): Spec {
  const copy = structuredClone(spec)
  for (const schema of Object.values(copy.components.schemas)) {
    if (schema.properties) schema.additionalProperties = false
  }
  return copy
}

export async function checkResponse(
  spec: Spec,
  operation: { path: string; method: string },
  res: Response,
): Promise<string[]> {
  const found =
    spec.paths[operation.path]?.[operation.method]?.responses[res.status]
  let response = found as Response_ | undefined
  if (response?.$ref) {
    const name = response.$ref.split('/').at(-1) ?? ''
    response = spec.components.responses[name] as Response_
  }
  if (!response) return [`仕様にないステータス: ${res.status}`]

  const type = res.headers.get('content-type')?.split(';')[0] ?? ''
  const schema = response.content?.[type]?.schema
  if (!schema) return [`仕様にない Content-Type: ${type}`]

  // strict: false は、OpenAPI だけの語を無視させる
  const ajv = new Ajv2020({ strict: false, allErrors: true })
  const validate = ajv.compile({ ...schema, components: spec.components })
  if (validate(await res.json())) return []
  return (validate.errors ?? []).map((error) => {
    const extra: unknown = error.params.additionalProperty
    const name = typeof extra === 'string' ? `: ${extra}` : ''
    return `${error.instancePath || '/'} ${error.message}${name}`
  })
}
