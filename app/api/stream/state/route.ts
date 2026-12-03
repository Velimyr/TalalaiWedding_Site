import { NextResponse } from "next/server";
import { getPublicState, requireKv, StreamError } from "@/lib/stream/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Публічний стан стріму. Його щосекунди питають усі глядачі й екран, тож
 * відповідь кешується на CDN Vercel на 1 секунду: скільки б не було
 * глядачів, до Redis доходить приблизно один запит на секунду.
 */
export async function GET() {
  try {
    const state = await getPublicState(requireKv());
    return NextResponse.json(state, {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=1, stale-while-revalidate=1",
      },
    });
  } catch (error) {
    if (error instanceof StreamError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
