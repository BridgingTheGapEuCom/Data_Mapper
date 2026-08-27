import type { Call, Cardinality, Channel, FieldNode, Hop, Link, MappingDoc } from '../domain/types'

/**
 * The orchestrator case: a process API fans out to several providers.
 *
 * Modelled on the integration-platform reference diagram — System A calls a
 * dedicated service in the channel layer, which calls a composed service in the
 * composition layer, which calls *two* data services in the adapter layer, each
 * fronting its own backing system:
 *
 *   System A → channel → composition ─┬─ party adapter   → System B
 *                                     └─ billing adapter → System C
 *
 * Two things the linear spreadsheet cannot express, both deliberately here:
 *  - one field splitting across branches (`customer/phoneNumber` is carried by
 *    the *billing* branch, not the party one);
 *  - fan-in, where both branches write the same composed field (`result/state`)
 *    and both feed the same composed error.
 */

const one: Cardinality = { min: 1, max: 1 }
const opt: Cardinality = { min: 0, max: 1 }

const f = (
  name: string,
  type: FieldNode['type'],
  cardinality: Cardinality,
  extra: Partial<FieldNode> = {},
): FieldNode => ({ name, type, cardinality, ...extra })

// ---------------------------------------------------------------------------
// Canonical payload, carried unchanged from System A to the composed service.
// ---------------------------------------------------------------------------

const canonicalRequest = (): FieldNode[] => [
  f('customer', 'Object', one, {
    children: [
      f('firstName', 'String', one, { sample: 'Alex' }),
      f('lastName', 'String', one, { sample: 'Morgan' }),
      f('dateOfBirth', 'Date', opt, { sensitive: true, sample: '1991-08-22' }),
      f('emailAddress', 'String', one, {
        restriction: 'pattern: ^\\S+@\\S+\\.\\S+$',
        sensitive: true,
        sample: 'alex.morgan@example.com',
      }),
      f('phoneNumber', 'String', opt, { sensitive: true, sample: '+48555019283' }),
    ],
  }),
  f('billing', 'Object', one, {
    children: [
      f('accountNumber', 'String', one, { sensitive: true, sample: 'ACC-0099421' }),
      f('currency', 'String', one, { restriction: 'Restriction: USD, EUR, GBP', sample: 'EUR' }),
      f('creditLimit', 'Decimal', one, { sample: '2500.00' }),
    ],
  }),
]

/** Composed response, assembled from both branches. */
const composedResponse = (): FieldNode[] => [
  f('result', 'Object', one, {
    children: [
      f('partyId', 'String', one, { sample: 'P-88213' }),
      f('accountId', 'String', opt, {
        comment: 'Absent when the billing branch is skipped.',
        sample: 'A-40127',
      }),
      f('state', 'String', one, {
        restriction: 'Restriction: COMPLETE, PARTIAL',
        comment: 'PARTIAL when only one branch succeeded.',
        sample: 'COMPLETE',
      }),
    ],
  }),
]

const consumerResponse = (): FieldNode[] => [
  f('onboarding', 'Object', one, {
    children: [
      f('customerId', 'String', one, { sample: 'P-88213' }),
      f('accountId', 'String', opt, { sample: 'A-40127' }),
      f('state', 'String', one, { restriction: 'Restriction: COMPLETE, PARTIAL' }),
    ],
  }),
]

const fault = (root: string): FieldNode[] => [
  f(root, 'Object', one, {
    children: [f('code', 'String', one, { sample: 'BILLING_UNAVAILABLE' }), f('message', 'String', one)],
  }),
]

const branchError = (): FieldNode[] => [
  f('error', 'Object', one, {
    children: [
      f('code', 'String', one, { sample: 'BILLING_UNAVAILABLE' }),
      f('message', 'String', one),
    ],
  }),
]

const corrHeaders = (): FieldNode[] => [
  f('x-correlation-id', 'String', one, {
    comment: 'Propagated to every branch so a fan-out can be reassembled in logs.',
    sample: '4b1f…',
  }),
]

// ---------------------------------------------------------------------------
// Hops — five columns, two of which hold two systems each.
// ---------------------------------------------------------------------------

const hops: Hop[] = [
  {
    id: 'systemA',
    title: 'System A (consumer)',
    role: 'consumer',
    interface: {
      logicalName: 'systema.onboarding',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/onboarding',
      method: 'POST',
    },
    channels: {
      'request.payload': canonicalRequest(),
      'request.headers': [
        f('x-request-id', 'String', one),
        f('authorization', 'String', one, { sensitive: true }),
      ],
      'response.payload': consumerResponse(),
      'response.error.payload': fault('fault'),
    },
  },
  {
    id: 'channel',
    title: 'Dedicated Service (channel layer)',
    role: 'intermediary',
    interface: {
      logicalName: 'channel.systema.onboarding',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/systema/onboarding',
      method: 'POST',
    },
    channels: {
      'request.payload': canonicalRequest(),
      'request.headers': [f('x-request-id', 'String', one), ...corrHeaders()],
      'response.payload': consumerResponse(),
      'response.error.payload': fault('fault'),
    },
  },
  {
    id: 'composition',
    title: 'Composed Service (orchestrator)',
    role: 'intermediary',
    interface: {
      logicalName: 'composition.onboarding',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/onboarding',
      method: 'POST',
    },
    channels: {
      'request.payload': canonicalRequest(),
      'request.headers': corrHeaders(),
      'response.payload': composedResponse(),
      'response.error.payload': [
        f('error', 'Object', one, {
          children: [
            f('code', 'String', one),
            f('message', 'String', one),
            f('failedBranch', 'String', opt, {
              restriction: 'Restriction: party, billing',
              comment: 'Set by the orchestrator, not mapped from a branch field.',
            }),
          ],
        }),
      ],
    },
  },
  {
    id: 'partyAdapter',
    title: 'Party Data Service (adapter)',
    role: 'intermediary',
    interface: {
      logicalName: 'adapter.systemb.party',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/party',
      method: 'POST',
    },
    channels: {
      'request.payload': [
        f('party', 'Object', one, {
          children: [
            f('givenName', 'String', one),
            f('familyName', 'String', one),
            f('birthDate', 'Date', opt, { sensitive: true }),
            f('email', 'String', one, { sensitive: true }),
          ],
        }),
      ],
      'request.headers': corrHeaders(),
      'response.payload': [
        f('party', 'Object', one, {
          children: [
            f('partyId', 'String', one),
            f('status', 'String', one, { restriction: 'Restriction: OK, DUPLICATE' }),
          ],
        }),
      ],
      'response.error.payload': branchError(),
    },
  },
  {
    id: 'billingAdapter',
    title: 'Billing Data Service (adapter)',
    role: 'intermediary',
    interface: {
      logicalName: 'adapter.systemc.account',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/account',
      method: 'POST',
    },
    channels: {
      'request.payload': [
        f('account', 'Object', one, {
          children: [
            f('number', 'String', one, { sensitive: true }),
            f('currencyCode', 'String', one, { restriction: 'Restriction: USD, EUR, GBP' }),
            f('limitAmount', 'Decimal', one),
            f('contactPhone', 'String', opt, { sensitive: true }),
          ],
        }),
      ],
      'request.headers': corrHeaders(),
      'response.payload': [
        f('account', 'Object', one, {
          children: [
            f('accountId', 'String', one),
            f('status', 'String', one, { restriction: 'Restriction: OK, REJECTED' }),
          ],
        }),
      ],
      'response.error.payload': branchError(),
    },
  },
  {
    id: 'systemB',
    title: 'System B (party master)',
    role: 'provider',
    interface: {
      logicalName: 'systemb.party',
      protocol: 'SOAP',
      mode: 'sync',
      payloadFormat: 'xml',
      uri: '/PartyService',
    },
    channels: {
      'request.payload': [
        f('PARTY_REC', 'Object', one, {
          children: [
            f('FNAME', 'String', one),
            f('LNAME', 'String', one),
            f('DOB', 'Date', opt, { sensitive: true }),
            f('EMAIL', 'String', one, { sensitive: true }),
          ],
        }),
      ],
      'request.headers': [f('X-Corr-Id', 'String', one)],
      'response.payload': [
        f('PARTY_REC', 'Object', one, {
          children: [f('PARTY_ID', 'String', one), f('STATUS', 'String', one)],
        }),
      ],
      'response.error.payload': [
        f('FAULT', 'Object', one, {
          children: [f('faultCode', 'String', one), f('faultString', 'String', one)],
        }),
      ],
    },
  },
  {
    id: 'systemC',
    title: 'System C (billing)',
    role: 'provider',
    interface: {
      logicalName: 'systemc.account',
      protocol: 'JDBC',
      mode: 'sync',
      uri: 'jdbc/billing',
    },
    channels: {
      'request.payload': [
        f('ACCT', 'Object', one, {
          children: [
            f('ACCT_NO', 'String', one, { sensitive: true }),
            f('CCY', 'String', one, { restriction: 'char(3)' }),
            f('CR_LIMIT', 'Decimal', one),
            f('PHONE', 'String', opt, { sensitive: true }),
          ],
        }),
      ],
      'response.payload': [
        f('ACCT', 'Object', one, {
          children: [f('ACCT_ID', 'String', one), f('RC', 'Integer', one)],
        }),
      ],
      'response.error.payload': [
        f('ERR', 'Object', one, {
          children: [f('SQLCODE', 'Integer', one), f('SQLMSG', 'String', one)],
        }),
      ],
    },
  },
]

// ---------------------------------------------------------------------------
// Calls — the fan-out. Two calls leave `composition`, which is what puts two
// hops in column four and two more in column five.
// ---------------------------------------------------------------------------

const calls: Call[] = [
  { from: 'systemA', to: 'channel' },
  { from: 'channel', to: 'composition' },
  { from: 'composition', to: 'partyAdapter', mode: 'parallel' },
  {
    from: 'composition',
    to: 'billingAdapter',
    mode: 'parallel',
    when: 'if(payload.billing.creditLimit > 0)',
    note: 'Skipped for accounts opened without credit; response omits accountId.',
  },
  { from: 'partyAdapter', to: 'systemB' },
  { from: 'billingAdapter', to: 'systemC' },
]

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

function map(
  fromHop: string,
  toHop: string,
  channel: Channel,
  pairs: [string, string][],
  extra: Partial<Link> = {},
): Link[] {
  return pairs.map(([from, to]) => ({
    id: `${fromHop}-${toHop}-${channel}-${to}`,
    fromHop,
    toHop,
    channel,
    from: [{ path: from }],
    to: { path: to },
    targeting: 'one-to-one',
    ...extra,
  }))
}

const passthrough = (fromHop: string, toHop: string, channel: Channel, paths: string[]) =>
  map(
    fromHop,
    toHop,
    channel,
    paths.map((p): [string, string] => [p, p]),
  )

const canonicalPaths = [
  'customer/firstName',
  'customer/lastName',
  'customer/dateOfBirth',
  'customer/emailAddress',
  'customer/phoneNumber',
  'billing/accountNumber',
  'billing/currency',
  'billing/creditLimit',
]

const consumerResponsePaths = ['onboarding/customerId', 'onboarding/accountId', 'onboarding/state']

const links: Link[] = [
  // --- request, canonical leg -------------------------------------------
  ...passthrough('systemA', 'channel', 'request.payload', canonicalPaths),
  ...passthrough('channel', 'composition', 'request.payload', canonicalPaths),
  ...passthrough('systemA', 'channel', 'request.headers', ['x-request-id']),
  ...passthrough('channel', 'composition', 'request.headers', ['x-correlation-id']),

  // --- request, party branch --------------------------------------------
  ...map('composition', 'partyAdapter', 'request.payload', [
    ['customer/firstName', 'party/givenName'],
    ['customer/lastName', 'party/familyName'],
    ['customer/dateOfBirth', 'party/birthDate'],
  ]),
  ...map(
    'composition',
    'partyAdapter',
    'request.payload',
    [['customer/emailAddress', 'party/email']],
    { transform: [{ fn: 'trim' }] },
  ),
  ...passthrough('composition', 'partyAdapter', 'request.headers', ['x-correlation-id']),
  ...map('partyAdapter', 'systemB', 'request.payload', [
    ['party/givenName', 'PARTY_REC/FNAME'],
    ['party/familyName', 'PARTY_REC/LNAME'],
    ['party/birthDate', 'PARTY_REC/DOB'],
    ['party/email', 'PARTY_REC/EMAIL'],
  ]),
  ...map('partyAdapter', 'systemB', 'request.headers', [['x-correlation-id', 'X-Corr-Id']]),

  // --- request, billing branch ------------------------------------------
  // phoneNumber crosses into this branch only: the whole point of the fan-out
  // view is that a customer field can leave via a system that is not "customer".
  ...map('composition', 'billingAdapter', 'request.payload', [
    ['billing/accountNumber', 'account/number'],
    ['billing/currency', 'account/currencyCode'],
    ['billing/creditLimit', 'account/limitAmount'],
    ['customer/phoneNumber', 'account/contactPhone'],
  ]),
  ...passthrough('composition', 'billingAdapter', 'request.headers', ['x-correlation-id']),
  ...map('billingAdapter', 'systemC', 'request.payload', [
    ['account/number', 'ACCT/ACCT_NO'],
    ['account/currencyCode', 'ACCT/CCY'],
    ['account/limitAmount', 'ACCT/CR_LIMIT'],
    ['account/contactPhone', 'ACCT/PHONE'],
  ]),

  // --- response, branches back into the composed result ------------------
  ...map('systemB', 'partyAdapter', 'response.payload', [
    ['PARTY_REC/PARTY_ID', 'party/partyId'],
    ['PARTY_REC/STATUS', 'party/status'],
  ]),
  ...map('systemC', 'billingAdapter', 'response.payload', [
    ['ACCT/ACCT_ID', 'account/accountId'],
  ]),
  ...map('systemC', 'billingAdapter', 'response.payload', [['ACCT/RC', 'account/status']], {
    transform: [{ fn: 'cast', args: { to: 'String' } }],
    note: 'RC 0 → OK, anything else → REJECTED.',
  }),
  ...map('partyAdapter', 'composition', 'response.payload', [['party/partyId', 'result/partyId']]),
  ...map('billingAdapter', 'composition', 'response.payload', [
    ['account/accountId', 'result/accountId'],
  ]),

  // Fan-in: both branches write the same composed field.
  ...map('partyAdapter', 'composition', 'response.payload', [['party/status', 'result/state']], {
    targeting: 'if-else',
    when: 'if(party.status != "OK")',
    note: 'Any non-OK branch status downgrades the composed state to PARTIAL.',
  }),
  ...map('billingAdapter', 'composition', 'response.payload', [['account/status', 'result/state']], {
    targeting: 'if-else',
    when: 'if(account.status != "OK")',
    note: 'Any non-OK branch status downgrades the composed state to PARTIAL.',
  }),

  // --- response, composed result back to the consumer -------------------
  ...map('composition', 'channel', 'response.payload', [
    ['result/partyId', 'onboarding/customerId'],
    ['result/accountId', 'onboarding/accountId'],
    ['result/state', 'onboarding/state'],
  ]),
  ...passthrough('channel', 'systemA', 'response.payload', consumerResponsePaths),

  // --- error, both branches fan in to one composed fault ----------------
  ...map('systemB', 'partyAdapter', 'response.error.payload', [
    ['FAULT/faultCode', 'error/code'],
    ['FAULT/faultString', 'error/message'],
  ]),
  ...map('systemC', 'billingAdapter', 'response.error.payload', [['ERR/SQLMSG', 'error/message']]),
  ...map('systemC', 'billingAdapter', 'response.error.payload', [['ERR/SQLCODE', 'error/code']], {
    transform: [{ fn: 'cast', args: { to: 'String' } }],
  }),
  ...map('partyAdapter', 'composition', 'response.error.payload', [
    ['error/code', 'error/code'],
    ['error/message', 'error/message'],
  ]),
  ...map('billingAdapter', 'composition', 'response.error.payload', [
    ['error/code', 'error/code'],
    ['error/message', 'error/message'],
  ]),
  ...map('composition', 'channel', 'response.error.payload', [
    ['error/code', 'fault/code'],
    ['error/message', 'fault/message'],
  ]),
  ...passthrough('channel', 'systemA', 'response.error.payload', ['fault/code', 'fault/message']),
]

export const orchestratedFanout: MappingDoc = {
  apiVersion: 'dm/v1',
  kind: 'Mapping',
  name: 'systema.onboarding → System B + System C',
  description:
    'Orchestrated onboarding: a composed service fans out to two data services in parallel, each fronting its own backing system, then reassembles one response.',
  hops,
  calls,
  links,
}
