import crypto from "crypto";
import {
  KOROVAI,
  RIDDLES,
  SIDE_IDS,
  STREAM_LIMITS,
  SUBMISSION_KINDS,
  isGender,
  isSide,
  isStageId,
  isSubmissionKind,
  type Gender,
  type Side,
  type SubmissionKind,
} from "@/config/stream";
import { getKv, type Kv } from "@/lib/stream/kv";
import type {
  Control,
  FinaleResult,
  Guest,
  GuestState,
  HostState,
  OldestEntry,
  Phase,
  PublicState,
  SideTally,
  Submission,
  TitleHolder,
} from "@/lib/stream/types";

/**
 * Дані гри живуть під префіксом GAME і стираються кнопкою «Скинути» після
 * репетиції. Лічильник замовлень — окремо (ORDERS): це справжні замовлення,
 * скидання гри їх не чіпає.
 */
const GAME = "stream:game:";
const KEYS = {
  control: `${GAME}control`,
  guests: `${GAME}guests`,
  sideCount: `${GAME}side-count`,
  places: `${GAME}places`,
  scores: `${GAME}scores`,
  points: `${GAME}points`,
  activity: `${GAME}activity`,
  subs: (kind: SubmissionKind) => `${GAME}subs:${kind}`,
  sent: (kind: SubmissionKind) => `${GAME}sent:${kind}`,
  korovaiVotes: `${GAME}korovai:votes`,
  korovaiTally: `${GAME}korovai:tally`,
  riddleVotes: (id: string) => `${GAME}riddle:${id}:votes`,
  riddleTally: (id: string) => `${GAME}riddle:${id}:tally`,
  gorko: `${GAME}gorko`,
  ordersCounted: "stream:orders:counted",
  ordersBase: "stream:orders:base",
};

/** Скільки останніх «звідки дивлюся» показувати. */
const PLACES_SHOWN = 24;
/** Скільки схвалених записів тримати в топі найдавніших шлюбів. */
const OLDEST_SHOWN = 5;
/** Активність за кожну відповідь чи текст і за кожен отриманий бал. */
const ACTIVITY_PER_ACTION = 1;
const ACTIVITY_PER_POINT = 3;

/** Помилка, яку можна показати гостю чи ведучому як є. */
export class StreamError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function requireKv(): Kv {
  const kv = getKv();
  if (!kv) throw new StreamError("Інтерактив зараз недоступний", 503);
  return kv;
}

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const num = (value: string | undefined | null) => Number(value ?? 0) || 0;

const tally = (raw: Record<string, string>, field: (side: Side) => string) =>
  Object.fromEntries(SIDE_IDS.map((side) => [side, num(raw[field(side)])])) as SideTally;

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/* ───────────────────────────── керування ───────────────────────────── */

const defaultControl = (): Control => ({
  stage: "gathering",
  revealed: false,
  korovai: "intro",
  korovaiScored: false,
  riddleIndex: 0,
  riddlePhase: "intro",
  riddlesScored: [],
  highlight: null,
  oldest: [],
  elder: null,
  finale: null,
  updatedAt: Date.now(),
});

async function getControl(kv: Kv): Promise<Control> {
  // Злиття з дефолтом: нові поля не ламають стан, збережений старішою версією.
  return { ...defaultControl(), ...parse<Control>(await kv.get(KEYS.control)) };
}

async function saveControl(kv: Kv, control: Control) {
  await kv.set(KEYS.control, JSON.stringify({ ...control, updatedAt: Date.now() }));
}

/* ───────────────────────────── підрахунки ──────────────────────────── */

/** Сторона з більшою часткою; null — ніхто ще не відповідав. */
const leader = (accuracy: SideTally, votes: SideTally): Side | "draw" | null => {
  if (votes.groom + votes.bride === 0) return null;
  if (accuracy.groom === accuracy.bride) return "draw";
  return accuracy.groom > accuracy.bride ? "groom" : "bride";
};

function korovaiStats(raw: Record<string, string>) {
  const votes = tally(raw, (side) => `${side}:votes`);
  const correct = tally(raw, (side) => `${side}:correct`);
  const accuracy = Object.fromEntries(
    SIDE_IDS.map((side) => [
      side,
      votes[side] ? correct[side] / (votes[side] * KOROVAI.women.length) : 0,
    ]),
  ) as SideTally;
  const invited = KOROVAI.women.map((_, index) =>
    tally(raw, (side) => `${side}:w${index}`),
  );
  return { votes, accuracy, invited };
}

function riddleStats(riddleIndex: number, raw: Record<string, string>) {
  const riddle = RIDDLES[riddleIndex] ?? RIDDLES[0];
  const total = tally(raw, (side) => `${side}:total`);
  const options = riddle.options.map((_, index) =>
    tally(raw, (side) => `${side}:o${index}`),
  );
  const accuracy = Object.fromEntries(
    SIDE_IDS.map((side) => [
      side,
      total[side] ? options[riddle.correct][side] / total[side] : 0,
    ]),
  ) as SideTally;
  return { riddle, total, options, accuracy };
}

const isPast = (phase: Phase, threshold: "closed" | "revealed") =>
  threshold === "closed"
    ? phase === "closed" || phase === "revealed"
    : phase === "revealed";

/* ─────────────────────────── публічний стан ────────────────────────── */

export async function getPublicState(kv: Kv): Promise<PublicState> {
  return (await loadState(kv)).state;
}

/** Публічний стан + повна статистика голосувань (її бачить лише ведучий). */
async function loadState(kv: Kv) {
  const control = await getControl(kv);
  const riddle = RIDDLES[control.riddleIndex] ?? RIDDLES[0];

  const [scoresRaw, sideCountRaw, placeIds, korovaiRaw, riddleRaw, gorko, counted, base] =
    await Promise.all([
      kv.hgetall(KEYS.scores),
      kv.hgetall(KEYS.sideCount),
      kv.lrange(KEYS.places, PLACES_SHOWN * 2),
      kv.hgetall(KEYS.korovaiTally),
      kv.hgetall(KEYS.riddleTally(riddle.id)),
      kv.get(KEYS.gorko),
      kv.get(KEYS.ordersCounted),
      kv.get(KEYS.ordersBase),
    ]);

  const guests = (await kv.hmget(KEYS.guests, placeIds))
    .map((raw) => parse<Guest>(raw))
    .filter((guest): guest is Guest => guest !== null && !guest.hidden)
    .slice(0, PLACES_SHOWN);

  const korovai = korovaiStats(korovaiRaw);
  const riddleData = riddleStats(control.riddleIndex, riddleRaw);

  const state: PublicState = {
    control,
    scores: tally(scoresRaw, (side) => side),
    guests: tally(sideCountRaw, (side) => side),
    places: guests.map(({ name, place, side }) => ({ name, place, side })),
    korovai: {
      votes: korovai.votes,
      accuracy: isPast(control.korovai, "revealed") ? korovai.accuracy : null,
      invited: isPast(control.korovai, "closed") ? korovai.invited : null,
    },
    riddle: {
      id: riddle.id,
      total: riddleData.total,
      options: isPast(control.riddlePhase, "closed") ? riddleData.options : null,
      accuracy: isPast(control.riddlePhase, "revealed") ? riddleData.accuracy : null,
    },
    gorko: num(gorko),
    orders: num(base) + num(counted),
    serverTime: Date.now(),
  };
  return {
    state,
    full: {
      korovai,
      riddle: {
        id: riddle.id,
        total: riddleData.total,
        options: riddleData.options,
        accuracy: riddleData.accuracy,
      },
      ordersBase: num(base),
      ordersCounted: num(counted),
    },
  };
}

/* ─────────────────────────────── гості ─────────────────────────────── */

async function getGuest(kv: Kv, id: string) {
  return parse<Guest>(await kv.hget(KEYS.guests, id));
}

export async function requireGuest(kv: Kv, id: string | null) {
  const guest = id ? await getGuest(kv, id) : null;
  if (!guest) throw new StreamError("Спершу зареєструйтеся", 401);
  return guest;
}

export const newGuestId = () => crypto.randomUUID();

export async function registerGuest(
  kv: Kv,
  id: string,
  input: Record<string, unknown>,
): Promise<Guest> {
  const existing = await getGuest(kv, id);
  if (existing) return existing;

  const name = clean(input.name, STREAM_LIMITS.name);
  const place = clean(input.place, STREAM_LIMITS.place);
  if (!name) throw new StreamError("Як вас звати?");
  if (!place) throw new StreamError("Звідки ви дивитеся?");
  if (!isGender(input.gender)) throw new StreamError("Оберіть, хто ви: чоловік чи жінка");
  if (!isSide(input.side)) throw new StreamError("Оберіть сторону");

  const guest: Guest = {
    id,
    name,
    place,
    side: input.side,
    gender: input.gender,
    createdAt: Date.now(),
  };
  // hsetnx — подвійне натискання не зарахує гостя двічі.
  if (await kv.hsetnx(KEYS.guests, id, JSON.stringify(guest))) {
    await Promise.all([
      kv.hincrby(KEYS.sideCount, guest.side, 1),
      kv.lpushCapped(KEYS.places, id, PLACES_SHOWN * 2),
    ]);
  }
  return guest;
}

export async function getGuestState(kv: Kv, id: string | null): Promise<GuestState> {
  const guest = id ? await getGuest(kv, id) : null;
  if (!guest) return { registered: false };

  const [points, korovaiRaw, riddleVotes, sent] = await Promise.all([
    kv.zscore(KEYS.points, guest.id),
    kv.hget(KEYS.korovaiVotes, guest.id),
    Promise.all(RIDDLES.map((riddle) => kv.hget(KEYS.riddleVotes(riddle.id), guest.id))),
    Promise.all(SUBMISSION_KINDS.map((kind) => kv.hget(KEYS.sent(kind), guest.id))),
  ]);

  return {
    registered: true,
    guest,
    points,
    korovai: korovaiRaw ? [...korovaiRaw].map((char) => char === "1") : null,
    riddles: Object.fromEntries(
      RIDDLES.flatMap((riddle, index) =>
        riddleVotes[index] === null ? [] : [[riddle.id, Number(riddleVotes[index])]],
      ),
    ),
    sent: Object.fromEntries(
      SUBMISSION_KINDS.map((kind, index) => [kind, num(sent[index])]),
    ) as Record<SubmissionKind, number>,
  };
}

const addActivity = (kv: Kv, guestId: string, by: number) =>
  kv.zincrby(KEYS.activity, guestId, by);

/** Особистий бал гостя рахується і його стороні. */
async function awardGuest(kv: Kv, guestId: string, side: Side, by: number) {
  await Promise.all([
    kv.zincrby(KEYS.points, guestId, by),
    kv.hincrby(KEYS.scores, side, by),
    addActivity(kv, guestId, by * ACTIVITY_PER_POINT),
  ]);
}

export async function voteKorovai(kv: Kv, guest: Guest, answers: unknown) {
  const control = await getControl(kv);
  if (control.stage !== "korovai" || control.korovai !== "open") {
    throw new StreamError("Голосування зараз закрите");
  }
  if (
    !Array.isArray(answers) ||
    answers.length !== KOROVAI.women.length ||
    !answers.every((answer) => typeof answer === "boolean")
  ) {
    throw new StreamError("Дайте відповідь про кожну жінку");
  }

  const encoded = answers.map((answer) => (answer ? "1" : "0")).join("");
  if (!(await kv.hsetnx(KEYS.korovaiVotes, guest.id, encoded))) {
    throw new StreamError("Ви вже проголосували");
  }

  const correct = answers.filter(
    (answer, index) => answer === KOROVAI.women[index].invited,
  ).length;
  await Promise.all([
    kv.hincrby(KEYS.korovaiTally, `${guest.side}:votes`, 1),
    kv.hincrby(KEYS.korovaiTally, `${guest.side}:correct`, correct),
    ...answers.flatMap((answer, index) =>
      answer ? [kv.hincrby(KEYS.korovaiTally, `${guest.side}:w${index}`, 1)] : [],
    ),
    addActivity(kv, guest.id, ACTIVITY_PER_ACTION),
  ]);
}

export async function voteRiddle(
  kv: Kv,
  guest: Guest,
  riddleId: unknown,
  option: unknown,
) {
  const control = await getControl(kv);
  const current = RIDDLES[control.riddleIndex];
  if (
    control.stage !== "pereima" ||
    control.riddlePhase !== "open" ||
    current?.id !== riddleId
  ) {
    throw new StreamError("Відповіді на цю загадку зараз не приймаються");
  }
  if (
    typeof option !== "number" ||
    !Number.isInteger(option) ||
    option < 0 ||
    option >= current.options.length
  ) {
    throw new StreamError("Оберіть варіант");
  }

  if (!(await kv.hsetnx(KEYS.riddleVotes(current.id), guest.id, String(option)))) {
    throw new StreamError("Ви вже відповіли");
  }
  await Promise.all([
    kv.hincrby(KEYS.riddleTally(current.id), `${guest.side}:total`, 1),
    kv.hincrby(KEYS.riddleTally(current.id), `${guest.side}:o${option}`, 1),
    addActivity(kv, guest.id, ACTIVITY_PER_ACTION),
  ]);
}

/** У якому блоці приймається кожен вид текстів. */
const SUBMISSION_STAGE: Record<SubmissionKind, Control["stage"]> = {
  matchmaking: "matchmaking",
  oldest: "oldest",
  toasts: "toasts",
};

export async function submitText(
  kv: Kv,
  guest: Guest,
  input: Record<string, unknown>,
) {
  const { kind } = input;
  if (!isSubmissionKind(kind)) throw new StreamError("Невідомий тип повідомлення");

  const control = await getControl(kv);
  if (control.stage !== SUBMISSION_STAGE[kind]) {
    throw new StreamError("Зараз приймаємо тексти для іншого блоку");
  }

  const limit = kind === "oldest" ? STREAM_LIMITS.couple : STREAM_LIMITS.text;
  const text = clean(input.text, limit);
  if (!text) throw new StreamError("Напишіть хоч кілька слів");

  let year: number | undefined;
  if (kind === "oldest") {
    year = Number(input.year);
    if (
      !Number.isInteger(year) ||
      year < STREAM_LIMITS.minYear ||
      year > new Date().getFullYear()
    ) {
      throw new StreamError(
        `Вкажіть рік від ${STREAM_LIMITS.minYear} до ${new Date().getFullYear()}`,
      );
    }
  }

  const sent = await kv.hincrby(KEYS.sent(kind), guest.id, 1);
  if (sent > STREAM_LIMITS.perGuest[kind]) {
    await kv.hincrby(KEYS.sent(kind), guest.id, -1);
    throw new StreamError("Ви вже надіслали все, що можна в цьому блоці");
  }

  const submission: Submission = {
    id: crypto.randomBytes(6).toString("hex"),
    kind,
    guestId: guest.id,
    name: guest.name,
    side: guest.side,
    text,
    ...(year !== undefined ? { year } : {}),
    status: "new",
    createdAt: Date.now(),
  };
  await Promise.all([
    kv.hset(KEYS.subs(kind), submission.id, JSON.stringify(submission)),
    addActivity(kv, guest.id, ACTIVITY_PER_ACTION),
  ]);
}

export async function gorko(kv: Kv) {
  const control = await getControl(kv);
  if (control.stage !== "finale") throw new StreamError("Ще рано!");
  return kv.incrby(KEYS.gorko, 1);
}

/** Викликається з /api/order: кожне замовлення додає свої примірники. */
export async function countOrder(quantity: number) {
  const kv = getKv();
  if (!kv) return;
  try {
    await kv.incrby(KEYS.ordersCounted, quantity);
  } catch (error) {
    console.error("[stream] лічильник замовлень:", error);
  }
}

/* ────────────────────────────── ведучий ────────────────────────────── */

export async function getHostState(kv: Kv): Promise<HostState> {
  const [{ state, full }, subsRaw] = await Promise.all([
    loadState(kv),
    Promise.all(SUBMISSION_KINDS.map((kind) => kv.hgetall(KEYS.subs(kind)))),
  ]);
  const recentIds = await kv.lrange(KEYS.places, PLACES_SHOWN * 2);
  const recentGuests = (await kv.hmget(KEYS.guests, recentIds))
    .map((raw) => parse<Guest>(raw))
    .filter((guest): guest is Guest => guest !== null);

  const submissions = subsRaw
    .flatMap((hash) => Object.values(hash))
    .map((raw) => parse<Submission>(raw))
    .filter((sub): sub is Submission => sub !== null)
    .sort((a, b) => b.createdAt - a.createdAt);

  return { ...state, ...full, submissions, recentGuests };
}

async function getSubmission(kv: Kv, kind: unknown, subId: unknown) {
  if (!isSubmissionKind(kind) || typeof subId !== "string") {
    throw new StreamError("Невідоме повідомлення");
  }
  const sub = parse<Submission>(await kv.hget(KEYS.subs(kind), subId));
  if (!sub) throw new StreamError("Повідомлення не знайдено", 404);
  return sub;
}

const saveSubmission = (kv: Kv, sub: Submission) =>
  kv.hset(KEYS.subs(sub.kind), sub.id, JSON.stringify(sub));

const isRewarded = (status: Submission["status"]) =>
  status === "rushnyk" || status === "awarded";

const toOldest = (sub: Submission): OldestEntry => ({
  subId: sub.id,
  guestId: sub.guestId,
  name: sub.name,
  side: sub.side,
  year: sub.year ?? 0,
  text: sub.text,
});

const PHASES: readonly Phase[] = ["intro", "open", "closed", "revealed"];
const isPhase = (value: unknown): value is Phase =>
  typeof value === "string" && (PHASES as readonly string[]).includes(value);

async function titleHolders(kv: Kv) {
  const top = await kv.ztop(KEYS.activity, 200);
  const guests = (await kv.hmget(KEYS.guests, top.map((entry) => entry.member)))
    .map((raw) => parse<Guest>(raw));
  // Сховані ведучим гості титулів не отримують.
  const pick = (gender: Gender): TitleHolder | null => {
    const guest = guests.find(
      (candidate) => candidate?.gender === gender && !candidate.hidden,
    );
    return guest ? { name: guest.name, side: guest.side, place: guest.place } : null;
  };
  return { male: pick("male"), female: pick("female") };
}

/**
 * Дія ведучого. Повертає нічого: панель одразу перечитує стан.
 *
 * Керування — один JSON (Control), тож дві одночасні дії двох ведучих у
 * ту саму мить можуть перезаписати одна одну. На двох людей це прийнятно.
 */
export async function hostAction(kv: Kv, action: Record<string, unknown>) {
  const control = await getControl(kv);

  switch (action.type) {
    case "stage": {
      if (!isStageId(action.stage)) throw new StreamError("Невідомий блок");
      control.stage = action.stage;
      control.highlight = null;
      break;
    }
    case "reveal": {
      control.revealed = action.value === true;
      break;
    }
    case "korovai": {
      if (!isPhase(action.phase)) throw new StreamError("Невідома фаза");
      control.korovai = action.phase;
      break;
    }
    case "korovaiScore": {
      if (control.korovaiScored) throw new StreamError("Бал за коровай уже нараховано");
      const stats = korovaiStats(await kv.hgetall(KEYS.korovaiTally));
      const winner = leader(stats.accuracy, stats.votes);
      if (!winner) throw new StreamError("Ще ніхто не голосував");
      // Нічия в короваї — бал обом сторонам.
      const sides = winner === "draw" ? SIDE_IDS : [winner];
      await Promise.all(sides.map((side) => kv.hincrby(KEYS.scores, side, 1)));
      control.korovaiScored = true;
      break;
    }
    case "riddle": {
      const index = Number(action.index);
      if (!Number.isInteger(index) || !RIDDLES[index]) {
        throw new StreamError("Невідома загадка");
      }
      if (!isPhase(action.phase)) throw new StreamError("Невідома фаза");
      control.riddleIndex = index;
      control.riddlePhase = action.phase;
      break;
    }
    case "riddleScore": {
      const riddle = RIDDLES[control.riddleIndex];
      if (control.riddlesScored.includes(riddle.id)) {
        throw new StreamError("Бал за цю загадку вже нараховано");
      }
      const stats = riddleStats(
        control.riddleIndex,
        await kv.hgetall(KEYS.riddleTally(riddle.id)),
      );
      const winner = leader(stats.accuracy, stats.total);
      if (!winner) throw new StreamError("Ще ніхто не відповідав");
      if (winner !== "draw") await kv.hincrby(KEYS.scores, winner, 1);
      control.riddlesScored = [...control.riddlesScored, riddle.id];
      break;
    }
    case "highlight": {
      if (action.subId === null) {
        control.highlight = null;
        break;
      }
      const sub = await getSubmission(kv, action.kind, action.subId);
      if (sub.status === "new") {
        sub.status = "shown";
        await saveSubmission(kv, sub);
      }
      control.highlight = {
        kind: sub.kind,
        subId: sub.id,
        name: sub.name,
        side: sub.side,
        text: sub.text,
        ...(sub.year !== undefined ? { year: sub.year } : {}),
        ...(isRewarded(sub.status) || sub.status === "harbuz"
          ? { verdict: sub.status as "rushnyk" | "harbuz" | "awarded" }
          : {}),
      };
      break;
    }
    case "verdict": {
      const sub = await getSubmission(kv, action.kind, action.subId);
      const verdict = action.verdict;
      if (verdict !== "rushnyk" && verdict !== "harbuz" && verdict !== "awarded") {
        throw new StreamError("Невідоме рішення");
      }
      const delta = Number(isRewarded(verdict)) - Number(isRewarded(sub.status));
      if (delta !== 0) await awardGuest(kv, sub.guestId, sub.side, delta);
      sub.status = verdict;
      await saveSubmission(kv, sub);
      if (control.highlight?.subId === sub.id) control.highlight.verdict = verdict;
      break;
    }
    case "hideSubmission": {
      const sub = await getSubmission(kv, action.kind, action.subId);
      if (isRewarded(sub.status)) await awardGuest(kv, sub.guestId, sub.side, -1);
      sub.status = "hidden";
      await saveSubmission(kv, sub);
      if (control.highlight?.subId === sub.id) control.highlight = null;
      control.oldest = control.oldest.filter((entry) => entry.subId !== sub.id);
      break;
    }
    case "unhideSubmission": {
      const sub = await getSubmission(kv, action.kind, action.subId);
      if (sub.status === "hidden") {
        sub.status = "new";
        await saveSubmission(kv, sub);
      }
      break;
    }
    case "approveOldest": {
      const sub = await getSubmission(kv, "oldest", action.subId);
      sub.status = "approved";
      await saveSubmission(kv, sub);
      control.oldest = [
        ...control.oldest.filter((entry) => entry.subId !== sub.id),
        toOldest(sub),
      ]
        .sort((a, b) => a.year - b.year)
        .slice(0, OLDEST_SHOWN);
      break;
    }
    case "removeOldest": {
      control.oldest = control.oldest.filter((entry) => entry.subId !== action.subId);
      break;
    }
    case "elder": {
      const sub = await getSubmission(kv, "oldest", action.subId);
      if (control.elder?.subId === sub.id) break;
      if (control.elder) {
        await awardGuest(kv, control.elder.guestId, control.elder.side, -1);
      }
      await awardGuest(kv, sub.guestId, sub.side, 1);
      control.elder = toOldest(sub);
      break;
    }
    case "sidePoints": {
      const delta = Number(action.delta);
      if (!isSide(action.side) || !Number.isInteger(delta) || Math.abs(delta) > 10) {
        throw new StreamError("Некоректні бали");
      }
      await kv.hincrby(KEYS.scores, action.side, delta);
      break;
    }
    case "hideGuest": {
      if (typeof action.guestId !== "string") throw new StreamError("Невідомий гість");
      const guest = await getGuest(kv, action.guestId);
      if (!guest) throw new StreamError("Гостя не знайдено", 404);
      guest.hidden = action.hidden !== false;
      await kv.hset(KEYS.guests, guest.id, JSON.stringify(guest));
      break;
    }
    case "ordersBase": {
      const value = Number(action.value);
      if (!Number.isInteger(value) || value < 0) {
        throw new StreamError("Вкажіть ціле число");
      }
      await kv.set(KEYS.ordersBase, String(value));
      break;
    }
    case "finale": {
      if (action.reveal === false) {
        control.finale = null;
        break;
      }
      const scores = tally(await kv.hgetall(KEYS.scores), (side) => side);
      const holders = await titleHolders(kv);
      const finale: FinaleResult = {
        winner:
          scores.groom === scores.bride
            ? "draw"
            : scores.groom > scores.bride
              ? "groom"
              : "bride",
        scores,
        ...holders,
        elder: control.elder,
      };
      control.finale = finale;
      break;
    }
    case "reset": {
      if (action.confirm !== "СКИНУТИ") throw new StreamError("Потрібне підтвердження");
      await kv.clear(GAME);
      return;
    }
    default:
      throw new StreamError("Невідома дія");
  }

  await saveControl(kv, control);
}

