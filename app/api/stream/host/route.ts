import { NextResponse } from "next/server";
import {
  checkHostPassword,
  clearHostCookie,
  isHost,
  setHostCookie,
} from "@/lib/stream/auth";
import { getHostState, hostAction, requireKv, StreamError } from "@/lib/stream/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

const fail = (error: unknown) => {
  if (error instanceof StreamError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(error);
  return NextResponse.json({ error: "Server error" }, { status: 500 });
};

const unauthorized = () =>
  NextResponse.json({ error: "Потрібен вхід ведучого" }, { status: 401, headers: noStore });

/** Повний стан для панелі ведучого, з усіма текстами гостей. */
export async function GET() {
  try {
    if (!(await isHost())) return unauthorized();
    return NextResponse.json(await getHostState(requireKv()), { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}

/** Вхід/вихід ведучого і всі дії панелі. */
export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as Record<string, unknown>;

    if (payload.type === "login") {
      // Невелика пауза ускладнює перебір пароля.
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (!checkHostPassword(payload.password)) {
        return NextResponse.json({ error: "Неправильний пароль" }, { status: 401 });
      }
      const response = NextResponse.json({ ok: true }, { headers: noStore });
      setHostCookie(response);
      return response;
    }

    if (payload.type === "logout") {
      const response = NextResponse.json({ ok: true }, { headers: noStore });
      clearHostCookie(response);
      return response;
    }

    if (!(await isHost())) return unauthorized();
    await hostAction(requireKv(), payload);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
