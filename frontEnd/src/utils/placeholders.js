// Text that was meant to be replaced before sending: "[X]", "[number]", "[Company]".
export const PLACEHOLDER_RE = /\[\s*(?:x{1,3}|y|n|#|%|x\s*%|number|amount|percentage|company|employer|name|date|year|(?:insert|add|your)\b[^\]\n]{0,30})\s*\]|lorem ipsum/gi;
