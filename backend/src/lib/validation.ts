import {
  ALLOWED_COLORS,
  ALLOWED_LABEL_STYLES,
  type DiskColor,
  type LabelStyle,
} from "./diskOptions";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; field: string; message: string };

export interface DiskMetadataInput {
  name: string;
  creatorLabel: string;
  colors: DiskColor[];
  labelStyle: LabelStyle;
}

const MAX_BODY_BYTES = 16 * 1024;
const MAX_TEXT_LENGTH = 50;
const MAX_COLORS = 4;

function fail(field: string, message: string): { ok: false; field: string; message: string } {
  return { ok: false, field, message };
}

/** Parses a raw request body into a JSON object. Messages never echo the body. */
export function parseRequestBody(rawBody: string | null): ValidationResult<Record<string, unknown>> {
  if (rawBody === null || rawBody === undefined || rawBody === "") {
    return fail("body", "Request body is required");
  }
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return fail("body", "Request body is too large");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return fail("body", "Request body must be valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return fail("body", "Request body must be a JSON object");
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

/** Validates and normalizes the four disk metadata fields; other fields are ignored. */
export function validateDiskMetadata(body: unknown): ValidationResult<DiskMetadataInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return fail("body", "Request body must be a JSON object");
  }
  const input = body as Record<string, unknown>;

  if (typeof input.name !== "string") {
    return fail("name", "name must be a string");
  }
  const name = input.name.trim();
  if (name.length < 1 || name.length > MAX_TEXT_LENGTH) {
    return fail("name", "name must be 1 to 50 characters");
  }

  if (typeof input.creatorLabel !== "string") {
    return fail("creatorLabel", "creatorLabel must be a string");
  }
  const creatorLabel = input.creatorLabel.trim();
  if (creatorLabel.length > MAX_TEXT_LENGTH) {
    return fail("creatorLabel", "creatorLabel must be 0 to 50 characters");
  }

  const colors = input.colors;
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > MAX_COLORS) {
    return fail("colors", "colors must be an array of 1 to 4 allowed values");
  }
  const allowedColors: readonly string[] = ALLOWED_COLORS;
  if (!colors.every((c) => typeof c === "string" && allowedColors.includes(c))) {
    return fail("colors", "colors must contain only allowed values");
  }

  const allowedStyles: readonly string[] = ALLOWED_LABEL_STYLES;
  if (typeof input.labelStyle !== "string" || !allowedStyles.includes(input.labelStyle)) {
    return fail("labelStyle", "labelStyle must be an allowed value");
  }

  return {
    ok: true,
    value: {
      name,
      creatorLabel,
      colors: colors as DiskColor[],
      labelStyle: input.labelStyle as LabelStyle,
    },
  };
}

/** Validates that the body has an integer `expectedGeneration` >= 0. */
export function validateExpectedGeneration(body: unknown): ValidationResult<number> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return fail("body", "Request body must be a JSON object");
  }
  const value = (body as Record<string, unknown>).expectedGeneration;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return fail("expectedGeneration", "expectedGeneration must be an integer of 0 or more");
  }
  return { ok: true, value };
}
