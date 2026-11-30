import { captureException } from "../logger";
import { streamFailure } from "./protocol";
import { errorChain } from "~/server/errorChain";

const reported = new WeakSet<object>();
/** A run of the same failure reports this often, not once each. */
const REPEATED_REPORT_INTERVAL_MS = 60_000;

export type StreamReporter = ReturnType<typeof createStreamReporter>;

/** One report per error object, including errors retried inside the SDK. */
export function createStreamReporter(service: string, signal?: AbortSignal) {
  return (error: unknown, operation: string) => {
    if (
      signal?.aborted ||
      (error instanceof Error && error.name === "AbortError")
    )
      return;
    const chain = errorChain(error);
    if (chain.some((entry) => reported.has(entry))) return;
    for (const entry of chain) reported.add(entry);
    // Transport error messages/cause chains can contain authenticated URLs or record bodies.
    const status = streamFailure(error)?.status;
    captureException(new Error(`Jetstream ${operation} failed`), {
      operation,
      service,
      status,
      errorType: error instanceof Error ? error.name : "unknown",
    });
  };
}

/**
 * Reports `operation` at most once a minute, so a burst of one failure cannot
 * flood error tracking.
 */
export function createRepeatedReport(
  report: StreamReporter,
  operation: string,
) {
  let reportedAt = Number.NEGATIVE_INFINITY;
  return (error: unknown) => {
    const now = Date.now();
    if (now - reportedAt < REPEATED_REPORT_INTERVAL_MS) return;
    reportedAt = now;
    report(error, operation);
  };
}
