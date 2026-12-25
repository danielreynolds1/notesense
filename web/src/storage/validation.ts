// Damaged data and data requiring a different reader have different remedies.
export class DocumentError extends Error {
  constructor(readonly reason: "unsupported" | "damaged") {
    super(
      reason === "unsupported"
        ? "This page needs a different version of NoteSense."
        : "This page is damaged or incomplete.",
    );
  }
}

export function valid(condition: unknown): asserts condition {
  if (!condition) throw new DocumentError("damaged");
}

export function supported(condition: unknown): asserts condition {
  if (!condition) throw new DocumentError("unsupported");
}

export function record(value: unknown): Record<string, unknown> {
  valid(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

export function fields(value: unknown, required: string[], optional: string[] = []) {
  const object = record(value);
  supported(Object.keys(object).every((key) => required.includes(key) || optional.includes(key)));
  valid(required.every((key) => Object.hasOwn(object, key)));
  return object;
}

export function identifier(value: unknown) {
  valid(typeof value === "string" && value.trim().length > 0 && value === value.trim());
  return value;
}

export function finite(value: unknown) {
  valid(typeof value === "number" && Number.isFinite(value));
  return value;
}

export function version(value: unknown) {
  valid(Number.isSafeInteger(value) && finite(value) > 0);
  supported(value === 1);
}

export function collection(value: unknown): readonly unknown[] {
  valid(Array.isArray(value));
  return value;
}
