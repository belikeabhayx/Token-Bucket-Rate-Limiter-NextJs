import { NextRequest, NextResponse } from "next/server";
import { getService } from "@/lib/rate-limit/adapters/singleton";
import { ENDPOINT_CONFIGS, buildHeaders } from "@/lib/rate-limit/adapters/config-presets";
import { BucketKey } from "@/lib/rate-limit/types";

export async function POST(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const config = ENDPOINT_CONFIGS["login"]!;
  const key = BucketKey.compose(userId, "login");
  const service = getService("closed");

  const result = await service.consume(userId, "login", { key, tokens: 1, config });
  const headers = buildHeaders({
    capacity: result.capacity,
    remaining: result.tokensRemaining,
    retryAfterMs: result.retryAfterMs,
    resetAt: result.resetAt,
  });

  if (!result.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait.", retryAfterMs: result.retryAfterMs },
      { status: 429, headers },
    );
  }

  return NextResponse.json({ message: "Login attempt processed", userId }, { status: 200, headers });
}
