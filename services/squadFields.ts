// Readers for what a friend's app sends: each takes one untrusted value and gives it back
// typed, or throws, which makes the whole message invalid.

import { asRecord } from "../config/shared/objectValidation";

const MAX_COUNT = 1_000_000;
const MAX_RATE = 100_000;
const MAX_SECONDS = 7 * 24 * 3_600;

export class InvalidMessage extends Error {}

export function numberIn(value: unknown, max: number, min = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new InvalidMessage();
  }
  return value;
}

export function count(value: unknown): number {
  const read = numberIn(value, MAX_COUNT);
  if (!Number.isInteger(read)) throw new InvalidMessage();
  return read;
}

export const rate = (value: unknown): number => numberIn(value, MAX_RATE);
export const seconds = (value: unknown): number => numberIn(value, MAX_SECONDS);
export const percent = (value: unknown): number => numberIn(value, 100);

export function orNull<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null ? null : read(value);
}

export function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) throw new InvalidMessage();
  return value;
}

export function record(value: unknown): Record<string, unknown> {
  const read = asRecord(value);
  if (!read) throw new InvalidMessage();
  return read;
}

export function list<T>(value: unknown, max: number, read: (entry: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new InvalidMessage();
  return value.map(read);
}
