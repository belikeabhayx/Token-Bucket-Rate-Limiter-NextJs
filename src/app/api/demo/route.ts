import { NextRequest, NextResponse } from "next/server";
import { getService } from "@/lib/rate-limit/adapters/singleton";
import { ENDPOINT_CONFIGS, buildHeaders } from "@/lib/rate-limit/adapters/config-presets";
import { BucketKey } from "@/lib/rate-limit/types";

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const config = ENDPOINT_CONFIGS["demo"]!;
  const key = BucketKey.compose(userId, "demo");
  const service = getService();

  const result = await service.consume(userId, "demo", { key, tokens: 1, config });
  const headers = buildHeaders({
    capacity: result.capacity,
    remaining: result.tokensRemaining,
    retryAfterMs: result.retryAfterMs,
    resetAt: result.resetAt,
  });

  if (!result.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", retryAfterMs: result.retryAfterMs },
      { status: 429, headers },
    );
  }

  return NextResponse.json(
    { message: "Demo endpoint response", userId, tokensRemaining: result.tokensRemaining },
    { status: 200, headers },
  );
}
