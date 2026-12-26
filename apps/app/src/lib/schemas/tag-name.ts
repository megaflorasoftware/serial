import { z } from "zod";

const MIN_TAG_NAME_LENGTH = 2;

/**
 * Measured with `length`, where most single emoji already count as two, so
 * a Tag can be named with one. `z.string().min()` counts code points and
 * would refuse it.
 */
export const tagNameSchema = z
  .string()
  .refine((name) => name.length >= MIN_TAG_NAME_LENGTH, {
    error: `Tag names need at least ${MIN_TAG_NAME_LENGTH} characters`,
  });
