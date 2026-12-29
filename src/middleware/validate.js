import { AppError } from "../utils/errors.js";

/**
 * Validates req[source] ("body" | "params" | "query") against a Zod schema
 * and replaces req[source] with the parsed, coerced, stripped value.
 */
export function validate(schema, source = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      return next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          firstIssue?.message || "Invalid request data.",
          {
            details: result.error.issues.map((issue) => ({
              field: issue.path.join("."),
              message: issue.message,
            })),
          }
        )
      );
    }

    req[source] = result.data;
    return next();
  };
}
