/**
 * Signing deadlines are server timestamps, but the countdown runs on the
 * device. Attempts last two minutes, so a phone whose clock ran two minutes
 * fast saw every attempt as already expired, lost its signing controls, and
 * could never sign. The server always remained the authority on expiry.
 *
 * The offset comes from one server timestamp and the device time at which its
 * response arrived. Network latency makes the estimate slightly small, so the
 * corrected clock errs by that latency toward showing a little more time - never
 * by the minutes a skewed device clock can be off.
 */
export function serverClockOffset(serverNow: unknown, receivedAt: unknown): number {
  if (
    typeof serverNow !== "number" ||
    typeof receivedAt !== "number" ||
    !Number.isFinite(serverNow) ||
    !Number.isFinite(receivedAt) ||
    serverNow <= 0 ||
    receivedAt <= 0
  ) {
    return 0;
  }
  return serverNow - receivedAt;
}
