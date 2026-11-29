import { NextRequest } from "next/server";
import { eventBus } from "@/lib/rate-limit/adapters/singleton";
import type { SSEEvent } from "@/lib/rate-limit/types";
import { TimestampMs } from "@/lib/rate-limit/types";

/**
 * GET /api/sse — Server-Sent Events stream for the realtime dashboard.
 *
 * Why SSE over WebSocket?
 * - SSE is unidirectional (server → client). Our dashboard only needs server push.
 * - SSE uses plain HTTP; WebSocket requires an upgrade handshake.
 * - SSE reconnects automatically in the browser on disconnect.
 * - Next.js App Router supports streaming responses natively via ReadableStream.
 * - WebSocket would require a separate ws server or a Next.js custom server.
 *
 * Why SSE over polling?
 * - Polling creates unnecessary requests when nothing has changed.
 * - SSE is push-based: events arrive in <1ms of being emitted.
 * - One persistent connection vs N polling requests per second.
 *
 * Why SSE over Server Actions?
 * - Server Actions are request/response (RPC-style).
 * - They cannot stream multiple events over time.
 * - SSE is the right tool for streaming realtime data.
 *
 * Format: Each event is `data: <JSON>\n\n` (SSE spec).
 */
export async function GET(_req: NextRequest) {
  const encoder = new TextEncoder();

  function formatEvent(event: SSEEvent): Uint8Array {
    return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
  }

  const stream = new ReadableStream({
    start(controller) {
      // Send an immediate "connected" event so the client knows the stream is live.
      controller.enqueue(
        formatEvent({
          type: "connected",
          payload: { timestamp: TimestampMs.now() },
        }),
      );

      // Subscribe to the in-process event bus.
      const unsub = eventBus.subscribe((event) => {
        try {
          controller.enqueue(formatEvent(event));
        } catch {
          // Stream was closed (client disconnected). Unsubscribe to prevent leaks.
          unsub();
        }
      });

      // Keep-alive ping every 15 seconds to prevent proxy/firewall timeouts.
      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(keepAlive);
          unsub();
        }
      }, 15_000);

      // Cleanup when the client disconnects.
      // Note: ReadableStream cancel is called when the response body is closed.
      return () => {
        clearInterval(keepAlive);
        unsub();
      };
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no", // Disable Nginx buffering (important for SSE)
    },
  });
}
