import type { Call, Cardinality, FieldNode, Hop, Link, MappingDoc } from '../core/types'

/**
 * Transcribed from `reference/blank-data-mapping.xlsx`, sheet "Ex. async JMSRESTJDBC".
 *
 * A CRM publishes a customer to a JMS queue; three Mulesoft layers carry it to a
 * billing system over JDBC. Field names, types, cardinalities, restrictions and
 * mapping rules are the sheet's, not invented.
 *
 * Two liberties taken, both noted in README.md:
 *  - The sheet has a stray `contact: Object` row (r29) whose children live under
 *    `contactInformation` paths (r30+). Modelled as `contactInformation`.
 *  - Row-aligned JMS↔HTTP headers (JMSCorrelationID / client_id) are treated as
 *    spreadsheet layout, not a real mapping. Only same-name headers are linked.
 */

const one: Cardinality = { min: 1, max: 1 }
const opt: Cardinality = { min: 0, max: 1 }
const many: Cardinality = { min: 1, max: '*' }

const f = (
  name: string,
  type: FieldNode['type'],
  cardinality: Cardinality,
  extra: Partial<FieldNode> = {},
): FieldNode => ({ name, type, cardinality, ...extra })

// ---------------------------------------------------------------------------
// Canonical customer payload, carried unchanged by hops 1–4.
// ---------------------------------------------------------------------------

const customerPayload = (): FieldNode[] => [
  f('firstName', 'String', one, { sample: 'Alex' }),
  f('lastName', 'String', one, { sample: 'Morgan' }),
  f('dateOfBirth', 'Date', opt, { sensitive: true, sample: '1991-08-22' }),
  f('addresses', 'Array', many, {
    children: [
      f('street', 'String', one, { sample: 'Evergreen Terrace' }),
      f('buildingNumber', 'String', one, { sample: '748B' }),
      f('doorNumber', 'String', opt, { sample: '4B' }),
      f('city', 'String', one, { sample: 'Springfield' }),
      f('postalCode', 'String', one, { sample: '97477' }),
      f('country', 'String', one, { sample: 'US' }),
      f('type', 'String', one, { restriction: 'Restriction: BILLING, DELIVERY', sample: 'BILLING' }),
    ],
  }),
  f('contactInformation', 'Object', one, {
    comment: 'Sheet row 29 labels this "contact"; child paths use "contactInformation".',
    children: [
      f('phoneNumbers', 'Array', many, {
        children: [
          f('number', 'String', one, {
            restriction: 'pattern: \\+48\\d{9}',
            sensitive: true,
            sample: '+48555019283',
          }),
          f('type', 'String', one, { restriction: 'Restriction: PRIVATE, BUSINESS', sample: 'BUSINESS' }),
        ],
      }),
      f('emailAddresses', 'Array', many, {
        children: [
          f('email', 'String', one, {
            restriction: 'pattern: ^\\S+@\\S+\\.\\S+$',
            sensitive: true,
            sample: 'alex.morgan@example.com',
          }),
          f('type', 'String', one, { restriction: 'Restriction: PRIVATE, BUSINESS', sample: 'BUSINESS' }),
        ],
      }),
    ],
  }),
]

const jmsHeaders = (): FieldNode[] => [
  f('JMSCorrelationID', 'String', one),
  f('JMSTimestamp', 'Long', one),
  f('JMSDeliveryMode', 'String', one, { restriction: 'Restriction: PERSISTENT' }),
  f('JMSMessageID', 'String', one),
]

const httpRequestHeaders = (): FieldNode[] => [
  f('client_id', 'String', one),
  f('client_secret', 'String', one, { sensitive: true }),
  f('Authorization', 'String', opt, { sensitive: true }),
  f('Content-Type', 'String', one, { sample: 'application/json' }),
  f('Accept-Encoding', 'String', opt),
  f('User-Agent', 'String', one),
  f('Host', 'String', one),
]

// The JDBC provider is a flat table — no nesting, upper-snake columns.
const billingsysColumns = (): FieldNode[] => [
  f('FIRSTNAME', 'String', one),
  f('LASTNAME', 'String', one),
  f('DATE_OF_BIRTH', 'Date', opt, { sensitive: true }),
  f('STREET', 'String', one),
  f('BUILDING_NUM', 'String', one),
  f('DOOR_NUM', 'String', opt),
  f('CITY', 'String', one),
  f('POSTAL', 'String', one),
  f('COUNTRY', 'String', one),
  f('PHONE_NUM', 'String', one, { sensitive: true }),
  f('EMAIL', 'String', one, { sensitive: true }),
]

// ---------------------------------------------------------------------------
// Hops — the sheet's five column groups.
// ---------------------------------------------------------------------------

const hops: Hop[] = [
  {
    id: 'crm',
    title: 'CRM (consumer)',
    role: 'consumer',
    interface: { logicalName: 'crm.customer', protocol: 'JMS', mode: 'async', payloadFormat: 'json' },
    channels: { 'request.payload': customerPayload() },
  },
  {
    id: 'eapi',
    title: 'Mulesoft experience API',
    role: 'intermediary',
    interface: { logicalName: 'e.crm.customer', protocol: 'JMS', mode: 'async', payloadFormat: 'json' },
    channels: {
      'request.headers': jmsHeaders(),
      'request.payload': customerPayload(),
      'response.headers': [f('ACK', 'String', one, { comment: 'Sent when the process API returns 201.' })],
      'response.error.headers': [
        f('NACK', 'String', one, { comment: 'Sent when the process API returns anything else.' }),
      ],
    },
  },
  {
    id: 'papi',
    title: 'Mulesoft process API',
    role: 'intermediary',
    interface: {
      logicalName: 'p.customer',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/customers',
      method: 'POST',
    },
    channels: {
      'request.headers': httpRequestHeaders(),
      'request.payload': customerPayload(),
      'response.headers': [f('Status', 'Integer', one, { restriction: '201', sample: '201' })],
      'response.error.headers': [
        f('Status', 'Integer', one, { restriction: '4xx / 5xx', sample: '404' }),
        f('Reason', 'String', one, { sample: 'Not Found' }),
      ],
    },
  },
  {
    id: 'sapi',
    title: 'Mulesoft system API',
    role: 'intermediary',
    interface: {
      logicalName: 's.billingsys.customer',
      protocol: 'REST',
      mode: 'sync',
      payloadFormat: 'json',
      uri: '/customers',
      method: 'POST',
    },
    channels: {
      'request.headers': httpRequestHeaders(),
      'request.payload': customerPayload(),
      'response.headers': [f('Status', 'Integer', one, { restriction: '201', sample: '201' })],
      'response.error.headers': [
        f('Status', 'Integer', one, { restriction: '4xx / 5xx', sample: '404' }),
        f('Reason', 'String', one, { sample: 'Not Found' }),
      ],
    },
  },
  {
    id: 'billingsys',
    title: 'Billing system (provider)',
    role: 'provider',
    interface: { logicalName: 'billingsys', protocol: 'JDBC', mode: 'sync' },
    channels: { 'request.payload': billingsysColumns() },
  },
]

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

const links: Link[] = []

/** Same-name passthrough for every leaf path in the list. */
function passthrough(fromHop: string, toHop: string, channel: Link['channel'], paths: string[]) {
  for (const path of paths) {
    links.push({
      id: `${fromHop}-${toHop}-${channel}-${path}`,
      fromHop,
      toHop,
      channel,
      from: [{ path }],
      to: { path },
      targeting: 'one-to-one',
    })
  }
}

const payloadLeaves = [
  'firstName',
  'lastName',
  'dateOfBirth',
  'addresses/street',
  'addresses/buildingNumber',
  'addresses/doorNumber',
  'addresses/city',
  'addresses/postalCode',
  'addresses/country',
  'addresses/type',
  'contactInformation/phoneNumbers/number',
  'contactInformation/phoneNumbers/type',
  'contactInformation/emailAddresses/email',
  'contactInformation/emailAddresses/type',
]

passthrough('crm', 'eapi', 'request.payload', payloadLeaves)
passthrough('eapi', 'papi', 'request.payload', payloadLeaves)
passthrough('papi', 'sapi', 'request.payload', payloadLeaves)
passthrough(
  'papi',
  'sapi',
  'request.headers',
  httpRequestHeaders().map((h) => h.name),
)

/** Sheet column AB: the only hop with real transformation work. */
const toBillingsys: [string, string, string?][] = [
  ['firstName', 'FIRSTNAME'],
  ['lastName', 'LASTNAME'],
  ['dateOfBirth', 'DATE_OF_BIRTH'],
  ['addresses/street', 'STREET', 'type=BILLING'],
  ['addresses/buildingNumber', 'BUILDING_NUM', 'type=BILLING'],
  ['addresses/doorNumber', 'DOOR_NUM', 'type=BILLING'],
  ['addresses/city', 'CITY', 'type=BILLING'],
  ['addresses/postalCode', 'POSTAL', 'type=BILLING'],
  ['addresses/country', 'COUNTRY', 'type=BILLING'],
  ['contactInformation/phoneNumbers/number', 'PHONE_NUM', 'type=BUSINESS'],
  ['contactInformation/emailAddresses/email', 'EMAIL', 'type=BUSINESS'],
]

for (const [from, to, filter] of toBillingsys) {
  links.push({
    id: `sapi-billingsys-${to}`,
    fromHop: 'sapi',
    toHop: 'billingsys',
    channel: 'request.payload',
    from: [{ path: from, filter }],
    to: { path: to },
    // A filtered array selection collapses many candidates to one row.
    targeting: filter ? 'for-each' : 'one-to-one',
    note: filter ? `Selects the ${filter.split('=')[1]} entry only.` : undefined,
  })
}

// Response and error signalling — the sheet's if(...) guards.
links.push({
  id: 'sapi-papi-status',
  fromHop: 'sapi',
  toHop: 'papi',
  channel: 'response.headers',
  from: [{ path: 'Status' }],
  to: { path: 'Status' },
  targeting: 'one-to-one',
})
links.push({
  id: 'papi-eapi-ack',
  fromHop: 'papi',
  toHop: 'eapi',
  channel: 'response.headers',
  from: [{ path: 'Status' }],
  to: { path: 'ACK' },
  targeting: 'if-else',
  when: 'if(p.customer.response.headers.status = "201")',
})
links.push({
  id: 'sapi-papi-error-status',
  fromHop: 'sapi',
  toHop: 'papi',
  channel: 'response.error.headers',
  from: [{ path: 'Status' }],
  to: { path: 'Status' },
  targeting: 'one-to-one',
})
links.push({
  id: 'sapi-papi-error-reason',
  fromHop: 'sapi',
  toHop: 'papi',
  channel: 'response.error.headers',
  from: [{ path: 'Reason' }],
  to: { path: 'Reason' },
  targeting: 'one-to-one',
})
links.push({
  id: 'papi-eapi-nack',
  fromHop: 'papi',
  toHop: 'eapi',
  channel: 'response.error.headers',
  from: [{ path: 'Status' }],
  to: { path: 'NACK' },
  targeting: 'if-else',
  when: 'if(p.customer.response.headers.status != "201")',
})

// ---------------------------------------------------------------------------
// Calls — the sheet's implicit left-to-right adjacency, made explicit.
// ---------------------------------------------------------------------------

const calls: Call[] = [
  { from: 'crm', to: 'eapi' },
  { from: 'eapi', to: 'papi' },
  { from: 'papi', to: 'sapi' },
  { from: 'sapi', to: 'billingsys' },
]

export const customerOnboarding: MappingDoc = {
  apiVersion: 'dm/v1',
  kind: 'Mapping',
  name: 'crm.customer → billingsys',
  description:
    'Async customer onboarding: CRM publishes to JMS, three Mulesoft layers deliver to the billing system over JDBC.',
  hops,
  calls,
  links,
}
