"use client";

import Image from "next/image";
import { useState } from "react";
import {
  KOROVAI,
  RIDDLES,
  SIDES,
  SIDE_IDS,
  STAGES,
  TITLES,
  stageById,
  type SubmissionKind,
} from "@/config/stream";
import type { HostState, Phase, Submission } from "@/lib/stream/types";
import {
  Bar,
  SIDE_STYLE,
  SideBadge,
  plural,
  postJson,
  usePoll,
} from "@/components/stream/shared";

type Act = (body: Record<string, unknown>) => Promise<void>;

const panel = "rounded-2xl border border-line bg-white p-4";
const btn =
  "inline-flex items-center justify-center rounded-lg border px-3 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
const btnPrimary = `${btn} border-accent bg-accent text-white hover:bg-accent-hover`;
const btnGhost = `${btn} border-line bg-white text-foreground hover:border-accent/50`;
const btnDanger = `${btn} border-red/40 bg-red-soft text-red hover:border-red`;

const PHASE_LABELS: Record<Phase, string> = {
  intro: "Показати питання",
  open: "Відкрити голосування",
  closed: "Закрити й показати розподіл",
  revealed: "Розкрити відповідь",
};

/**
 * Пульт ведучого. Тут видно ВСІ тексти гостей до модерації, тому в ефір
 * виводиться не ця сторінка, а /stream/screen.
 */
export default function HostApp() {
  const { data, error, refresh } = usePoll<HostState>("/api/stream/host", 2000);
  const [actionError, setActionError] = useState<string | null>(null);

  const act: Act = async (body) => {
    const result = await postJson("/api/stream/host", body);
    setActionError(result.ok ? null : result.error);
    await refresh();
  };

  if (error?.status === 401) return <Login onDone={refresh} />;
  if (error?.status === 503) {
    return <Centered>Сховище не налаштоване: додайте Upstash Redis у Vercel.</Centered>;
  }
  if (!data) return <Centered>{error ? error.message : "Завантаження…"}</Centered>;

  const stage = stageById(data.control.stage);

  return (
    <div className="min-h-screen bg-surface text-sm">
      <header className="flex items-center justify-between border-b border-line bg-white px-5 py-3">
        <p className="font-display text-2xl text-accent-deep">Пульт ведучого</p>
        <div className="flex items-center gap-3">
          {error ? <span className="text-red">⚠ {error.message}</span> : null}
          <a href="/stream/screen" target="_blank" rel="noreferrer" className={btnGhost}>
            Екран для ефіру ↗
          </a>
          <a href="/stream" target="_blank" rel="noreferrer" className={btnGhost}>
            Сторінка гостя ↗
          </a>
          <button type="button" className={btnGhost} onClick={() => act({ type: "logout" })}>
            Вийти
          </button>
        </div>
      </header>

      {actionError ? (
        <div className="border-b border-red/30 bg-red-soft px-5 py-2 text-red">{actionError}</div>
      ) : null}

      <div className="grid gap-4 p-4 lg:grid-cols-[230px_1fr_300px]">
        <nav className={`${panel} h-fit space-y-1`}>
          {STAGES.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onClick={() => act({ type: "stage", stage: item.id })}
              className={`flex w-full items-baseline gap-2 rounded-lg px-3 py-2 text-left transition ${
                item.id === stage.id
                  ? "bg-accent text-white"
                  : "hover:bg-accent-soft"
              }`}
            >
              <span className="w-4 shrink-0 text-xs opacity-70">{index + 1}</span>
              <span className="flex-1 font-semibold">{item.title}</span>
              <span className="text-xs opacity-70">{item.minutes}</span>
            </button>
          ))}
        </nav>

        <main className="space-y-4">
          <section className={panel}>
            <p className="text-xs uppercase tracking-[0.22em] text-accent">
              Зараз · {stage.minutes} хв
            </p>
            <h1 className="font-display text-3xl text-accent-deep">{stage.title}</h1>
            <p className="mt-1 text-muted">{stage.host}</p>
          </section>
          <StageControls data={data} act={act} />
        </main>

        <aside className="space-y-4">
          <Scores data={data} act={act} />
          <OnScreen data={data} act={act} />
          <Orders data={data} act={act} />
          <Reset act={act} />
        </aside>
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface p-6 text-muted">
      {children}
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await postJson("/api/stream/host", { type: "login", password });
    setBusy(false);
    if (result.ok) onDone();
    else setError(result.error);
  };

  return (
    <Centered>
      <form onSubmit={submit} className={`${panel} w-full max-w-sm space-y-3`}>
        <p className="font-display text-2xl text-accent-deep">Пульт ведучого</p>
        <input
          type="password"
          autoComplete="current-password"
          className="w-full rounded-lg border border-line px-3 py-2"
          placeholder="Пароль"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error ? <p className="text-red">{error}</p> : null}
        <button className={`${btnPrimary} w-full py-2`} disabled={busy || !password}>
          Увійти
        </button>
      </form>
    </Centered>
  );
}

function StageControls({ data, act }: { data: HostState; act: Act }) {
  const { control } = data;
  switch (control.stage) {
    case "gathering":
      return <Guests data={data} act={act} />;
    case "reveal":
      return (
        <section className={panel}>
          <button
            type="button"
            className={control.revealed ? btnGhost : btnPrimary}
            onClick={() => act({ type: "reveal", value: !control.revealed })}
          >
            {control.revealed ? "Сховати розкриття" : "Розкрити: наречених не існує"}
          </button>
        </section>
      );
    case "matchmaking":
      return <SubmissionList data={data} act={act} kind="matchmaking" />;
    case "korovai":
      return <KorovaiControls data={data} act={act} />;
    case "pereima":
      return <RiddleControls data={data} act={act} />;
    case "metrics":
      return (
        <section className={`${panel} text-muted`}>
          У цьому блоці інтерактиву немає. На екрані — назва блоку й текст про метричні записи.
        </section>
      );
    case "oldest":
      return (
        <>
          <OldestTop data={data} act={act} />
          <SubmissionList data={data} act={act} kind="oldest" />
        </>
      );
    case "toasts":
      return <SubmissionList data={data} act={act} kind="toasts" />;
    case "book":
      return (
        <section className={`${panel} text-muted`}>
          На екрані — обкладинка й лічильник замовлень (праворуч можна виставити початкове
          число). Гості бачать форму замовлення.
        </section>
      );
    case "finale":
      return <FinaleControls data={data} act={act} />;
  }
}

function Guests({ data, act }: { data: HostState; act: Act }) {
  return (
    <section className={panel}>
      <p className="mb-2 font-semibold">
        Останні гості ({data.guests.groom + data.guests.bride}). «Сховати» прибирає гостя зі
        стрічки «звідки дивляться» на екрані.
      </p>
      <ul className="divide-y divide-line">
        {data.recentGuests.map((guest) => (
          <li key={guest.id} className="flex items-center gap-3 py-2">
            <SideBadge side={guest.side} short />
            <span className={`flex-1 ${guest.hidden ? "text-muted line-through" : ""}`}>
              <span className="font-semibold">{guest.name}</span> · {guest.place}
            </span>
            <button
              type="button"
              className={btnGhost}
              onClick={() => act({ type: "hideGuest", guestId: guest.id, hidden: !guest.hidden })}
            >
              {guest.hidden ? "Показати" : "Сховати"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATUS_LABEL: Record<Submission["status"], string> = {
  new: "нове",
  shown: "було на екрані",
  approved: "у топі",
  hidden: "сховано",
  rushnyk: "🪢 рушник",
  harbuz: "🎃 гарбуз",
  awarded: "⭐ бал",
};

function SubmissionList({
  data,
  act,
  kind,
}: {
  data: HostState;
  act: Act;
  kind: SubmissionKind;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const all = data.submissions.filter((sub) => sub.kind === kind);
  const list = (showHidden ? all : all.filter((sub) => sub.status !== "hidden")).sort(
    kind === "oldest" ? (a, b) => (a.year ?? 0) - (b.year ?? 0) : () => 0,
  );

  return (
    <section className={panel}>
      <div className="mb-2 flex items-center justify-between">
        <p className="font-semibold">
          Надіслано: {all.length}
          {kind === "oldest" ? " (від найдавнішого)" : " (нові зверху)"}
        </p>
        <label className="flex items-center gap-2 text-muted">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(event) => setShowHidden(event.target.checked)}
          />
          показати сховані
        </label>
      </div>
      {list.length === 0 ? <p className="text-muted">Поки нічого.</p> : null}
      <ul className="space-y-2">
        {list.map((sub) => {
          const onScreen = data.control.highlight?.subId === sub.id;
          return (
            <li
              key={sub.id}
              className={`rounded-xl border p-3 ${
                onScreen ? "border-accent bg-accent-soft" : "border-line"
              } ${sub.status === "hidden" ? "border-dashed bg-surface" : ""}`}
            >
              <div className="flex items-center gap-2 text-xs text-muted">
                <SideBadge side={sub.side} short />
                <span className="font-semibold text-foreground">{sub.name}</span>
                <span>· {STATUS_LABEL[sub.status]}</span>
                {onScreen ? <span className="font-bold text-accent">· НА ЕКРАНІ</span> : null}
              </div>
              <p className={`mt-1 text-base ${sub.status === "hidden" ? "text-muted line-through" : ""}`}>
                {sub.year ? <span className="mr-2 font-display text-xl">{sub.year}</span> : null}
                {sub.text}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={onScreen ? btnGhost : btnPrimary}
                  onClick={() =>
                    act(
                      onScreen
                        ? { type: "highlight", subId: null }
                        : { type: "highlight", kind, subId: sub.id },
                    )
                  }
                >
                  {onScreen ? "Прибрати з екрана" : "На екран"}
                </button>
                {kind === "matchmaking" ? (
                  <>
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={sub.status === "rushnyk"}
                      onClick={() => act({ type: "verdict", kind, subId: sub.id, verdict: "rushnyk" })}
                    >
                      🪢 Рушник (+1)
                    </button>
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={sub.status === "harbuz"}
                      onClick={() => act({ type: "verdict", kind, subId: sub.id, verdict: "harbuz" })}
                    >
                      🎃 Гарбуз
                    </button>
                  </>
                ) : null}
                {kind === "toasts" ? (
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={sub.status === "awarded"}
                    onClick={() => act({ type: "verdict", kind, subId: sub.id, verdict: "awarded" })}
                  >
                    ⭐ Бал автору (+1)
                  </button>
                ) : null}
                {kind === "oldest" ? (
                  <>
                    <button
                      type="button"
                      className={btnGhost}
                      onClick={() => act({ type: "approveOldest", subId: sub.id })}
                    >
                      У топ
                    </button>
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={data.control.elder?.subId === sub.id}
                      onClick={() => act({ type: "elder", subId: sub.id })}
                    >
                      👑 Староста (+1)
                    </button>
                  </>
                ) : null}
                {sub.status !== "hidden" ? (
                  <button
                    type="button"
                    className={btnDanger}
                    onClick={() => act({ type: "hideSubmission", kind, subId: sub.id })}
                  >
                    Сховати
                  </button>
                ) : (
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => act({ type: "unhideSubmission", kind, subId: sub.id })}
                  >
                    Повернути
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PhaseButtons({
  phase,
  onPhase,
}: {
  phase: Phase;
  onPhase: (phase: Phase) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {(Object.keys(PHASE_LABELS) as Phase[]).map((item) => (
        <button
          key={item}
          type="button"
          className={item === phase ? btnPrimary : btnGhost}
          onClick={() => onPhase(item)}
        >
          {PHASE_LABELS[item]}
        </button>
      ))}
    </div>
  );
}

function AccuracyLine({ accuracy, votes }: { accuracy: Record<"groom" | "bride", number>; votes: Record<"groom" | "bride", number> }) {
  return (
    <div className="space-y-1">
      {SIDE_IDS.map((side) => (
        <Bar
          key={side}
          side={side}
          value={accuracy[side]}
          total={1}
          label={`${SIDES[side].short} (${votes[side]})`}
        />
      ))}
    </div>
  );
}

function KorovaiControls({ data, act }: { data: HostState; act: Act }) {
  const { korovai } = data;
  return (
    <section className={`${panel} space-y-4`}>
      <PhaseButtons phase={data.control.korovai} onPhase={(phase) => act({ type: "korovai", phase })} />
      <div className="grid gap-3 md:grid-cols-2">
        {KOROVAI.women.map((woman, index) => (
          <div key={woman.name} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-3">
              <Image
                src={woman.image}
                alt=""
                width={48}
                height={64}
                className="h-16 w-12 shrink-0 rounded-lg object-cover object-[50%_18%]"
              />
              <div>
                <p className="font-semibold">
                  {woman.name} — {woman.invited ? "✅ кликали" : "❌ не кликали"}
                </p>
                <p className="text-xs text-accent">{woman.subtitle}</p>
              </div>
            </div>
            <p className="text-xs text-muted">{woman.text}</p>
            <p className="mt-1 text-xs">{woman.reason}</p>
            <p className="mt-2 text-xs text-muted">«Покликали б»:</p>
            {SIDE_IDS.map((side) => (
              <Bar key={side} side={side} value={korovai.invited[index][side]} total={korovai.votes[side]} />
            ))}
          </div>
        ))}
      </div>
      <div>
        <p className="mb-1 font-semibold">Точність сторін (голосів)</p>
        <AccuracyLine accuracy={korovai.accuracy} votes={korovai.votes} />
      </div>
      <button
        type="button"
        className={btnPrimary}
        disabled={data.control.korovaiScored}
        onClick={() => act({ type: "korovaiScore" })}
      >
        {data.control.korovaiScored
          ? "Бал за коровай нараховано"
          : "Нарахувати бал переможцю (+1; нічия — обом)"}
      </button>
    </section>
  );
}

function RiddleControls({ data, act }: { data: HostState; act: Act }) {
  const { riddleIndex, riddlePhase, riddlesScored } = data.control;
  const riddle = RIDDLES[riddleIndex];
  const stats = data.riddle;
  const scored = riddlesScored.includes(riddle.id);

  return (
    <section className={`${panel} space-y-4`}>
      <div className="flex flex-wrap gap-2">
        {RIDDLES.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={index === riddleIndex ? btnPrimary : btnGhost}
            onClick={() => act({ type: "riddle", index, phase: "intro" })}
          >
            {index + 1}
            {riddlesScored.includes(item.id) ? " ✓" : ""}
          </button>
        ))}
      </div>
      <div>
        <p className="font-display text-2xl text-accent-deep">{riddle.question}</p>
        <p className="text-muted">Відповідь: {riddle.answer}</p>
      </div>
      <PhaseButtons
        phase={riddlePhase}
        onPhase={(phase) => act({ type: "riddle", index: riddleIndex, phase })}
      />
      <div className="space-y-2">
        {riddle.options.map((option, index) => (
          <div key={option} className="rounded-lg border border-line p-2">
            <p className={index === riddle.correct ? "font-semibold text-accent" : ""}>
              {index === riddle.correct ? "✅ " : ""}
              {option}
            </p>
            {SIDE_IDS.map((side) => (
              <Bar key={side} side={side} value={stats.options[index][side]} total={stats.total[side]} />
            ))}
          </div>
        ))}
      </div>
      <div>
        <p className="mb-1 font-semibold">Частка правильних (відповідей)</p>
        <AccuracyLine accuracy={stats.accuracy} votes={stats.total} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={scored}
          onClick={() => act({ type: "riddleScore" })}
        >
          {scored ? "Бал за загадку нараховано" : "Нарахувати бал переможцю (+1)"}
        </button>
        {riddleIndex + 1 < RIDDLES.length ? (
          <button
            type="button"
            className={btnGhost}
            onClick={() => act({ type: "riddle", index: riddleIndex + 1, phase: "intro" })}
          >
            Наступна загадка →
          </button>
        ) : null}
      </div>
    </section>
  );
}

function OldestTop({ data, act }: { data: HostState; act: Act }) {
  const { oldest, elder } = data.control;
  return (
    <section className={panel}>
      <p className="mb-2 font-semibold">Топ на екрані</p>
      {elder ? (
        <p className="mb-2 rounded-lg bg-accent-soft p-2">
          👑 {TITLES.elder}: <span className="font-semibold">{elder.name}</span>, {elder.year}
        </p>
      ) : null}
      {oldest.length === 0 ? <p className="text-muted">Схваліть записи кнопкою «У топ».</p> : null}
      <ul className="space-y-1">
        {oldest.map((entry) => (
          <li key={entry.subId} className="flex items-center gap-2">
            <span className={`font-display text-xl ${SIDE_STYLE[entry.side].text}`}>{entry.year}</span>
            <span className="flex-1">
              {entry.name}: {entry.text}
            </span>
            <button type="button" className={btnGhost} onClick={() => act({ type: "removeOldest", subId: entry.subId })}>
              Прибрати
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FinaleControls({ data, act }: { data: HostState; act: Act }) {
  const { finale } = data.control;
  return (
    <section className={`${panel} space-y-3`}>
      <p>
        «Гірко!» натиснули {data.gorko} {plural(data.gorko, ["раз", "рази", "разів"])}.
      </p>
      <p className="text-muted">
        Титули: {TITLES.male} — найактивніший чоловік, {TITLES.female} — найактивніша
        жінка на все весілля, незалежно від сторони (відповіді, тексти, отримані бали;
        сховані гості не враховуються). {TITLES.elder} — той, кого ви обрали в блоці
        «Найдавніше весілля». Результат фіксується в момент натискання.
      </p>
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} onClick={() => act({ type: "finale", reveal: true })}>
          {finale ? "Перерахувати результати" : "Оголосити результати"}
        </button>
        {finale ? (
          <button type="button" className={btnGhost} onClick={() => act({ type: "finale", reveal: false })}>
            Сховати результати
          </button>
        ) : null}
      </div>
      {finale ? (
        <div className="rounded-xl border border-line p-3">
          <p>
            Переможець:{" "}
            <span className="font-semibold">
              {finale.winner === "draw" ? "нічия" : SIDES[finale.winner].label}
            </span>{" "}
            ({finale.scores.groom} : {finale.scores.bride})
          </p>
          {(
            [
              [TITLES.male, finale.male],
              [TITLES.female, finale.female],
            ] as const
          ).map(([title, holder]) => (
            <p key={title}>
              {title}:{" "}
              {holder ? `${holder.name} (${holder.place}, ${SIDES[holder.side].short.toLowerCase()})` : "—"}
            </p>
          ))}
          <p>
            {TITLES.elder}: {finale.elder ? `${finale.elder.name}, ${finale.elder.year}` : "—"}
          </p>
        </div>
      ) : null}
    </section>
  );
}

function Scores({ data, act }: { data: HostState; act: Act }) {
  return (
    <section className={panel}>
      <p className="mb-2 font-semibold">Рахунок</p>
      {SIDE_IDS.map((side) => (
        <div key={side} className="flex items-center gap-2 py-1">
          <span className={`flex-1 font-semibold ${SIDE_STYLE[side].text}`}>
            {SIDES[side].label}
            <span className="block text-xs font-normal text-muted">
              {data.guests[side]} {plural(data.guests[side], ["гість", "гості", "гостей"])}
            </span>
          </span>
          <button type="button" className={btnGhost} onClick={() => act({ type: "sidePoints", side, delta: -1 })}>
            −
          </button>
          <span className={`w-8 text-center font-display text-3xl ${SIDE_STYLE[side].text}`}>
            {data.scores[side]}
          </span>
          <button type="button" className={btnGhost} onClick={() => act({ type: "sidePoints", side, delta: 1 })}>
            +
          </button>
        </div>
      ))}
    </section>
  );
}

function OnScreen({ data, act }: { data: HostState; act: Act }) {
  const { highlight } = data.control;
  return (
    <section className={panel}>
      <p className="mb-2 font-semibold">Текст гостя на екрані</p>
      {highlight ? (
        <>
          <p className="italic">«{highlight.text}»</p>
          <p className="mt-1 text-xs text-muted">
            {highlight.name}, {SIDES[highlight.side].short.toLowerCase()}
          </p>
          <button
            type="button"
            className={`${btnGhost} mt-2`}
            onClick={() => act({ type: "highlight", subId: null })}
          >
            Прибрати
          </button>
        </>
      ) : (
        <p className="text-muted">Нічого.</p>
      )}
    </section>
  );
}

function Orders({ data, act }: { data: HostState; act: Act }) {
  const [base, setBase] = useState("");
  return (
    <section className={panel}>
      <p className="font-semibold">Лічильник книжок: {data.orders}</p>
      <p className="text-xs text-muted">
        {data.ordersBase} початкових + {data.ordersCounted} через сайт з моменту запуску
        лічильника
      </p>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act({ type: "ordersBase", value: Number(base) }).then(() => setBase(""));
        }}
      >
        <input
          className="w-full rounded-lg border border-line px-2 py-1"
          inputMode="numeric"
          placeholder="Початкове число"
          value={base}
          onChange={(event) => setBase(event.target.value.replace(/\D/g, ""))}
        />
        <button className={btnGhost} disabled={!base}>
          Зберегти
        </button>
      </form>
    </section>
  );
}

function Reset({ act }: { act: Act }) {
  return (
    <section className={panel}>
      <p className="text-xs text-muted">
        Після репетиції: стерти гостей, тексти, голоси й бали. Лічильник замовлень не
        зачіпається.
      </p>
      <button
        type="button"
        className={`${btnDanger} mt-2 w-full`}
        onClick={() => {
          const confirm = window.prompt("Щоб стерти всі дані гри, введіть СКИНУТИ");
          if (confirm) void act({ type: "reset", confirm });
        }}
      >
        Скинути гру
      </button>
    </section>
  );
}

