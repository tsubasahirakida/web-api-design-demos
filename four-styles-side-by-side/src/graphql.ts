import { GraphQLError } from 'graphql'
import { createSchema, createYoga } from 'graphql-yoga'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Store } from './store.js'

const typeDefs = /* GraphQL */ `
  type Event {
    id: ID!
    title: String!
    capacity: Int!
    reservedCount: Int!
  }

  type Reservation {
    id: ID!
  }

  type Query {
    # null を返せる型。ない勉強会は、エラーではなく null にする
    event(id: ID!): Event
  }

  type Mutation {
    createReservation(eventId: ID!, userId: ID!): Reservation!
  }
`

// 引数の型はスキーマが検査するが、TypeScript の型にはならないので確かめ直す
const eventArgs = z.object({ id: z.string() })
const reserveArgs = z.object({ eventId: z.string(), userId: z.string() })

export function graphqlApp(store: Store) {
  const yoga = createYoga({
    schema: createSchema({
      typeDefs,
      resolvers: {
        Query: {
          event: (_parent, args: unknown) =>
            store.findEvent(eventArgs.parse(args).id) ?? null,
        },
        Mutation: {
          createReservation: (_parent, args: unknown) => {
            const { eventId, userId } = reserveArgs.parse(args)
            const result = store.reserve(eventId, userId)
            if (!result.ok) {
              throw new GraphQLError('予約できません', {
                extensions: { code: result.reason.toUpperCase() },
              })
            }
            return { id: result.reservationId }
          },
        },
      },
    }),
    logging: false,
  })

  return new Hono().on(['GET', 'POST'], '/graphql', (c) =>
    yoga.fetch(c.req.raw),
  )
}
