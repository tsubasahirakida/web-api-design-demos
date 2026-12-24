// 項目ごとの使用回数を、クライアントの名前ごとに数える
import {
  getNamedType,
  getOperationAST,
  separateOperations,
  TypeInfo,
  visit,
  visitWithTypeInfo,
  type DocumentNode,
  type GraphQLSchema,
} from 'graphql'

export type Usage = Map<string, Map<string, number>>

// 実行する操作と、その操作が使うフラグメントだけを調べる
function selectedFields(
  schema: GraphQLSchema,
  document: DocumentNode,
  operationName: string | undefined,
) {
  // 実行と同じ方法で操作を決める。操作が1つなら operationName は省略できる
  const executed = getOperationAST(document, operationName)
  if (!executed) return []
  const operation = separateOperations(document)[executed.name?.value ?? '']
  if (!operation) return []
  const typeInfo = new TypeInfo(schema)
  const fields: string[] = []
  visit(
    operation,
    visitWithTypeInfo(typeInfo, {
      Field() {
        const parent = typeInfo.getParentType()
        const field = typeInfo.getFieldDef()
        if (!parent || !field || field.name.startsWith('__')) return
        fields.push(`${getNamedType(parent).name}.${field.name}`)
      },
    }),
  )
  return fields
}

export function recordUsage(
  usage: Usage,
  client: string,
  schema: GraphQLSchema,
  document: DocumentNode,
  operationName: string | undefined,
) {
  // 1回の要求で同じ項目を何度指定しても、1回と数える
  for (const field of new Set(
    selectedFields(schema, document, operationName),
  )) {
    const byClient = usage.get(field) ?? new Map<string, number>()
    byClient.set(client, (byClient.get(client) ?? 0) + 1)
    usage.set(field, byClient)
  }
}

// スキーマで @deprecated にした項目と、呼んでいるクライアント
export function deprecatedUsage(schema: GraphQLSchema, usage: Usage) {
  const lines: string[] = []
  for (const [name, byClient] of usage) {
    const [typeName, fieldName] = name.split('.')
    const type = schema.getType(typeName ?? '')
    if (!type || !('getFields' in type)) continue
    const field = type.getFields()[fieldName ?? '']
    if (field?.deprecationReason == null) continue
    for (const [client, count] of byClient) {
      lines.push(`${name} <- ${client}: ${count}回`)
    }
  }
  return lines
}
