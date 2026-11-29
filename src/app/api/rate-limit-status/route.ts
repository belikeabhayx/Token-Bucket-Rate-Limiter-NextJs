import { NextRequest, NextResponse } from "next/server";
import { getService, clearStorage } from "@/lib/rate-limit/adapters/singleton";
import { ENDPOINT_CONFIGS } from "@/lib/rate-limit/adapters/config-presets";
import { BucketKey } from "@/lib/rate-limit/types";

/** GET /api/rate-limit-status?user=alice&endpoint=demo — read bucket state */
export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const endpoint = req.nextUrl.searchParams.get("endpoint") ?? "demo";
  const config = ENDPOINT_CONFIGS[endpoint] ?? ENDPOINT_CONFIGS["demo"]!;
  const key = BucketKey.compose(userId, endpoint);
  const service = getService();

  const peek = await service.peek(key, config);

  return NextResponse.json({
    userId,
    endpoint,
    tokens: peek.availableTokens,
    capacity: peek.state.capacity,
    refillRate: peek.state.refillRate,
    lastRefillAt: peek.state.lastRefillAt,
    fullAt: peek.fullAt,
    timeToFullMs: peek.timeToFull,
  });
}

/** DELETE /api/rate-limit-status?user=alice&endpoint=demo — reset bucket */
export async function DELETE(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const endpoint = req.nextUrl.searchParams.get("endpoint") ?? "demo";
  const config = ENDPOINT_CONFIGS[endpoint] ?? ENDPOINT_CONFIGS["demo"]!;

  if (userId === "__all__") {
    const adminToken = process.env.ADMIN_RESET_TOKEN;
    const providedToken = req.headers.get("x-admin-token");
    if (
      (process.env.NODE_ENV === "production" && !adminToken) ||
      (adminToken && providedToken !== adminToken)
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    clearStorage();
    return NextResponse.json({ message: "All buckets cleared" });
  }

  const key = BucketKey.compose(userId, endpoint);
  const service = getService();
  const state = await service.reset(key, config);

  return NextResponse.json({ message: "Bucket reset", state });
}
