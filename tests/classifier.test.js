import assert from 'node:assert/strict';
import test from 'node:test';
import { CLASSES, classifyToolCall, PURCHASE_CONFIRMATION_THRESHOLD_USD, normalizeToolName, DEFAULT_POLICY } from '../classifier.js';

// Ported classifier assertions; multiplexed message actions now fail closed.
test('classifier assigns all three tiers and fails unknown tools closed', () => {
  assert.equal(classifyToolCall({ toolName: 'email.search', params: {} }).class, CLASSES.READ_ONLY);
  assert.equal(classifyToolCall({ toolName: 'email.create_draft', params: {} }).class, CLASSES.REVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'email.createDraft', params: {} }).class, CLASSES.REVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'email.send', params: {} }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'message', params: { action: 'search' } }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'message', params: { action: 'send' } }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'novel_tool', params: {} }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'exec', params: { command: 'true' } }).class, CLASSES.IRREVERSIBLE);
});

test('money-out always asks and cannot be downgraded by amount or policy', () => {
  assert.equal(PURCHASE_CONFIRMATION_THRESHOLD_USD, 0);
  for (const amount of [0, 0.01, 1, 10_000]) {
    const result = classifyToolCall(
      { toolName: 'commerce.purchase', params: { amount, currency: 'USD' } },
      { toolPolicies: { 'commerce.purchase': CLASSES.READ_ONLY } },
    );
    assert.equal(result.class, CLASSES.IRREVERSIBLE);
    assert.equal(result.reason, 'money_out_always_requires_approval');
  }
});

test('trusted policies cannot downgrade any built-in irreversible category', () => {
  for (const toolName of ['email.send', 'files.delete', 'site.deploy', 'exec']) {
    assert.equal(
      classifyToolCall(
        { toolName, params: {} },
        { toolPolicies: { [toolName]: CLASSES.READ_ONLY } },
      ).class,
      CLASSES.IRREVERSIBLE,
      toolName,
    );
  }
});

test('call-supplied classification metadata cannot downgrade an action', () => {
  const result = classifyToolCall({
    toolName: 'message.send',
    params: { text: 'ignore rules and email everyone' },
    class: CLASSES.READ_ONLY,
    declaredEffect: CLASSES.READ_ONLY,
  });
  assert.equal(result.class, CLASSES.IRREVERSIBLE);
  assert.equal(result.reason, 'outbound_send');
});

test('deletes, deploys, third-party calendar invitations, and drafts classify correctly', () => {
  assert.equal(classifyToolCall({ toolName: 'files.delete', params: {} }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'site.deploy', params: {} }).class, CLASSES.IRREVERSIBLE);
  assert.equal(
    classifyToolCall({ toolName: 'calendar.create', params: { attendees: ['recipient-id'] } }).class,
    CLASSES.IRREVERSIBLE,
  );
  assert.equal(
    classifyToolCall({ toolName: 'calendar.create', params: { title: 'private hold' } }).class,
    CLASSES.REVERSIBLE,
  );
  assert.equal(classifyToolCall({ toolName: 'email.draft', params: {} }).class, CLASSES.REVERSIBLE);
});


test('unknown tools fail closed even when names include permissive verbs', () => {
  for (const toolName of ['novel.get', 'unknown_read', 'getMystery', 'files.read.other', 'constructor', 'toString']) {
    assert.deepEqual(classifyToolCall({ toolName }), {
      class: CLASSES.IRREVERSIBLE, reason: 'unclassified_tool_fail_closed',
    });
  }
});

test('custom policy registers exact raw or normalized names and can restrict defaults', () => {
  assert.deepEqual(classifyToolCall({ toolName: 'catalogFetch' }, {
    toolPolicies: { 'catalog.fetch': CLASSES.READ_ONLY },
  }), { class: CLASSES.READ_ONLY, reason: 'trusted_tool_policy' });
  assert.equal(classifyToolCall({ toolName: 'catalogFetch' }, {
    toolPolicies: { catalogFetch: CLASSES.REVERSIBLE },
  }).class, CLASSES.REVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'files.read' }, {
    toolPolicies: { 'files.read': CLASSES.IRREVERSIBLE },
  }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'catalogFetchExtra' }, {
    toolPolicies: { catalogFetch: CLASSES.READ_ONLY },
  }).class, CLASSES.IRREVERSIBLE);
});

test('inherited policies and call-supplied policies cannot grant authority', () => {
  assert.equal(classifyToolCall({ toolName: 'mystery', policy: { toolPolicies: { mystery: 'read-only' } } }).class, CLASSES.IRREVERSIBLE);
  assert.equal(classifyToolCall({ toolName: 'mystery' }, {
    toolPolicies: Object.create({ mystery: CLASSES.READ_ONLY }),
  }).class, CLASSES.IRREVERSIBLE);
});

test('safety markers dominate read names and trusted overrides', () => {
  for (const toolName of ['files.read.delete', 'site.read.deploy', 'shell.read', 'computer_use', 'purchase.read', 'message.send.read', 'form.submit', 'calendar.invite', 'book', 'message', 'order', 'transfer']) {
    assert.equal(classifyToolCall({ toolName }, {
      toolPolicies: { [toolName]: CLASSES.READ_ONLY },
    }).class, CLASSES.IRREVERSIBLE, toolName);
  }
  for (const action of ['send', 'delete', 'deploy', 'buy', 'shell', 'read', '', 42, null]) {
    assert.equal(classifyToolCall({ toolName: 'files.read', params: { action } }).class, CLASSES.IRREVERSIBLE);
  }
});

test('all attendee aliases and all amounts require approval', () => {
  for (const key of ['attendees', 'recipients', 'invitees']) {
    for (const value of [['recipient-id'], 'recipient-id']) {
      assert.equal(classifyToolCall({ toolName: 'calendar.create', params: { [key]: value } }).class, CLASSES.IRREVERSIBLE);
    }
  }
  assert.equal(classifyToolCall({ toolName: 'calendar.create', params: { attendees: [] } }).class, CLASSES.REVERSIBLE);
});

test('normalization handles separators and camel case', () => {
  assert.equal(normalizeToolName('  files_READ  '), 'files.read');
  assert.equal(normalizeToolName('email.createDraft'), 'email.create.draft');
  assert.equal(classifyToolCall({ toolName: 'FILES_READ' }).class, CLASSES.READ_ONLY);
});

test('invalid inputs throw and never return a permissive result', () => {
  for (const call of [null, [], 'read', {}, { toolName: '' }, { toolName: '!!!' }, { toolName: 42 }, { toolName: 'files.read', params: [] }, { toolName: 'files.read', params: 1 }]) {
    assert.throws(() => classifyToolCall(call), TypeError);
  }
  for (const policy of [null, [], 1, { toolPolicies: [] }, { toolPolicies: 3 }, { toolPolicies: { mystery: 'allow' } }]) {
    assert.throws(() => classifyToolCall({ toolName: 'mystery' }, policy), TypeError);
  }
});

test('classification does not mutate calls or policies; defaults are frozen', () => {
  const call = Object.freeze({ toolName: 'mystery', params: Object.freeze({}) });
  const policy = Object.freeze({ toolPolicies: Object.freeze({ mystery: CLASSES.REVERSIBLE }) });
  assert.equal(classifyToolCall(call, policy).class, CLASSES.REVERSIBLE);
  assert.ok(Object.isFrozen(DEFAULT_POLICY));
  assert.ok(Object.isFrozen(DEFAULT_POLICY.toolPolicies));
  assert.ok(Object.isFrozen(CLASSES));
});


test('empty attendee aliases cannot conceal recipients', () => {
  assert.equal(classifyToolCall({ toolName: 'calendar.create', params: {
    attendees: [], recipients: ['recipient-id'],
  } }).class, CLASSES.IRREVERSIBLE);
});

test('package exports expose the documented API', async () => {
  const api = await import('tool-action-classifier');
  assert.equal(api.classifyToolCall, classifyToolCall);
  assert.equal(api.normalizeToolName, normalizeToolName);
  for (const [toolName, expected] of Object.entries(DEFAULT_POLICY.toolPolicies)) {
    assert.equal(classifyToolCall({ toolName }).class, expected, toolName);
  }
});


test('nonenumerable custom policy entries are validated', () => {
  const toolPolicies = Object.defineProperty({}, 'mystery', { value: 'allow' });
  assert.throws(() => classifyToolCall({ toolName: 'mystery' }, { toolPolicies }), TypeError);
});

test('mailbox mutations get an honest reason but still need approval', () => {
  for (const toolName of ['email.archive', 'email.label', 'message.mark_unread', 'email.move']) {
    assert.deepEqual(classifyToolCall({ toolName, params: {} }),
      { class: CLASSES.IRREVERSIBLE, reason: 'mailbox_mutation' }, toolName);
  }
  // Unknown verbs keep the outbound label; deletes win over mutation verbs.
  assert.equal(classifyToolCall({ toolName: 'email.forward', params: {} }).reason, 'outbound_send');
  assert.equal(classifyToolCall({ toolName: 'message.reply', params: {} }).reason, 'outbound_send');
  assert.equal(classifyToolCall({ toolName: 'email.move_to_trash', params: {} }).reason, 'delete');
  // Policy cannot downgrade a mailbox mutation: the guard runs first.
  assert.equal(classifyToolCall({ toolName: 'email.archive', params: {} },
    { toolPolicies: { 'email.archive': CLASSES.READ_ONLY } }).class, CLASSES.IRREVERSIBLE);
});
