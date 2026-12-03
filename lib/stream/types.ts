import type { Gender, Side, StageId, SubmissionKind } from "@/config/stream";

/**
 * Спільні типи стану стріму: їх читають і роути, і сторінки.
 */

/**
 * Фаза голосування: intro — питання видно, відповідати ще не можна;
 * open — приймаємо відповіді; closed — прийом закрито, видно розподіл;
 * revealed — показано правильну відповідь.
 */
export type Phase = "intro" | "open" | "closed" | "revealed";

export type Verdict = "rushnyk" | "harbuz" | "awarded";

export type SubmissionStatus = "new" | "shown" | "approved" | "hidden" | Verdict;

export type Submission = {
  id: string;
  kind: SubmissionKind;
  guestId: string;
  name: string;
  side: Side;
  text: string;
  /** Лише для «Найдавнішого весілля». */
  year?: number;
  status: SubmissionStatus;
  createdAt: number;
};

/** Те, що ведучий вивів на екран. */
export type Highlight = {
  kind: SubmissionKind;
  subId: string;
  name: string;
  side: Side;
  text: string;
  year?: number;
  verdict?: Verdict;
};

export type OldestEntry = {
  subId: string;
  guestId: string;
  name: string;
  side: Side;
  year: number;
  text: string;
};

export type TitleHolder = { name: string; side: Side; place: string };

export type FinaleResult = {
  winner: Side | "draw";
  scores: Record<Side, number>;
  /** Старший боярин — найактивніший чоловік. */
  male: TitleHolder | null;
  /** Старша дружка — найактивніша жінка. */
  female: TitleHolder | null;
  elder: OldestEntry | null;
};

/** Керування стрімом — пише лише ведучий. */
export type Control = {
  stage: StageId;
  revealed: boolean;
  korovai: Phase;
  korovaiScored: boolean;
  riddleIndex: number;
  riddlePhase: Phase;
  /** id загадок, за які бал уже нараховано. */
  riddlesScored: string[];
  highlight: Highlight | null;
  /** Схвалені ведучим записи «Найдавнішого весілля», від найстаршого. */
  oldest: OldestEntry[];
  elder: OldestEntry | null;
  finale: FinaleResult | null;
  updatedAt: number;
};

export type Guest = {
  id: string;
  name: string;
  place: string;
  side: Side;
  /** Необовʼязкове лише для гостей, що зареєструвалися до появи поля. */
  gender?: Gender;
  hidden?: boolean;
  createdAt: number;
};

export type SideTally = Record<Side, number>;

/** Публічний стан: однаковий для всіх, кешується на CDN. */
export type PublicState = {
  control: Control;
  scores: SideTally;
  guests: SideTally;
  places: { name: string; place: string; side: Side }[];
  korovai: {
    votes: SideTally;
    /** Частка правильних відповідей сторони, 0–1. Лише після revealed. */
    accuracy: SideTally | null;
    /** Скільки гостей кожної сторони «покликали б» кожну жінку. Після closed. */
    invited: SideTally[] | null;
  };
  riddle: {
    id: string;
    total: SideTally;
    /** Розподіл відповідей за варіантами. Після closed. */
    options: SideTally[] | null;
    /** Частка правильних відповідей сторони, 0–1. Лише після revealed. */
    accuracy: SideTally | null;
  };
  gorko: number;
  orders: number;
  serverTime: number;
};

/** Стан конкретного гостя. */
export type GuestState =
  | { registered: false }
  | {
      registered: true;
      guest: Guest;
      points: number;
      korovai: boolean[] | null;
      riddles: Record<string, number>;
      sent: Record<SubmissionKind, number>;
    };

export type VoteStats = {
  votes: SideTally;
  accuracy: SideTally;
  invited: SideTally[];
};

export type RiddleStats = {
  id: string;
  total: SideTally;
  options: SideTally[];
  accuracy: SideTally;
};

/**
 * Стан для панелі ведучого: те саме, що публічний, але статистика
 * голосувань — повна, без приховування до розкриття, плюс тексти гостей.
 */
export type HostState = Omit<PublicState, "korovai" | "riddle"> & {
  korovai: VoteStats;
  riddle: RiddleStats;
  submissions: Submission[];
  recentGuests: Guest[];
  ordersBase: number;
  ordersCounted: number;
};
