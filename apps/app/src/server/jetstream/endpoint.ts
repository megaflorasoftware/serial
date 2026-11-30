import WebSocket from "ws";
import { normalizeService, StreamFailure } from "./protocol";
import { isLegacyJetstream } from "~/lib/jetstream-endpoint";
import { serialHeaders } from "~/server/http/publicHttp";
import { retryAfter } from "~/server/http/retryAfter";

/**
 * What the v2 endpoint said: it opened a connection, it asked for
 * credentials, or it is not there and the host speaks v1.
 */
type ProbeAnswer = "v2" | "credentials" | "legacy";

const answers = new Map<string, Promise<ProbeAnswer>>();

/**
 * Probes a service, sharing a probe already under way. Only an opened v2
 * connection is remembered for the life of the process. Any other answer is
 * not: one misrouted request gives a v1 answer too, so the next caller asks
 * again.
 */
function probe(service: string): Promise<ProbeAnswer> {
  const existing = answers.get(service);
  if (existing) return existing;
  const answer = probeV2(service);
  answers.set(service, answer);
  void answer.then(
    (found) => {
      if (found !== "v2") answers.delete(service);
    },
    () => answers.delete(service),
  );
  return answer;
}

/**
 * The service a configuration starts on before there is a checkpoint.
 * Availability and authentication failures never downgrade: a v2 endpoint
 * that asks for credentials gets the configured ones from the connection.
 */
export async function resolveStreamService(endpoint: string): Promise<string> {
  const service = normalizeService(endpoint);
  if (isLegacyJetstream(service)) return service;
  return (await probe(service)) === "legacy"
    ? new URL("/subscribe", service).href
    : service;
}

/** Whether the service's v2 endpoint opens a connection: the only answer that moves a v1 checkpoint. */
export async function acceptsV2(endpoint: string) {
  return (await probe(normalizeService(endpoint))) === "v2";
}

function probeV2(service: string): Promise<ProbeAnswer> {
  return new Promise((resolve, reject) => {
    const url = new URL(
      "/xrpc/network.bsky.jetstream.subscribeEvents",
      service,
    );
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url, "xrpc.v1.json", {
      headers: Object.fromEntries(serialHeaders()),
      handshakeTimeout: 10_000,
    });
    socket.on("error", () => reject(new StreamFailure("protocol-detection")));
    socket.on("open", () => {
      resolve("v2");
      socket.close();
    });
    socket.on("unexpected-response", (_request, response) => {
      response.resume();
      if (response.statusCode === 404 || response.statusCode === 501)
        resolve("legacy");
      else if (response.statusCode === 401 || response.statusCode === 403)
        resolve("credentials");
      else
        reject(
          new StreamFailure(
            "protocol-detection",
            response.statusCode,
            retryAfter(String(response.headers["retry-after"] ?? "")),
          ),
        );
      socket.terminate();
    });
  });
}
