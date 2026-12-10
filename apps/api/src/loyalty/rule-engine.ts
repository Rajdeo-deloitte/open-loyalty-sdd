import { BadRequestException } from '@nestjs/common';
import Decimal from 'decimal.js';

type Operator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'exists';
type ConditionValue = string | number | boolean | null | Array<string | number | boolean>;
interface Condition {
  path: string;
  op: Operator;
  value?: ConditionValue;
}
interface ConditionSet {
  all?: Condition[];
  any?: Condition[];
}

function isPrimitive(value: unknown): value is string | number | boolean | null {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

function parseConditionSet(value: unknown): ConditionSet {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Campaign conditions must be an object' });
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => key !== 'all' && key !== 'any') || keys.length !== 1) {
    throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Use exactly one of all or any for campaign conditions' });
  }
  const mode = keys[0] as 'all' | 'any';
  const entries = record[mode];
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 25) {
    throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Campaign rules must contain between 1 and 25 conditions' });
  }
  const conditions = entries.map((entry): Condition => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Each campaign condition must be an object' });
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.path !== 'string'
      || !/^(eventType|amount|currency|attributes\.[A-Za-z0-9_.-]{1,120})$/.test(item.path)
      || typeof item.op !== 'string'
      || !['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'exists'].includes(item.op)
    ) {
      throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Campaign condition uses an unsupported path or operator' });
    }
    if (item.op !== 'exists' && !isPrimitive(item.value) && !(Array.isArray(item.value) && item.value.every(isPrimitive))) {
      throw new BadRequestException({ code: 'INVALID_CAMPAIGN_RULE', message: 'Campaign comparison values must be primitive values' });
    }
    return {
      path: item.path,
      op: item.op as Operator,
      ...(item.value === undefined ? {} : { value: item.value as ConditionValue }),
    };
  });
  return { [mode]: conditions };
}

function valueAtPath(event: Record<string, unknown>, path: string): unknown {
  const segments = path.split('.');
  let value: unknown = event;
  for (const segment of segments) {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

function compare(actual: unknown, condition: Condition): boolean {
  if (condition.op === 'exists') return actual !== undefined && actual !== null;
  if (condition.op === 'in') return Array.isArray(condition.value) && condition.value.some((value) => compare(actual, { ...condition, op: 'eq', value }));
  if (condition.op === 'eq') return actual === condition.value;
  if (condition.op === 'neq') return actual !== condition.value;
  if (actual === undefined || actual === null || condition.value === undefined || condition.value === null) return false;
  const left = decimalValue(actual);
  const right = decimalValue(condition.value);
  if (!left || !right) return false;
  switch (condition.op) {
    case 'gt': return left.greaterThan(right);
    case 'gte': return left.greaterThanOrEqualTo(right);
    case 'lt': return left.lessThan(right);
    case 'lte': return left.lessThanOrEqualTo(right);
    default: return false;
  }
}

function decimalValue(value: unknown): Decimal | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  return new Decimal(normalized);
}

export function validateCampaignConditions(value: unknown): ConditionSet {
  return parseConditionSet(value);
}

export function campaignMatches(value: unknown, event: Record<string, unknown>): boolean {
  const set = parseConditionSet(value);
  if (set.all) return set.all.every((condition) => compare(valueAtPath(event, condition.path), condition));
  return (set.any ?? []).some((condition) => compare(valueAtPath(event, condition.path), condition));
}
