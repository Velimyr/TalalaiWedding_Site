"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { BOOK } from "@/config/book";
import {
  EXCERPTS,
  KOROVAI,
  OLDEST_NOTE,
  REVEAL,
  RIDDLES,
  SIDES,
  SIDE_IDS,
  TITLES,
  stageById,
  type Side,
} from "@/config/stream";
import type { Highlight, PublicState } from "@/lib/stream/types";
import { SIDE_STYLE, percent, plural, usePoll } from "@/components/stream/shared";

/**
 * Екран для ефіру. Публічний і лише читає стан: на ньому тільки те, що
 * ведучий схвалив, тож його можна сміливо показувати в трансляції.
 *
 * Верстка — на полотні 1920×1080, яке масштабується під будь-яке вікно
 * (захоплення вікна в OBS, демонстрація екрана) зі збереженням 16:9.
 */
const W = 1920;
const H = 1080;

type Qrs = {
  /** QR на сторінку гостя (/stream) — у боковій колонці. */
  qrSvg: string;
  url: string;
  /** QR на форму замовлення на головній — посеред блоку «Книжка». */
  orderQrSvg: string;
  orderUrl: string;
};

export default function ScreenApp(qrs: Qrs) {
  const { data: state, error } = usePoll<PublicState>("/api/stream/state", 1000);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-accent-deep">
      <div
        className="relative shrink-0 overflow-hidden bg-white"
        style={{ width: W, height: H, transform: `scale(${scale})` }}
      >
        {state ? (
          <Canvas state={state} qrs={qrs} />
        ) : (
          <div className="flex h-full items-center justify-center font-display text-6xl text-accent-deep">
            {error?.status === 503 ? "Інтерактив недоступний" : BOOK.title}
          </div>
        )}
      </div>
    </div>
  );
}

function Canvas({ state, qrs }: { state: PublicState; qrs: Qrs }) {
  const stage = stageById(state.control.stage);
  // У блоці «Книжка» замість QR стріму — QR замовлення посеред екрана.
  const isBook = state.control.stage === "book";
  const totalGuests = state.guests.groom + state.guests.bride;

  return (
    <div className="flex h-full flex-col bg-gradient-to-br from-white via-white to-surface-strong">
      {/* смуга-«рушник» зверху */}
      <div className="flex h-3 shrink-0">
        <div className="flex-1 bg-red" />
        <div className="flex-1 bg-accent" />
        <div className="flex-1 bg-red" />
      </div>

      <header className="flex h-[150px] shrink-0 items-center gap-6 px-14">
        <Image src={BOOK.logoSrc} alt="" width={96} height={96} className="h-24 w-24" />
        <div className="flex-1">
          <p className="font-display text-[54px] leading-none text-accent-deep">{BOOK.title}</p>
          <p className="mt-2 text-2xl uppercase tracking-[0.25em] text-accent">{stage.title}</p>
        </div>
        <div className="flex gap-4">
          {SIDE_IDS.map((side) => (
            <div
              key={side}
              className={`w-[230px] rounded-3xl border-2 bg-white px-6 py-3 text-center ${SIDE_STYLE[side].border}`}
            >
              <p className={`text-xl font-bold uppercase tracking-wider ${SIDE_STYLE[side].text}`}>
                {SIDES[side].short}
              </p>
              <p className={`font-display text-[72px] leading-none ${SIDE_STYLE[side].text}`}>
                {state.scores[side]}
              </p>
            </div>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-10 px-14 pb-12">
        <main className="min-w-0 flex-1">
          <StageView state={state} qrs={qrs} />
        </main>
        {isBook ? null : (
          <aside className="flex w-[330px] shrink-0 flex-col items-center justify-end gap-4 text-center">
            <div className="rounded-3xl border border-line bg-white p-6 shadow-xl">
              <div
                className="h-[250px] w-[250px] [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: qrs.qrSvg }}
              />
            </div>
            <p className="text-2xl font-semibold text-accent-deep">Долучайтеся до весілля</p>
            <p className="text-xl text-muted">{qrs.url}</p>
            <p className="text-xl text-muted">
              {totalGuests} {plural(totalGuests, ["гість", "гості", "гостей"])} на весіллі
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}

function StageView({ state, qrs }: { state: PublicState; qrs: Qrs }) {
  const { control } = state;
  const stage = stageById(control.stage);

  switch (control.stage) {
    case "gathering":
      return <Gathering state={state} />;
    case "reveal":
      return control.revealed ? (
        <div className="flex h-full items-center gap-14">
          <div className="flex-1">
            <p className="font-display text-[110px] leading-[0.95] text-accent-deep">
              {REVEAL.heading}
            </p>
            <p className="mt-8 text-[34px] leading-snug text-foreground">{REVEAL.text}</p>
          </div>
          <Cover width={360} />
        </div>
      ) : (
        <Center>
          <p className="font-display text-[180px] leading-none text-accent-deep">Де наречені?</p>
          <p className="mt-6 text-4xl text-muted">{stage.text}</p>
        </Center>
      );
    case "matchmaking":
    case "toasts":
      return control.highlight && control.highlight.kind === control.stage ? (
        <HighlightView highlight={control.highlight} />
      ) : (
        <Intro title={stage.title} text={stage.text} />
      );
    case "korovai":
      return <Korovai state={state} />;
    case "pereima":
      return <Riddle state={state} />;
    case "metrics":
      return <Intro title={stage.title} text={stage.text} />;
    case "oldest":
      return control.highlight?.kind === "oldest" ? (
        <HighlightView
          highlight={control.highlight}
          elder={control.elder?.subId === control.highlight.subId}
        />
      ) : (
        <Oldest state={state} />
      );
    case "book":
      return (
        <div className="grid h-full grid-cols-[1fr_auto_1fr] items-center gap-16">
          <div className="flex justify-end">
            <Cover width={380} />
          </div>
          <div className="flex flex-col items-center gap-5 text-center">
            <p className="text-3xl font-semibold uppercase tracking-[0.2em] text-red">
              Передзамовлення
            </p>
            <div className="rounded-[36px] border-4 border-red/40 bg-white p-8 shadow-2xl">
              <div
                className="h-[400px] w-[400px] [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: qrs.orderQrSvg }}
              />
            </div>
            <p className="text-3xl font-semibold text-accent-deep">
              Скануйте й замовляйте зі знижкою
            </p>
            <p className="text-2xl text-muted">{qrs.orderUrl}</p>
          </div>
          <div>
            <p className="text-3xl uppercase tracking-[0.25em] text-accent">Громада вже замовила</p>
            <p className="font-display text-[220px] leading-none text-accent-deep tabular-nums">
              {state.orders}
            </p>
            <p className="font-display text-6xl text-accent-deep">
              {plural(state.orders, ["книжку", "книжки", "книжок"])}
            </p>
            {EXCERPTS.length === 0 ? null : (
              <p className="mt-6 text-2xl text-muted">Уривки — на сторінці стріму</p>
            )}
          </div>
        </div>
      );
    case "finale":
      return <Finale state={state} />;
  }
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center text-center">{children}</div>;
}

function Intro({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex h-full flex-col justify-center">
      <p className="font-display text-[120px] leading-none text-accent-deep">{title}</p>
      <p className="mt-8 max-w-[1250px] text-[38px] leading-snug text-muted">{text}</p>
    </div>
  );
}

function Cover({ width }: { width: number }) {
  return (
    <Image
      src={BOOK.coverSrc}
      alt={BOOK.coverAlt}
      width={BOOK.coverWidth}
      height={BOOK.coverHeight}
      style={{ width, height: "auto" }}
      className="shrink-0 rounded-xl shadow-2xl"
      priority
    />
  );
}

function ScreenBar({ side, value, total }: { side: Side; value: number; total: number }) {
  const share = total > 0 ? value / total : 0;
  return (
    <div className="flex items-center gap-3 text-xl">
      <span className={`w-36 shrink-0 font-bold ${SIDE_STYLE[side].text}`}>{SIDES[side].short}</span>
      <div className="h-5 flex-1 overflow-hidden rounded-full bg-surface-strong">
        <div
          className={`h-full rounded-full transition-all duration-1000 ${SIDE_STYLE[side].bar}`}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <span className="w-16 shrink-0 text-right font-semibold tabular-nums">{percent(share)}</span>
    </div>
  );
}

function Gathering({ state }: { state: PublicState }) {
  return (
    <div className="flex h-full flex-col">
      <p className="font-display text-[96px] leading-none text-accent-deep">Збираємо гостей!</p>
      <div className="mt-8 flex gap-6">
        {SIDE_IDS.map((side) => (
          <div key={side} className={`flex-1 rounded-3xl p-6 ${SIDE_STYLE[side].soft}`}>
            <p className={`text-3xl font-bold ${SIDE_STYLE[side].text}`}>{SIDES[side].label}</p>
            <p className={`font-display text-[110px] leading-none ${SIDE_STYLE[side].text}`}>
              {state.guests[side]}
            </p>
          </div>
        ))}
      </div>
      <ul className="mt-8 flex flex-wrap content-start gap-3 overflow-hidden">
        {state.places.slice(0, 18).map((item, index) => (
          <li
            key={`${item.name}-${item.place}-${index}`}
            className={`rounded-full border-2 bg-white px-5 py-2 text-2xl ${SIDE_STYLE[item.side].border}`}
          >
            <span className="font-semibold">{item.name}</span> · {item.place}
          </li>
        ))}
      </ul>
    </div>
  );
}

const STAMPS = {
  rushnyk: { text: "🪢 Рушник!", className: "border-accent text-accent" },
  harbuz: { text: "🎃 Гарбуз!", className: "border-[#e8892b] text-[#e8892b]" },
  awarded: { text: "⭐ Бал!", className: "border-accent text-accent" },
} as const;

function HighlightView({ highlight, elder = false }: { highlight: Highlight; elder?: boolean }) {
  const long = highlight.text.length > 220;
  return (
    <div className="flex h-full flex-col justify-center">
      <div
        className={`relative rounded-[40px] border-4 bg-white p-14 shadow-xl ${SIDE_STYLE[highlight.side].border}`}
      >
        {highlight.year ? (
          <p className={`font-display text-[140px] leading-none ${SIDE_STYLE[highlight.side].text}`}>
            {elder ? <span className="mr-4">👑</span> : null}
            {highlight.year}
          </p>
        ) : null}
        <p className={`font-display leading-tight text-accent-deep ${long ? "text-[48px]" : "text-[64px]"}`}>
          {highlight.year ? highlight.text : `«${highlight.text}»`}
        </p>
        <p className="mt-8 text-3xl text-muted">
          <span className="font-semibold text-foreground">{highlight.name}</span> ·{" "}
          <span className={SIDE_STYLE[highlight.side].text}>{SIDES[highlight.side].label}</span>
        </p>
        {elder ? (
          <div className="stream-stamp absolute -top-16 right-10 rotate-[-6deg] rounded-3xl border-[6px] border-[#c9962b] bg-white px-10 py-3 font-display text-[64px] font-bold leading-tight text-[#a8741a] shadow-2xl">
            👑 {TITLES.elder}
          </div>
        ) : null}
        {highlight.verdict ? (
          <div
            key={highlight.verdict}
            className={`stream-stamp absolute -top-16 right-10 rotate-[-8deg] rounded-3xl border-[6px] bg-white px-10 py-3 font-display text-[72px] font-bold leading-tight shadow-2xl ${STAMPS[highlight.verdict].className}`}
          >
            {STAMPS[highlight.verdict].text}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Korovai({ state }: { state: PublicState }) {
  const phase = state.control.korovai;
  const revealed = phase === "revealed";
  const votes = state.korovai.votes.groom + state.korovai.votes.bride;
  return (
    <div className="flex h-full flex-col gap-6">
      <p className="font-display text-[64px] leading-none text-accent-deep">{KOROVAI.question}</p>
      <div className="grid flex-1 grid-cols-4 gap-5">
        {KOROVAI.women.map((woman, index) => (
          <div
            key={woman.name}
            className={`flex flex-col overflow-hidden rounded-3xl border-4 ${
              revealed
                ? woman.invited
                  ? "border-accent bg-accent-soft"
                  : "border-red/50 bg-red-soft"
                : "border-line bg-white"
            }`}
          >
            {/* Після розкриття портрет нижчий: під картками з'являється правило. */}
            <div
              className={`relative shrink-0 transition-[height] duration-700 ${
                revealed ? "h-[170px]" : "h-[250px]"
              }`}
            >
              <Image
                src={woman.image}
                alt={woman.name}
                fill
                sizes="360px"
                className="object-cover object-[50%_18%]"
                priority
              />
            </div>
            <div className="flex min-h-0 flex-1 flex-col px-5 pt-4 pb-5">
              <p className="font-display text-[48px] leading-none text-accent-deep">{woman.name}</p>
              <p className="mt-2 text-lg font-semibold uppercase tracking-wider text-accent">
                {woman.subtitle}
              </p>
              {/* Після розкриття історію заміняє пояснення: місця менше, бо внизу правило. */}
              {revealed ? (
                <>
                  <p className="mt-3 text-[28px] font-bold">
                    {woman.invited ? "✅ Покликали б" : "❌ Не кликали"}
                  </p>
                  <p className="mt-1 text-[21px] leading-snug text-foreground">{woman.reason}</p>
                </>
              ) : (
                <p className="mt-3 text-[21px] leading-snug text-muted">{woman.text}</p>
              )}
              <div className="mt-auto space-y-2 pt-4">
                {state.korovai.invited
                  ? SIDE_IDS.map((side) => (
                      <ScreenBar
                        key={side}
                        side={side}
                        value={state.korovai.invited![index][side]}
                        total={state.korovai.votes[side]}
                      />
                    ))
                  : null}
              </div>
            </div>
          </div>
        ))}
      </div>
      {revealed ? (
        <div className="flex items-center gap-8 rounded-3xl bg-accent-soft p-6">
          <p className="flex-1 text-[28px] leading-snug">{KOROVAI.rule}</p>
          {state.korovai.accuracy ? (
            <div className="w-[480px] space-y-2">
              <p className="text-xl text-muted">Вгадали в середньому</p>
              {SIDE_IDS.map((side) => (
                <ScreenBar key={side} side={side} value={state.korovai.accuracy![side]} total={1} />
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-3xl text-muted">
          {phase === "open"
            ? `Голосуйте на сайті! Вже ${votes} ${plural(votes, ["голос", "голоси", "голосів"])}`
            : phase === "intro"
              ? "Голосування ось-ось відкриється"
              : `Голосування закрите: ${votes} ${plural(votes, ["голос", "голоси", "голосів"])}`}
        </p>
      )}
    </div>
  );
}

function Riddle({ state }: { state: PublicState }) {
  const { riddleIndex, riddlePhase: phase } = state.control;
  const riddle = RIDDLES[riddleIndex] ?? RIDDLES[0];
  const revealed = phase === "revealed";
  const answered = state.riddle.total.groom + state.riddle.total.bride;
  return (
    <div className="flex h-full flex-col gap-6">
      <p className="text-2xl uppercase tracking-[0.25em] text-accent">
        Загадка {riddleIndex + 1} з {RIDDLES.length}
      </p>
      <p className="font-display text-[100px] leading-none text-accent-deep">{riddle.question}</p>
      <div className="grid grid-cols-2 gap-5">
        {riddle.options.map((option, index) => {
          const correct = revealed && index === riddle.correct;
          return (
            <div
              key={option}
              className={`rounded-3xl border-4 p-5 ${correct ? "border-accent bg-accent-soft" : "border-line bg-white"}`}
            >
              <p className="text-[34px] font-semibold">
                {correct ? "✅ " : ""}
                {option}
              </p>
              {state.riddle.options && state.riddle.id === riddle.id ? (
                <div className="mt-3 space-y-2">
                  {SIDE_IDS.map((side) => (
                    <ScreenBar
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
      {revealed ? (
        <div className="flex items-center gap-8 rounded-3xl bg-accent-soft p-6 text-[30px]">
          <p className="flex-1">{riddle.answer}</p>
          {state.riddle.accuracy ? (
            <p className="text-2xl text-muted">
              Правильно: {SIDES.groom.short.toLowerCase()} {percent(state.riddle.accuracy.groom)} ·{" "}
              {SIDES.bride.short.toLowerCase()} {percent(state.riddle.accuracy.bride)}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-3xl text-muted">
          {phase === "open"
            ? `Відповідайте на сайті! Вже ${answered} ${plural(answered, ["відповідь", "відповіді", "відповідей"])}`
            : phase === "intro"
              ? "Варіанти відповідей відкриються за мить"
              : `Відповіді закрито: ${answered}`}
        </p>
      )}
    </div>
  );
}

function Oldest({ state }: { state: PublicState }) {
  const { oldest, elder } = state.control;
  const stage = stageById("oldest");
  if (oldest.length === 0 && !elder) {
    return <Intro title={stage.title} text={`${stage.text} ${OLDEST_NOTE}`} />;
  }
  return (
    <div className="flex h-full flex-col gap-6">
      <p className="font-display text-[80px] leading-none text-accent-deep">Найдавніші шлюби громади</p>
      {elder ? (
        <div className="stream-stamp rounded-3xl border-4 border-accent bg-accent-soft p-6">
          <p className="text-2xl uppercase tracking-[0.25em] text-accent">👑 {TITLES.elder}</p>
          <p className="font-display text-[64px] leading-tight text-accent-deep">
            {elder.name} · {elder.year}
          </p>
          <p className="text-2xl text-muted">{elder.text}</p>
        </div>
      ) : null}
      <ol className="space-y-3">
        {oldest
          .filter((entry) => entry.subId !== elder?.subId)
          .map((entry) => (
            <li key={entry.subId} className="flex items-baseline gap-6 rounded-2xl bg-white px-6 py-3 shadow">
              <span className={`font-display text-[56px] leading-none ${SIDE_STYLE[entry.side].text}`}>
                {entry.year}
              </span>
              <span className="text-[28px]">
                <span className="font-semibold">{entry.name}</span>: {entry.text}
              </span>
            </li>
          ))}
      </ol>
    </div>
  );
}

/** Сердечка, що злітають, коли громада тисне «Гірко!». */
function useBursts(count: number) {
  const previous = useRef<number | null>(null);
  const [bursts, setBursts] = useState<{ id: number; left: number; delay: number }[]>([]);

  useEffect(() => {
    const last = previous.current;
    previous.current = count;
    if (last === null || count <= last) return;
    const added = Math.min(count - last, 25);
    const now = Date.now();
    const fresh = Array.from({ length: added }, (_, index) => ({
      id: now + index,
      left: 5 + Math.random() * 90,
      delay: Math.random() * 0.8,
    }));
    const show = setTimeout(() => setBursts((prev) => [...prev, ...fresh].slice(-60)), 0);
    const hide = setTimeout(
      () => setBursts((prev) => prev.filter((item) => !fresh.includes(item))),
      3500,
    );
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [count]);

  return bursts;
}

function Finale({ state }: { state: PublicState }) {
  const { finale } = state.control;
  const bursts = useBursts(state.gorko);

  return (
    <div className="relative h-full">
      {bursts.map((burst) => (
        <span
          key={burst.id}
          className="stream-float pointer-events-none absolute bottom-0 text-6xl"
          style={{ left: `${burst.left}%`, animationDelay: `${burst.delay}s` }}
        >
          {burst.id % 3 === 0 ? "🥂" : "❤️"}
        </span>
      ))}

      {finale ? (
        <div className="flex h-full flex-col">
          <p className="text-3xl uppercase tracking-[0.25em] text-accent">Переможна сторона</p>
          <p
            className={`stream-stamp font-display text-[130px] leading-none ${
              finale.winner === "draw" ? "text-accent-deep" : SIDE_STYLE[finale.winner].text
            }`}
          >
            {finale.winner === "draw" ? "Нічия!" : SIDES[finale.winner].label}
          </p>
          <div className="mt-10 grid grid-cols-3 gap-6">
            {(
              [
                [TITLES.male, finale.male],
                [TITLES.female, finale.female],
                [TITLES.elder, finale.elder],
              ] as const
            ).map(([title, holder]) => (
              <div key={title} className="rounded-3xl border-2 border-line bg-white p-6">
                <p className="text-2xl uppercase tracking-[0.18em] text-accent">{title}</p>
                <p className="mt-2 font-display text-[52px] leading-tight text-accent-deep">
                  {holder ? holder.name : "—"}
                </p>
                {holder ? (
                  <p className={`text-2xl ${SIDE_STYLE[holder.side].text}`}>{SIDES[holder.side].label}</p>
                ) : null}
              </div>
            ))}
          </div>
          <p className="mt-auto font-display text-[80px] leading-none text-red">
            Гірко! × {state.gorko}
          </p>
        </div>
      ) : (
        <Center>
          <p className="font-display text-[150px] leading-none text-accent-deep">Фінал</p>
          <p className="mt-8 font-display text-[96px] leading-none">
            <span className={SIDE_STYLE.groom.text}>{state.scores.groom}</span>
            <span className="text-muted"> : </span>
            <span className={SIDE_STYLE.bride.text}>{state.scores.bride}</span>
          </p>
          <p className="mt-10 font-display text-[80px] text-red">Гірко! × {state.gorko}</p>
        </Center>
      )}
    </div>
  );
}
