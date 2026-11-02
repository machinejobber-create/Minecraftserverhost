'use strict';

const SCHEMA_VERSION = 1;
const SECRET_KEY_RE = /(pass(?:word)?|secret|token|key|authorization|cookie)/i;

function isSecretKey(key) {
  return SECRET_KEY_RE.test(String(key || ''));
}

function redactValue(value) {
  if (value === undefined) return undefined;
  return '[REDACTED]';
}

