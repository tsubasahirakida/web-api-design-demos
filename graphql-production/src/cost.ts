// 実行する前に、resolver が動きうる最大の回数（コスト）を見積もる
import {
  getArgumentValues,
  getNamedType,
  getNullableType,
  getOperationAST,
  getVariableValues,
  GraphQLError,
  isCompositeType,
  isInterfaceType,
  isListType,
  isObjectType,
  Kind,
  type DocumentNode,
  type FragmentDefinitionNode,
  type GraphQLCompositeType,
  type GraphQLSchema,
  type SelectionNode,
  type SelectionSetNode,
} from 'graphql'
import { pageSize } from './page.js'

export const MUTATION_WEIGHT = 10

// 見積もれないものは通さない
const unknown = () =>
  new GraphQLError('コストを見積もれない要求です', {
    extensions: { code: 'QUERY_NOT_ESTIMABLE' },
  })

export function estimateCost(
  schema: GraphQLSchema,
  document: DocumentNode,
  operationName: string | null | undefined,
  variables: Readonly<Record<string, unknown>> | null | undefined,
): number {
  const operation = getOperationAST(document, operationName)
  const root = operation && schema.getRootType(operation.operation)
  if (!operation || !root) throw unknown()

  // 変数は、実行と同じ方法で読む。省略時の値も反映される
  const coerced = getVariableValues(
    schema,
    operation.variableDefinitions ?? [],
    variables ?? {},
  )
  if (!coerced.variableValues) throw coerced.errors[0] ?? unknown()
  const { variableValues } = coerced

  const fragments = new Map<string, FragmentDefinitionNode>()
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition)
    }
  }
  const memo = new Map<string, number>()

  // listSize は、この位置のリスト（edges）が最大で何件になるか
  function ofSet(
    set: SelectionSetNode,
    parent: GraphQLCompositeType,
    listSize: number | undefined,
    weight: number,
  ): number {
    let sum = 0
    for (const node of set.selections) {
      sum += ofSelection(node, parent, listSize, weight)
    }
    return sum
  }

  function typeNamed(name: string) {
    const type = schema.getType(name)
    if (!type || !isCompositeType(type)) throw unknown()
    return type
  }

  function ofSelection(
    node: SelectionNode,
    parent: GraphQLCompositeType,
    listSize: number | undefined,
    weight: number,
  ): number {
    if (node.kind === Kind.INLINE_FRAGMENT) {
      const name = node.typeCondition?.name.value
      const type = name ? typeNamed(name) : parent
      return ofSet(node.selectionSet, type, listSize, weight)
    }
    if (node.kind === Kind.FRAGMENT_SPREAD) {
      // 同じフラグメントは1回だけ計算する。使う位置の件数ごとに覚える
      const key = `${node.name.value}:${listSize}:${weight}`
      let cost = memo.get(key)
      if (cost === undefined) {
        const fragment = fragments.get(node.name.value)
        if (!fragment) throw unknown()
        const type = typeNamed(fragment.typeCondition.name.value)
        cost = ofSet(fragment.selectionSet, type, listSize, weight)
        memo.set(key, cost)
      }
      return cost
    }

    // 別名（alias）を付けた項目も、1つずつ数える
    if (node.name.value === '__typename') return weight
    if (!isObjectType(parent) && !isInterfaceType(parent)) throw unknown()
    const field = parent.getFields()[node.name.value]
    if (!field) throw unknown() // __schema などはここに来る
    const isList = isListType(getNullableType(field.type))
    const times = isList ? listSize : 1
    // 件数の上限が分からないリストは、文字列などのリストでも通さない
    if (times === undefined) throw unknown()
    if (!node.selectionSet) return weight

    const childSize = field.args.some((arg) => arg.name === 'first')
      ? pageSize(Number(getArgumentValues(field, node, variableValues).first))
      : undefined
    const child = getNamedType(field.type)
    if (!isCompositeType(child)) throw unknown()
    return weight + times * ofSet(node.selectionSet, child, childSize, 1)
  }

  const weight = operation.operation === 'mutation' ? MUTATION_WEIGHT : 1
  return ofSet(operation.selectionSet, root, undefined, weight)
}
