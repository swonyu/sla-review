import type { PGlite } from '@electric-sql/pglite';
import { buildSchema, execute, GraphQLError, Kind, parse, validate, visit } from 'graphql';
import { isRecord, parseSubmission } from './submission.js';
import { queries, submit } from './database.js';

const schema = buildSchema(`
  type Query {
    periods: [Summary!]!
    quarters: [Quarter!]!
    report(period: String!): Report
  }
  type Report {
    summary: Summary!
    tickets: [Ticket!]!
    reviews: [Review!]!
  }
  type Summary {
    period: String!
    total: Int!
    onTime: Int!
    late: Int!
    cancelled: Int!
    eligible: Int!
    targetPct: Int!
    reportedPct: Float
    adjustedPct: Float
    meetsTarget: Boolean
    revision: Int!
  }
  type Quarter {
    quarter: String!
    periods: [String!]!
    total: Int!
    onTime: Int!
    late: Int!
    cancelled: Int!
    eligible: Int!
    adjustedPct: Float
    targetPct: Int
    meetsTarget: Boolean
    recoveredNeeded: Int
    additionalNeeded: Int
    recoveredPct: Float
    additionalPct: Float
    oneAddedPct: Float
  }
  enum Outcome { on_time late cancelled }
  type Ticket {
    id: ID!
    openedAt: String!
    closedAt: String!
    limitMinutes: Int!
    elapsedMinutes: Float!
    cancelled: Boolean!
    outcome: Outcome!
  }
  enum Decision { acknowledged flagged }
  type Review {
    revision: Int!
    decision: Decision!
    note: String!
    createdAt: String!
    followUp: FollowUp
  }
  type FollowUp {
    team: String!
    task: String!
    dueOn: String!
  }
`);

export async function writeReview(db: PGlite, value: unknown) {
  const input = parseSubmission(value);
  if (!input) {
    return {
      status: 400,
      body: { error: 'Invalid review. Check the period, revision, decision, note and follow-up.' },
    };
  }

  const result = await submit(db, input);
  switch (result) {
    case 'unknown-period':
      return { status: 404, body: { error: 'Unknown reporting period.' } };
    case 'ineligible':
      return { status: 422, body: { error: 'No eligible tickets to review.' } };
    case 'invalid-follow-up':
      return {
        status: 422,
        body: {
          error:
            input.followUp === 'complete'
              ? 'There is no open assignment to complete.'
              : 'Revise or complete the open assignment before recording another decision.',
        },
      };
    case 'conflict':
      return { status: 409, body: { error: 'Review version mismatch. Reload before saving.' } };
    default:
      return { status: 201, body: result };
  }
}

function invalidQuery(message: string) {
  return { status: 400, body: { errors: [{ message }] } };
}

export async function queryReports(db: PGlite, value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.query !== 'string' ||
    Object.keys(value).some((key) => key !== 'query' && key !== 'variables') ||
    (value.variables !== undefined && !isRecord(value.variables))
  ) {
    return invalidQuery('Expected a query and optional variables.');
  }
  let document;
  try {
    document = parse(value.query, { maxTokens: 300 });
  } catch (error) {
    if (error instanceof GraphQLError)
      return invalidQuery('Invalid GraphQL syntax or too many tokens.');
    throw error;
  }

  // The public graph is acyclic and at most four fields deep. Disallowing
  // aliases and introspection keeps each root lookup to at most one per request.
  const operations = document.definitions.filter((def) => def.kind === Kind.OPERATION_DEFINITION);
  if (operations.length !== 1 || operations[0].operation !== 'query') {
    return invalidQuery('Send a single read query.');
  }
  let unsupported = false;
  visit(document, {
    Field(node) {
      if (node.alias || node.name.value.startsWith('__')) unsupported = true;
    },
  });
  if (unsupported) return invalidQuery('Aliases and introspection are disabled.');
  const errors = validate(schema, document, undefined, { maxErrors: 3 });
  if (errors.length) return invalidQuery(errors[0].message);

  const variableValues = value.variables;
  const result = await db.transaction(async (tx) => {
    const { periods, quarters, reportFields } = queries(tx);
    const rootValue = { periods, quarters, report: reportFields };
    return execute({ schema, document, variableValues, rootValue });
  });
  if (result.errors?.length) {
    if (!result.errors[0].path) return invalidQuery('Invalid query variables.');
    throw result.errors[0];
  }
  return { status: 200, body: result };
}
