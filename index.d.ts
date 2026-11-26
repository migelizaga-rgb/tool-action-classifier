export type ActionClass = 'read-only' | 'reversible' | 'irreversible';
export interface ToolCall {
  toolName: string;
  params?: Record<string, unknown>;
}
/** Trusted host configuration. Own keys match raw or normalized names exactly. */
export interface Policy {
  toolPolicies?: Readonly<Record<string, ActionClass>>;
}
export interface Classification {
  class: ActionClass;
  reason: string;
}
/** Invalid inputs throw TypeError. Deny execution on any error. */
export declare function classifyToolCall(toolCall: ToolCall, policy?: Policy): Classification;
export declare function normalizeToolName(toolName: string): string;
export declare const CLASSES: Readonly<{
  READ_ONLY: 'read-only';
  REVERSIBLE: 'reversible';
  IRREVERSIBLE: 'irreversible';
}>;
export declare const DEFAULT_POLICY: Readonly<{
  toolPolicies: Readonly<Record<string, ActionClass>>;
}>;
export declare const PURCHASE_CONFIRMATION_THRESHOLD_USD: 0;
