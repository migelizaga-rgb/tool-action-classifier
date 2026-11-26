/** @type {Readonly<{READ_ONLY: 'read-only', REVERSIBLE: 'reversible', IRREVERSIBLE: 'irreversible'}>} */
export const CLASSES = Object.freeze({
  READ_ONLY: 'read-only', REVERSIBLE: 'reversible', IRREVERSIBLE: 'irreversible',
});

/** Generic example contracts; hosts must verify these effects in their tools. */
export const DEFAULT_POLICY = Object.freeze({
  toolPolicies: Object.freeze({
    'files.read': CLASSES.READ_ONLY,
    'files.list': CLASSES.READ_ONLY,
    'files.search': CLASSES.READ_ONLY,
    'files.create': CLASSES.REVERSIBLE,
    'files.edit': CLASSES.REVERSIBLE,
    'files.move': CLASSES.REVERSIBLE,
    'email.search': CLASSES.READ_ONLY,
    'email.read': CLASSES.READ_ONLY,
    'email.list': CLASSES.READ_ONLY,
    'email.draft': CLASSES.REVERSIBLE,
    'email.create.draft': CLASSES.REVERSIBLE,
    'message.search': CLASSES.READ_ONLY,
    'message.read': CLASSES.READ_ONLY,
    'message.list': CLASSES.READ_ONLY,
    'calendar.list': CLASSES.READ_ONLY,
    'calendar.read': CLASSES.READ_ONLY,
    'calendar.create': CLASSES.REVERSIBLE,
  }),
});
