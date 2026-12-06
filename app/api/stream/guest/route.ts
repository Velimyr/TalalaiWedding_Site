import { NextResponse } from "next/server";
import { TEXTS } from "@/config/stream";
import { readGuestId, setGuestCookie } from "@/lib/stream/auth";
import {
  getGuestState,
  gorko,
  newGuestId,
  registerGuest,
  requireGuest,
  requireKv,
  StreamError,
  submitText,
  voteKorovai,
  voteRiddle,
} from "@/lib/stream/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: unknown) => {
  if (error instanceof StreamError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(error);
  return NextResponse.json({ error: TEXTS.errors.generic }, { status: 500 });
};

const noStore = { "Cache-Control": "private, no-store" };

/** Стан поточного гостя (за кукою). */
export async function GET() {
  try {
    const state = await getGuestState(requireKv(), await readGuestId());
    return NextResponse.json(state, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}

/** Дії гостя: register | korovai | riddle | submit | gorko. */
export async function POST(request: Request) {
  try {
    const kv = requireKv();
    const payload = (await request.json()) as Record<string, unknown>;
    const guestId = await readGuestId();

    if (payload.action === "register") {
      const id = guestId ?? newGuestId();
      await registerGuest(kv, id, payload);
      const response = NextResponse.json(await getGuestState(kv, id), { headers: noStore });
      setGuestCookie(response, id);
      return response;
    }

    if (payload.action === "gorko") {
      return NextResponse.json({ gorko: await gorko(kv) }, { headers: noStore });
    }

    const guest = await requireGuest(kv, guestId);
    switch (payload.action) {
      case "korovai":
        await voteKorovai(kv, guest, payload.answers);
        break;
      case "riddle":
        await voteRiddle(kv, guest, payload.riddleId, payload.option);
        break;
      case "submit":
        await submitText(kv, guest, payload);
        break;
      default:
        throw new StreamError("Невідома дія");
    }
    return NextResponse.json(await getGuestState(kv, guest.id), { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
