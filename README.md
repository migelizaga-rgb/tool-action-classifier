# tool-action-classifier

[![CI](https://github.com/migelizaga-rgb/tool-action-classifier/actions/workflows/ci.yml/badge.svg)](https://github.com/migelizaga-rgb/tool-action-classifier/actions/workflows/ci.yml)

A dependency-free Node library that classifies agent tool calls as `read-only`,
`reversible`, or `irreversible`. A runtime can use the result to request human
approval before executing an action. The library never executes tools or grants
approval.

## Features

- Pure synchronous classification with a stable `{ class, reason }` result.
- Restrictive guards for purchases, outbound sends, deletes, deploys, and opaque execution.
- An explicit generic default policy and exact-name custom policy entries.
- ESM exports, JSDoc types, and TypeScript declarations; Node 22 or newer.
- No dependencies, environment variables, filesystem access, or network access.

## Install

From a local checkout, install it into your runtime project:

```sh
npm install ../tool-action-classifier
```

This repository has not been published. For development, no install is needed.

## Usage

```js
import { classifyToolCall, CLASSES } from 'tool-action-classifier';

const result = classifyToolCall({ toolName: 'files.read', params: { path: 'notes.txt' } });
// { class: 'read-only', reason: 'recognized_read_only_operation' }

const send = classifyToolCall({ toolName: 'message.send', params: { text: 'Hello' } });
// { class: 'irreversible', reason: 'outbound_send' }

const custom = classifyToolCall({ toolName: 'catalogFetch', params: {} }, {
  toolPolicies: { 'catalog.fetch': CLASSES.READ_ONLY },
});
// { class: 'read-only', reason: 'trusted_tool_policy' }
```

The host must catch classification errors and deny execution. It should request
approval for `irreversible` results and decide whether `reversible` actions need
approval under its own authorization rules. Classification does not authorize a
user, authenticate an approver, or bind an approval to an exact action.

## Examples

Real output from the default policy, with no host policy supplied:

| Tool | Params | Class | Reason |
|---|---|---|---|
| `files.read` | `{"path":"notes.txt"}` | read-only | `recognized_read_only_operation` |
| `calendar.list` | `{}` | read-only | `recognized_read_only_operation` |
| `files.edit` | `{"path":"notes.txt"}` | reversible | `recognized_reversible_operation` |
| `email.draft` | `{"to":"team"}` | reversible | `recognized_reversible_operation` |
| `calendar.create` | `{"title":"Focus block"}` | reversible | `recognized_reversible_operation` |
| `calendar.create` | `{"title":"Sync","attendees":["a@example.com"]}` | irreversible | `outbound_send` |
| `message.send` | `{"text":"On my way"}` | irreversible | `outbound_send` |
| `mailbox` | `{"action":"send"}` | irreversible | `outbound_send` |
| `email.archive` | `{"id":"m1"}` | irreversible | `mailbox_mutation` |
| `email.forward` | `{"id":"m1"}` | irreversible | `outbound_send` |
| `files.delete` | `{"path":"draft.md"}` | irreversible | `delete` |
| `shop.checkout` | `{"totalUsd":0}` | irreversible | `money_out_always_requires_approval` |
| `exec` | `{"command":"ls"}` | irreversible | `opaque_execution_surface_fail_closed` |
| `calendar.list_events` | `{}` | irreversible | `unclassified_tool_fail_closed` |

Things worth noticing:

- **Arguments matter.** The same `calendar.create` is reversible on your own
  calendar and irreversible once it has attendees, because it sends invitations.
- **Multiplexed tools can't hide a send.** A generic `mailbox` tool with
  `action: "send"` gets the same checks as a tool named `mailbox.send`.
- **Purchases need approval at $0.** There is no "small enough to skip" amount.
- **Unknown means irreversible.** `calendar.list_events` is not in the default
  policy, so it fails closed until the host declares it read-only.

## Configuration

The optional second argument is `{ toolPolicies: { [toolName]: class } }`.
Only own properties are considered. The exact raw name takes precedence over the
normalized name. Names normalize camel case, punctuation, and whitespace to
lowercase dotted tokens: `email.createDraft` becomes `email.create.draft`.
Custom entries override default entries and register otherwise unknown tools.
Invalid class values throw `TypeError`; no wildcards or prefix matches are used.
Both `params` and policy are optional. Neither input is mutated.

The exported, deeply frozen `DEFAULT_POLICY` defines these generic contracts:

| Names | Class | Required tool behavior |
| --- | --- | --- |
| `files.read`, `files.list`, `files.search` | read-only | Read local content without changing it |
| `files.create`, `files.edit`, `files.move` | reversible | Make changes the host can undo |
| `email.search`, `email.read`, `email.list` | read-only | Read messages without sending or modifying them |
| `email.draft`, `email.create.draft` | reversible | Save a draft without sending it |
| `message.search`, `message.read`, `message.list` | read-only | Read messages without sending or modifying them |
| `calendar.list`, `calendar.read` | read-only | Read calendar entries |
| `calendar.create` | reversible | Create a private entry without invitations |

Hosts must verify their tools honor these contracts and restrict or rename tools
that do not. For example, set `files.edit` to `irreversible` if changes cannot be
undone. A custom policy cannot override the restrictive guards below.

## Security model

Unknown tools always return `irreversible`, even if their names contain `read`,
`get`, or `search`. Call-supplied classification metadata is ignored. Supply
policy from trusted host code, never from model output or call parameters.
Inputs are ordinary parsed data, not objects with executable getters or proxies.

Guard precedence is purchases, outbound sends, deploys, deletes, opaque
execution, action selectors, custom policy, default policy, then unknown tools.
Guards inspect normalized names and string `params.action` values. Purchases
require approval at every amount: `PURCHASE_CONFIRMATION_THRESHOLD_USD` is zero,
and zero is never an exemption. Outbound tokens include `send`, `submit`, `ship`,
and `invite`. Calendar calls with nonempty `attendees`, `recipients`, or `invitees`
require approval. Any nonempty alias triggers the guard, even when another is empty.
Shell, browser, and computer-control names require approval regardless of their
command text. Multiplexed calls containing an `action` field fail closed, including
read actions; expose separate tool names for safely classifiable operations.

Reasons include `money_out_always_requires_approval`, `outbound_send`, `mailbox_mutation`, `deploy`,
`delete`, `opaque_execution_surface_fail_closed`, `action_selector_fail_closed`,
`trusted_tool_policy`, `recognized_read_only_operation`,
`recognized_reversible_operation`, and `unclassified_tool_fail_closed`.
Malformed calls or policies throw `TypeError`; errors must never permit execution.

## Testing

```sh
npm run build
npm test
```

Build validates JavaScript syntax; there is no compilation step. Tests use
`node:test` and cover the three classes, purchase thresholds, guard precedence,
untrusted metadata, invitations, custom policies, normalization, invalid inputs,
and unknown tools. CI runs build and tests on Node 22 without package installs.
The original classifier tests were ported with generic names and the stricter
multiplexed-action expectation. Runtime state, replay stores, decision persistence,
card rendering, sender authorization, and deployment wiring were excluded along
with their integration tests. The extracted classifier needs no external helper
imports; all pure policy and normalization helpers are local.

## Limitations

This is a conservative policy aid, not a sandbox or semantic code analyzer. It
cannot infer hidden effects from tool implementations, command text, arbitrary
nested parameters, or misleading tool names. Hosts must audit tool contracts,
validate schemas, enforce authorization, and arrange rollback independently.
Name normalization can alias different spellings; avoid registering conflicting
contracts. TypeScript declarations are supplied but the dependency-free build
checks JavaScript syntax only. Only the three classes are exported; runtime
allow/deny/delegate decisions belong to the integrating host.

## License

MIT. See [LICENSE](LICENSE).
