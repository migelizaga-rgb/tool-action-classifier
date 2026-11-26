import { CLASSES, DEFAULT_POLICY } from './policy.js';
export { CLASSES, DEFAULT_POLICY } from './policy.js';

/** Purchases require approval at every amount, including zero. */
export const PURCHASE_CONFIRMATION_THRESHOLD_USD = 0;
const MONEY_MARKERS = ['booking', 'checkout', 'commerce', 'order', 'payment', 'purchase', 'trade', 'transfer'];
const OPAQUE_TOOLS = new Set(['bash', 'browser', 'computer', 'computer_use', 'exec', 'execute', 'powershell', 'run', 'shell', 'terminal']);
const DESTRUCTIVE_VERBS = new Set(['delete', 'destroy', 'erase', 'purge', 'remove', 'trash']);
const OUTBOUND_VERBS = new Set(['send', 'submit', 'ship', 'invite']);
const MAILBOX_MUTATIONS = new Set(['archive', 'label', 'mark', 'move', 'star', 'unarchive', 'unlabel', 'unstar']);

/**
 * @typedef {'read-only' | 'reversible' | 'irreversible'} ActionClass
 * @typedef {{toolName: string, params?: Record<string, unknown>}} ToolCall
 * @typedef {{toolPolicies?: Readonly<Record<string, ActionClass>>}} Policy
 * @typedef {{class: ActionClass, reason: string}} Classification
 */

/** Normalize camel case and separators to lowercase dotted names.
 * @param {string} toolName
 * @returns {string}
 */
export function normalizeToolName(toolName) {
  if (typeof toolName !== 'string' || !toolName.trim()) {
    throw new TypeError('toolName must be a non-empty string');
  }
  const normalized = toolName
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1.$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  if (!normalized) throw new TypeError('toolName must contain letters or digits');
  return normalized;
}

function toolTokens(normalizedToolName) {
  return normalizedToolName.split('.').filter(Boolean);
}

function containsMarker(normalizedToolName, markers) {
  return markers.some((marker) => normalizedToolName.includes(marker));
}

function argsContainAttendees(args) {
  if (!args || typeof args !== 'object') return false;
  return ['attendees', 'recipients', 'invitees'].some(key => {
    const value = args[key];
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
  });
}

function isPurchaseTool(normalizedToolName, tokens) {
  if (tokens.some((token) => ['book', 'buy', 'checkout', 'pay', 'purchase'].includes(token))) return true;
  if (!containsMarker(normalizedToolName, MONEY_MARKERS)) return false;
  return tokens.some((token) => [
    'book',
    'buy',
    'checkout',
    'confirm',
    'create',
    'execute',
    'order',
    'pay',
    'place',
    'purchase',
    'send',
    'submit',
    'trade',
    'transfer',
  ].includes(token));
}

/**
 * Classify a tool call without executing it or reading runtime state.
 * Policy must be supplied by the host, never by the tool-call author.
 * Invalid inputs throw TypeError; callers must deny execution on errors.
 * @param {ToolCall} toolCall
 * @param {Policy} [policy]
 * @returns {Classification}
 */
export function classifyToolCall(toolCall, policy = {}) {
  if (!toolCall || typeof toolCall !== 'object' || Array.isArray(toolCall)) {
    throw new TypeError('toolCall must be an object');
  }
  const normalized = normalizeToolName(toolCall.toolName);
  const tokens = toolTokens(normalized);
  const params = toolCall.params ?? {};
  if (typeof params !== 'object' || Array.isArray(params)) throw new TypeError('params must be an object');
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) throw new TypeError('policy must be an object');
  const entries = policy.toolPolicies ?? {};
  if (typeof entries !== 'object' || Array.isArray(entries)) throw new TypeError('toolPolicies must be an object');
  // Own entries only: inherited properties never grant tool authority.
  for (const key of Object.getOwnPropertyNames(entries)) {
    const value = entries[key];
    if (!Object.values(CLASSES).includes(value)) throw new TypeError('invalid configured class');
  }
  const configured = Object.hasOwn(entries, toolCall.toolName) ? entries[toolCall.toolName]
    : Object.hasOwn(entries, normalized) ? entries[normalized] : undefined;
  const action = typeof params.action === 'string' && params.action.trim()
    ? normalizeToolName(params.action) : '';
  const actionTokens = toolTokens(action);
  const allTokens = [...tokens, ...actionTokens];
  const irreversible = reason => ({ class: CLASSES.IRREVERSIBLE, reason });

  // Safety guards precede both default and custom policy entries. Action selectors
  // receive the same checks as tool names, so a generic reader cannot hide a send.
  if (isPurchaseTool(normalized, tokens) || (action && isPurchaseTool(action, actionTokens))) {
    return irreversible('money_out_always_requires_approval');
  }
  if (allTokens.some(token => OUTBOUND_VERBS.has(token))
    || (tokens.includes('calendar') && argsContainAttendees(params))) {
    return irreversible('outbound_send');
  }
  // Catch-all for mailbox tools whose verb is not a known read. Unknown verbs
  // (reply, forward, post, archive, label, ...) all land here.
  const mailboxRead = tokens.includes('email')
    ? ['draft', 'get', 'list', 'read', 'search']
    : ['get', 'list', 'read', 'search'];
  if ((tokens.includes('message') || tokens.includes('email'))
    && !tokens.some(token => mailboxRead.includes(token))) {
    // Known non-send mutations get an honest label but still need approval:
    // the classifier cannot verify that "archive" does not delete. Any other
    // unknown verb (reply, forward, post, ...) keeps the outbound label.
    if (allTokens.some(token => DESTRUCTIVE_VERBS.has(token))) return irreversible('delete');
    return irreversible(tokens.some(token => MAILBOX_MUTATIONS.has(token))
      ? 'mailbox_mutation' : 'outbound_send');
  }
  if (allTokens.includes('deploy')) return irreversible('deploy');
  if (allTokens.some(token => DESTRUCTIVE_VERBS.has(token))) return irreversible('delete');
  if (allTokens.some(token => OPAQUE_TOOLS.has(token)) || normalized === 'computer.use') {
    return irreversible('opaque_execution_surface_fail_closed');
  }
  // Multiplexed tools are deliberately opaque unless handled by a safety guard.
  if (Object.hasOwn(params, 'action')) return irreversible('action_selector_fail_closed');
  if (configured !== undefined) return { class: configured, reason: 'trusted_tool_policy' };
  if (Object.hasOwn(DEFAULT_POLICY.toolPolicies, normalized)) {
    const actionClass = DEFAULT_POLICY.toolPolicies[normalized];
    return { class: actionClass, reason: actionClass === CLASSES.READ_ONLY
      ? 'recognized_read_only_operation' : 'recognized_reversible_operation' };
  }
  return irreversible('unclassified_tool_fail_closed');
}
