"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import OrderForm from "@/components/OrderForm";
import { AUTHOR, BOOK } from "@/config/book";
import {
  EXCERPTS,
  GENDERS,
  GENDER_IDS,
  KOROVAI,
  OLDEST_NOTE,
  REVEAL,
  RIDDLES,
  SIDES,
  SIDE_IDS,
  STAGES,
  STREAM_LIMITS,
  TITLES,
  WELCOME,
  stageById,
  type Gender,
  type Side,
  type SubmissionKind,
} from "@/config/stream";
import type { GuestState, Highlight, PublicState } from "@/lib/stream/types";
import {
  Bar,
  SIDE_STYLE,
  SideBadge,
  percent,
  plural,
  postJson,
  usePoll,
} from "@/components/stream/shared";

type Registered = Extract<GuestState, { registered: true }>;
type Act = (body: Record<string, unknown>) => Promise<string | null>;

/** Картка без фону — для карток, які фарбуються залежно від стану. */
const cardBase = "rounded-2xl border p-5 shadow-[0_10px_30px_-24px_rgba(14,74,46,0.5)]";
const card = `${cardBase} border-line bg-white`;
const button =
  "inline-flex h-11 items-center justify-center rounded-xl bg-accent px-5 font-semibold text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50";
const field =
  "w-full rounded-lg border border-line bg-white px-3 py-2.5 text-foreground transition focus:border-accent";

export default function GuestApp() {
  const { data: state, error: stateError } = usePoll<PublicState>(
    "/api/stream/state",
    1500,
  );
  // Стан гостя не опитуємо за таймером: кожне читання — це ~12 команд Redis
  // на кожного глядача, і на сотнях гостей саме воно зʼїдало б ліміт.
  // Перечитуємо після власних дій, при зміні блоку й після оголошення фіналу.
  const {
    data: me,
    error: meError,
    setData: setMe,
    refresh: refreshMe,
  } = usePoll<GuestState>("/api/stream/guest", 0);

  const stageKey = state ? `${state.control.stage}:${Boolean(state.control.finale)}` : "";
  useEffect(() => {
    if (stageKey) void refreshMe();
  }, [stageKey, refreshMe]);

  // Публічний стан кешується на CDN, тож щойно зареєстрований гість ще
  // секунду-дві бачив би свою сторону без себе. Додаємо себе одразу.
  const [joined, setJoined] = useState<{ side: Side; base: number } | null>(null);

  const act: Act = async (body) => {
    const result = await postJson<GuestState>("/api/stream/guest", body);
    if (!result.ok) return result.error;
    if (body.action === "register" && result.data.registered && state && !me?.registered) {
      const { side } = result.data.guest;
      setJoined({ side, base: state.guests[side] });
    }
    setMe(result.data);
    return null;
  };

  if (stateError?.status === 503 || meError?.status === 503) {
    return <Shell><p className={`${card} text-center text-muted`}>Інтерактив зараз недоступний. Спробуйте трохи згодом.</p></Shell>;
  }
  if (!state || !me) {
    return <Shell><p className="py-16 text-center text-muted">Завантаження…</p></Shell>;
  }

  const guests =
    joined && state.guests[joined.side] <= joined.base
      ? { ...state.guests, [joined.side]: joined.base + 1 }
      : state.guests;
  const stage = stageById(state.control.stage);
  const stageNumber = STAGES.findIndex((item) => item.id === stage.id) + 1;

  return (
    <Shell>
      <Scoreboard
        scores={state.scores}
        guests={guests}
        mySide={me.registered ? me.guest.side : null}
      />

      {me.registered ? (
        <p className="mt-3 text-center text-sm text-muted">
          Ви — <span className="font-semibold text-foreground">{me.guest.name}</span>,{" "}
          {SIDES[me.guest.side].label.toLowerCase()}
          {me.points > 0 ? (
            <>
              {" "}· ваші бали: <span className="font-semibold text-accent">{me.points}</span>
            </>
          ) : null}
        </p>
      ) : null}

      <section className={`${card} mt-4`}>
        <p className="text-xs uppercase tracking-[0.22em] text-accent">
          Блок {stageNumber} з {STAGES.length}
        </p>
        <h1 className="mt-1 font-display text-3xl leading-tight text-accent-deep">
          {stage.title}
        </h1>
        {stage.id === "reveal" && state.control.revealed ? null : (
          <p className="mt-2 leading-relaxed text-muted">
            {me.registered && "joined" in stage ? stage.joined : stage.text}
          </p>
        )}
      </section>

      {me.registered ? (
        <div className="mt-4 space-y-4">
          <StagePanel state={state} me={me} act={act} />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <Register act={act} />
          {stage.id === "book" ? <BookPanel orders={state.orders} /> : null}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const [ordering, setOrdering] = useState(false);

  useEffect(() => {
    if (!ordering) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOrdering(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ordering]);

  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-3">
          <Image src={BOOK.logoSrc} alt="" width={40} height={40} className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-display text-lg text-accent-deep">{BOOK.title}</p>
            <p className="text-xs text-muted">Весілля в прямому ефірі</p>
          </div>
          <button
            type="button"
            onClick={() => setOrdering(true)}
            className="shrink-0 rounded-xl bg-red px-3 py-2 text-sm font-semibold text-white transition hover:opacity-90"
          >
            Замовити книгу
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 pb-16 pt-4">{children}</main>

      {/* Форма замовлення доступна з будь-якого блоку стріму, навіть без реєстрації. */}
      {ordering ? (
        <div
          className="fixed inset-0 z-40 overflow-y-auto bg-surface"
          role="dialog"
          aria-modal="true"
          aria-label="Замовити книгу"
        >
          <div className="sticky top-0 z-10 border-b border-line bg-white/95 backdrop-blur">
            <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
              <p className="font-display text-2xl text-accent-deep">Замовити книгу</p>
              <button
                type="button"
                onClick={() => setOrdering(false)}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition hover:text-accent"
              >
                Повернутися до стріму
              </button>
            </div>
          </div>
          <div className="mx-auto max-w-lg px-4 py-4">
            <OrderForm />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Scoreboard({
  scores,
  guests,
  mySide,
}: {
  scores: PublicState["scores"];
  guests: PublicState["guests"];
  mySide: Side | null;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {SIDE_IDS.map((side) => (
        <div
          key={side}
          className={`rounded-2xl border bg-white p-3 text-center ${
            mySide === side ? `${SIDE_STYLE[side].border} ring-2 ring-offset-1 ${side === "groom" ? "ring-blue/30" : "ring-red/30"}` : "border-line"
          }`}
        >
          <p className={`text-xs font-semibold uppercase tracking-wider ${SIDE_STYLE[side].text}`}>
            {SIDES[side].label}
          </p>
          <p className={`font-display text-4xl leading-none ${SIDE_STYLE[side].text}`}>
            {scores[side]}
          </p>
          <p className="mt-1 text-xs text-muted">
            {guests[side]} {plural(guests[side], ["гість", "гості", "гостей"])}
          </p>
        </div>
      ))}
    </div>
  );
}

function Register({ act }: { act: Act }) {
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [side, setSide] = useState<Side | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(await act({ action: "register", name, place, gender, side }));
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <h2 className="font-display text-2xl text-accent-deep">Долучайтеся до весілля</h2>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Як вас звати?</span>
        <input
          className={field}
          value={name}
          maxLength={STREAM_LIMITS.name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Оксана"
          required
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Звідки дивитеся?</span>
        <input
          className={field}
          value={place}
          maxLength={STREAM_LIMITS.place}
          onChange={(event) => setPlace(event.target.value)}
          placeholder="Талалаї, Київ, Торонто…"
          required
        />
      </label>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium">Хто ви?</legend>
        <div className="grid grid-cols-2 gap-3">
          {GENDER_IDS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setGender(option)}
              className={`rounded-xl border-2 px-3 py-3 font-semibold transition ${
                gender === option
                  ? "border-accent bg-accent-soft text-accent-deep"
                  : "border-line text-muted hover:border-accent/40"
              }`}
              aria-pressed={gender === option}
            >
              {GENDERS[option]}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">
          У фіналі найактивніший гість стане старшим боярином, а найактивніша гостя —
          старшою дружкою.
        </p>
      </fieldset>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium">З чийого ви боку?</legend>
        <div className="grid grid-cols-2 gap-3">
          {SIDE_IDS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setSide(option)}
              className={`rounded-xl border-2 px-3 py-4 font-semibold transition ${
                side === option
                  ? `${SIDE_STYLE[option].border} ${SIDE_STYLE[option].soft} ${SIDE_STYLE[option].text}`
                  : "border-line text-muted hover:border-accent/40"
              }`}
              aria-pressed={side === option}
            >
              {SIDES[option].label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">Сторону потім змінити не можна.</p>
      </fieldset>
      {error ? <p className="text-sm text-red">{error}</p> : null}
      <button className={`${button} w-full`} disabled={busy || !side || !gender}>
        {busy ? "Реєструємо…" : "Я на весіллі!"}
      </button>
    </form>
  );
}

function StagePanel({ state, me, act }: { state: PublicState; me: Registered; act: Act }) {
  const { control } = state;
  switch (control.stage) {
    case "gathering":
      return (
        <>
          <div className={`${cardBase} border-2 bg-white ${SIDE_STYLE[me.guest.side].border}`}>
            <h2 className="font-display text-2xl text-accent-deep">
              {WELCOME.heading(me.guest.name)}
            </h2>
            <p className="mt-2 leading-relaxed text-muted">{WELCOME.text(me.guest.side)}</p>
          </div>
          <Places places={state.places} />
        </>
      );
    case "reveal":
      return control.revealed ? <RevealPanel /> : null;
    case "matchmaking":
      return (
        <>
          <HighlightCard highlight={control.highlight} kind="matchmaking" />
          <SubmitBox
            kind="matchmaking"
            me={me}
            act={act}
            label={`Сватальна рекомендація для ${SIDES[me.guest.side].who}`}
            placeholder="Рід відомий з 1740 року, у ревізії записані аж три корови…"
          />
        </>
      );
    case "korovai":
      return <KorovaiPanel state={state} me={me} act={act} />;
    case "pereima":
      return <RiddlePanel state={state} me={me} act={act} />;
    case "metrics":
      return null;
    case "oldest":
      return (
        <>
          <HighlightCard
            highlight={control.highlight}
            kind="oldest"
            elder={control.elder?.subId === control.highlight?.subId}
          />
          <OldestList state={state} />
          <SubmitBox
            kind="oldest"
            me={me}
            act={act}
            label="Хто тоді одружувався?"
            placeholder="Іван Онищук і Параска Мельник, с. Талалаї"
            note={OLDEST_NOTE}
            withYear
          />
        </>
      );
    case "toasts":
      return (
        <>
          <HighlightCard highlight={control.highlight} kind="toasts" />
          <SubmitBox
            kind="toasts"
            me={me}
            act={act}
            label="Ваш тост молодим"
            placeholder="Щоб у хаті було тепло, а в коморі — повно…"
          />
        </>
      );
    case "book":
      return <BookPanel orders={state.orders} />;
    case "finale":
      return <FinalePanel state={state} me={me} />;
  }
}

function Places({ places }: { places: PublicState["places"] }) {
  if (places.length === 0) return null;
  return (
    <div className={card}>
      <p className="text-sm font-semibold text-accent-deep">Звідки дивляться гості</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {places.map((item, index) => (
          <li
            key={`${item.name}-${index}`}
            className={`rounded-full border px-3 py-1 text-xs ${SIDE_STYLE[item.side].border} ${SIDE_STYLE[item.side].soft}`}
          >
            <span className="font-semibold">{item.name}</span> · {item.place}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RevealPanel() {
  return (
    <>
      <div className={`${cardBase} border-accent/30 bg-accent-soft`}>
        <h2 className="font-display text-3xl text-accent-deep">{REVEAL.heading}</h2>
        <p className="mt-2 leading-relaxed text-foreground">{REVEAL.text}</p>
      </div>
      <div className={`${card} flex gap-4`}>
        <Image
          src={AUTHOR.photoSrc}
          alt={AUTHOR.name}
          width={120}
          height={168}
          className="h-[168px] w-[120px] shrink-0 rounded-xl object-cover"
        />
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">{AUTHOR.heading}</p>
          <p className="font-display text-2xl text-accent-deep">{AUTHOR.name}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{AUTHOR.text}</p>
        </div>
      </div>
    </>
  );
}

function VerdictStamp({ verdict }: { verdict: Highlight["verdict"] }) {
  if (!verdict) return null;
  const map = {
    rushnyk: { text: "🪢 Рушник!", className: "bg-accent text-white" },
    harbuz: { text: "🎃 Гарбуз", className: "bg-[#e8892b] text-white" },
    awarded: { text: "⭐ Бал!", className: "bg-accent text-white" },
  } as const;
  return (
    <span className={`rounded-full px-3 py-1 text-sm font-bold ${map[verdict].className}`}>
      {map[verdict].text}
    </span>
  );
}

function HighlightCard({
  highlight,
  kind,
  elder = false,
}: {
  highlight: Highlight | null;
  kind: SubmissionKind;
  elder?: boolean;
}) {
  if (!highlight || highlight.kind !== kind) return null;
  return (
    <div className={`${cardBase} border-2 bg-white ${SIDE_STYLE[highlight.side].border}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs uppercase tracking-[0.22em] text-accent">Зараз на екрані</p>
        {elder ? (
          <span className="rounded-full bg-[#c9962b] px-3 py-1 text-sm font-bold text-white">
            👑 {TITLES.elder}
          </span>
        ) : (
          <VerdictStamp verdict={highlight.verdict} />
        )}
      </div>
      <p className="mt-2 font-display text-2xl leading-snug text-accent-deep">
        {highlight.year ? (
          <span className={`mr-2 ${SIDE_STYLE[highlight.side].text}`}>{highlight.year}</span>
        ) : null}
        {highlight.year ? highlight.text : `«${highlight.text}»`}
      </p>
      <p className="mt-2 flex items-center gap-2 text-sm text-muted">
        {highlight.name} <SideBadge side={highlight.side} short />
      </p>
    </div>
  );
}

function SubmitBox({
  kind,
  me,
  act,
  label,
  placeholder,
  note,
  withYear = false,
}: {
  kind: SubmissionKind;
  me: Registered;
  act: Act;
  label: string;
  placeholder: string;
  note?: string;
  withYear?: boolean;
}) {
  const [text, setText] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const limit = withYear ? STREAM_LIMITS.couple : STREAM_LIMITS.text;
  const left = STREAM_LIMITS.perGuest[kind] - (me.sent[kind] ?? 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const error = await act({ action: "submit", kind, text, year: Number(year) });
    setBusy(false);
    if (error) {
      setMessage({ ok: false, text: error });
    } else {
      setText("");
      setYear("");
      setMessage({ ok: true, text: "Надіслано! Ми вже читаємо." });
    }
  };

  if (left <= 0) {
    return (
      <p className={`${card} text-center text-sm text-muted`}>
        Дякуємо! Ви надіслали все, що можна в цьому блоці. Стежте за ефіром.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-3`}>
      {note ? (
        <p className="rounded-lg border border-[#e8892b]/40 bg-[#fdf3e7] px-3 py-2 text-sm text-[#8a4b0f]">
          ⚠️ {note}
        </p>
      ) : null}
      {withYear ? (
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Рік шлюбу</span>
          <input
            className={field}
            inputMode="numeric"
            pattern="[0-9]{4}"
            value={year}
            onChange={(event) => setYear(event.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="1789"
            required
          />
        </label>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{label}</span>
        <textarea
          className={`${field} min-h-28`}
          value={text}
          maxLength={limit}
          onChange={(event) => setText(event.target.value)}
          placeholder={placeholder}
          required
        />
      </label>
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {text.length}/{limit}
        </span>
        <span>
          Можна ще {left} {plural(left, ["раз", "рази", "разів"])}
        </span>
      </div>
      {message ? (
        <p className={`text-sm ${message.ok ? "text-accent" : "text-red"}`}>{message.text}</p>
      ) : null}
      <button className={`${button} w-full`} disabled={busy || !text.trim()}>
        {busy ? "Надсилаємо…" : "Надіслати"}
      </button>
    </form>
  );
}

function KorovaiPanel({ state, me, act }: { state: PublicState; me: Registered; act: Act }) {
  const phase = state.control.korovai;
  const [answers, setAnswers] = useState<(boolean | null)[]>(
    KOROVAI.women.map(() => null),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const voted = me.korovai;
  const shown = voted ?? answers;
  const revealed = phase === "revealed";
  const canVote = phase === "open" && !voted;

  const submit = async () => {
    setBusy(true);
    setError(await act({ action: "korovai", answers }));
    setBusy(false);
  };

  const totalVotes = state.korovai.votes;

  return (
    <div className="space-y-3">
      <p className="text-center font-semibold text-accent-deep">{KOROVAI.question}</p>
      {KOROVAI.women.map((woman, index) => {
        const answer = shown[index];
        const correct = revealed ? woman.invited : null;
        return (
          <div
            key={woman.name}
            className={`${cardBase} ${
              correct === null
                ? "border-line bg-white"
                : correct
                  ? "border-accent bg-accent-soft"
                  : "border-red/40 bg-red-soft"
            }`}
          >
            <div className="flex items-start gap-3">
              <Image
                src={woman.image}
                alt={woman.name}
                width={96}
                height={128}
                className="h-32 w-24 shrink-0 rounded-xl object-cover object-[50%_18%]"
              />
              <div className="min-w-0">
                <p className="font-display text-2xl leading-tight text-accent-deep">{woman.name}</p>
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                  {woman.subtitle}
                </p>
                {correct !== null ? (
                  <p className="mt-2 text-sm font-bold">
                    {correct ? "✅ Покликали б" : "❌ Не кликали"}
                  </p>
                ) : null}
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted">{woman.text}</p>
            {correct !== null ? (
              <p className="mt-2 text-sm font-medium leading-relaxed">{woman.reason}</p>
            ) : null}
            {phase !== "intro" ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {[true, false].map((value) => (
                  <button
                    key={String(value)}
                    type="button"
                    disabled={!canVote}
                    onClick={() =>
                      setAnswers((prev) => prev.map((item, i) => (i === index ? value : item)))
                    }
                    className={`rounded-lg border px-3 py-2 text-sm font-semibold transition disabled:cursor-default ${
                      answer === value
                        ? "border-accent bg-accent text-white"
                        : "border-line bg-white text-muted"
                    }`}
                  >
                    {value ? "Покликали б" : "Не покликали б"}
                  </button>
                ))}
              </div>
            ) : null}
            {state.korovai.invited ? (
              <div className="mt-3 space-y-1">
                <p className="text-xs text-muted">«Покликали б»:</p>
                {SIDE_IDS.map((side) => (
                  <Bar
                    key={side}
                    side={side}
                    value={state.korovai.invited![index][side]}
                    total={totalVotes[side]}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}

      {revealed ? (
        <div className={`${cardBase} border-accent/30 bg-accent-soft`}>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">Правило з книжки</p>
          <p className="mt-1 leading-relaxed">{KOROVAI.rule}</p>
          {state.korovai.accuracy ? (
            <div className="mt-3 space-y-1">
              <p className="text-xs text-muted">Вгадали в середньому:</p>
              {SIDE_IDS.map((side) => (
                <Bar key={side} side={side} value={state.korovai.accuracy![side]} total={1} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {phase === "intro" ? (
        <p className="text-center text-sm text-muted">Голосування відкриється за мить…</p>
      ) : null}
      {canVote ? (
        <>
          {error ? <p className="text-center text-sm text-red">{error}</p> : null}
          <button
            type="button"
            className={`${button} w-full`}
            disabled={busy || answers.some((answer) => answer === null)}
            onClick={submit}
          >
            {busy ? "Надсилаємо…" : "Віддати голос"}
          </button>
        </>
      ) : null}
      {voted && !revealed ? (
        <p className="text-center text-sm text-accent">Ваш голос прийнято. Чекаємо на розкриття!</p>
      ) : null}
      {phase !== "open" && phase !== "intro" && !voted ? (
        <p className="text-center text-sm text-muted">Голосування завершене.</p>
      ) : null}
    </div>
  );
}

function RiddlePanel({ state, me, act }: { state: PublicState; me: Registered; act: Act }) {
  const { riddleIndex, riddlePhase: phase } = state.control;
  const riddle = RIDDLES[riddleIndex] ?? RIDDLES[0];
  const myAnswer = me.riddles[riddle.id];
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const revealed = phase === "revealed";

  const answer = async (option: number) => {
    setBusy(true);
    setError(await act({ action: "riddle", riddleId: riddle.id, option }));
    setBusy(false);
  };

  return (
    <div className={`${card} space-y-4`}>
      <p className="text-xs uppercase tracking-[0.22em] text-accent">
        Загадка {riddleIndex + 1} з {RIDDLES.length}
      </p>
      <p className="font-display text-3xl leading-tight text-accent-deep">{riddle.question}</p>
      <div className="space-y-2">
        {riddle.options.map((option, index) => {
          const isMine = myAnswer === index;
          const isCorrect = revealed && riddle.correct === index;
          return (
            <div key={option}>
              <button
                type="button"
                disabled={phase !== "open" || myAnswer !== undefined || busy}
                onClick={() => answer(index)}
                className={`w-full rounded-xl border-2 px-4 py-3 text-left font-semibold transition disabled:cursor-default ${
                  isCorrect
                    ? "border-accent bg-accent-soft text-accent-deep"
                    : isMine
                      ? "border-blue/50 bg-blue-soft text-blue"
                      : "border-line bg-white text-foreground"
                }`}
              >
                {isCorrect ? "✅ " : ""}
                {option}
                {isMine ? <span className="ml-2 text-xs font-normal">(ваша відповідь)</span> : null}
              </button>
              {state.riddle.options && state.riddle.id === riddle.id ? (
                <div className="mt-1 space-y-1 px-1">
                  {SIDE_IDS.map((side) => (
                    <Bar
                      key={side}
                      side={side}
                      value={state.riddle.options![index][side]}
                      total={state.riddle.total[side]}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <p className="text-sm text-red">{error}</p> : null}
      {phase === "intro" ? (
        <p className="text-center text-sm text-muted">Варіанти відповідей відкриються за мить…</p>
      ) : null}
      {phase === "open" && myAnswer !== undefined ? (
        <p className="text-center text-sm text-accent">Відповідь прийнято!</p>
      ) : null}
      {revealed ? (
        <div className="rounded-xl bg-accent-soft p-3 text-sm">
          <p>{riddle.answer}</p>
          {state.riddle.accuracy ? (
            <p className="mt-1 text-muted">
              Правильно відповіли: {SIDES.groom.short.toLowerCase()} —{" "}
              {percent(state.riddle.accuracy.groom)}, {SIDES.bride.short.toLowerCase()} —{" "}
              {percent(state.riddle.accuracy.bride)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function OldestList({ state }: { state: PublicState }) {
  const { oldest, elder } = state.control;
  if (oldest.length === 0 && !elder) return null;
  return (
    <div className={card}>
      {elder ? (
        <div className="mb-3 rounded-xl bg-accent-soft p-3">
          <p className="text-xs uppercase tracking-[0.22em] text-accent">{TITLES.elder}</p>
          <p className="font-display text-2xl text-accent-deep">
            {elder.name} · {elder.year}
          </p>
          <p className="text-sm text-muted">{elder.text}</p>
        </div>
      ) : null}
      <p className="text-sm font-semibold text-accent-deep">Найдавніші шлюби громади</p>
      <ol className="mt-2 space-y-2">
        {oldest.map((entry) => (
          <li key={entry.subId} className="flex items-baseline gap-3 text-sm">
            <span className={`font-display text-2xl ${SIDE_STYLE[entry.side].text}`}>
              {entry.year}
            </span>
            <span>
              <span className="font-semibold">{entry.name}</span>: {entry.text}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function BookPanel({ orders }: { orders: number }) {
  return (
    <>
      <div className={`${card} text-center`}>
        <Image
          src={BOOK.coverSrc}
          alt={BOOK.coverAlt}
          width={BOOK.coverWidth}
          height={BOOK.coverHeight}
          className="mx-auto h-auto w-44 rounded-lg shadow-lg"
        />
        <p className="mt-4 text-sm uppercase tracking-[0.22em] text-accent">Громада вже замовила</p>
        <p className="font-display text-6xl leading-none text-accent-deep">{orders}</p>
        <p className="text-muted">{plural(orders, ["книжку", "книжки", "книжок"])}</p>
      </div>
      {EXCERPTS.map((excerpt) => (
        <blockquote key={excerpt.title} className={card}>
          <p className="font-display text-xl text-accent-deep">{excerpt.title}</p>
          <p className="mt-2 whitespace-pre-line leading-relaxed text-muted">{excerpt.text}</p>
        </blockquote>
      ))}
      <OrderForm />
    </>
  );
}

function FinalePanel({ state, me }: { state: PublicState; me: Registered }) {
  const { finale } = state.control;
  const [taps, setTaps] = useState(0);
  const [last, setLast] = useState(0);

  const shout = () => {
    const now = Date.now();
    if (now - last < 300) return;
    setLast(now);
    setTaps((count) => count + 1);
    void postJson("/api/stream/guest", { action: "gorko" });
  };

  return (
    <>
      {finale ? (
        <div className={`${card} text-center`}>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">Переможна сторона</p>
          <p
            className={`font-display text-4xl ${
              finale.winner === "draw" ? "text-accent-deep" : SIDE_STYLE[finale.winner].text
            }`}
          >
            {finale.winner === "draw" ? "Нічия — перемогла дружба!" : SIDES[finale.winner].label}
          </p>
          <p className="text-muted">
            {finale.scores.groom} : {finale.scores.bride}
          </p>
          <ul className="mt-4 space-y-2 text-left">
            {(
              [
                [TITLES.male, finale.male],
                [TITLES.female, finale.female],
                [TITLES.elder, finale.elder],
              ] as const
            ).map(([title, holder]) =>
              holder ? (
                <li key={title} className="rounded-xl bg-surface p-3">
                  <p className="text-xs uppercase tracking-[0.18em] text-accent">{title}</p>
                  <p className="font-semibold">{holder.name}</p>
                </li>
              ) : null,
            )}
          </ul>
          {me.points > 0 ? (
            <p className="mt-4 text-sm text-muted">
              Ви принесли своїй стороні {me.points} {plural(me.points, ["бал", "бали", "балів"])}. Дякуємо!
            </p>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        onClick={shout}
        className="h-28 w-full rounded-3xl bg-red font-display text-5xl text-white shadow-lg transition active:scale-95"
      >
        Гірко! 🥂
      </button>
      <p className="text-center text-sm text-muted">
        Громада крикнула «Гірко!» {state.gorko} {plural(state.gorko, ["раз", "рази", "разів"])}
        {taps > 0 ? ` · ваших: ${taps}` : ""}
      </p>
    </>
  );
}
