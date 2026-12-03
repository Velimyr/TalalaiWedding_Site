"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SIDES, type Side } from "@/config/stream";

/**
 * Опитування стану: сторінки стріму раз на interval перечитують JSON.
 * Вкладка у фоні не опитує — телефон у кишені не витрачає ні трафік, ні
 * ліміти сховища. interval = 0 — лише одне читання; далі — через refresh().
 */
export function usePoll<T>(url: string, interval: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(
    null,
  );
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const response = await fetch(url, { cache: "no-store" });
      const json = await response.json().catch(() => ({}));
      if (response.ok) {
        setData(json as T);
        setError(null);
      } else {
        setError({ status: response.status, message: json.error ?? "Помилка" });
      }
    } catch {
      setError({ status: 0, message: "Немає звʼязку" });
    } finally {
      busy.current = false;
    }
  }, [url]);

  useEffect(() => {
    // Перше читання — одразу, далі — за таймером.
    const first = setTimeout(refresh, 0);
    if (interval <= 0) return () => clearTimeout(first);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, interval);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, interval]);

  return { data, error, refresh, setData };
}

export async function postJson<T = unknown>(
  url: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    return response.ok
      ? { ok: true, data: json as T }
      : { ok: false, error: json.error ?? "Щось пішло не так" };
  } catch {
    return { ok: false, error: "Немає звʼязку, спробуйте ще раз" };
  }
}

/** Кольори сторін: наречений — синій, наречена — червоний. */
export const SIDE_STYLE: Record<
  Side,
  { text: string; bg: string; soft: string; border: string; bar: string }
> = {
  groom: {
    text: "text-blue",
    bg: "bg-blue",
    soft: "bg-blue-soft",
    border: "border-blue/40",
    bar: "bg-blue",
  },
  bride: {
    text: "text-red",
    bg: "bg-red",
    soft: "bg-red-soft",
    border: "border-red/40",
    bar: "bg-red",
  },
};

export function SideBadge({ side, short = false }: { side: Side; short?: boolean }) {
  const style = SIDE_STYLE[side];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.border} ${style.soft} ${style.text}`}
    >
      {short ? SIDES[side].short : SIDES[side].label}
    </span>
  );
}

/** «1 гість / 2 гості / 5 гостей». */
export function plural(count: number, forms: [string, string, string]) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Смужка розподілу голосів однієї сторони. */
export function Bar({
  side,
  value,
  total,
  label,
}: {
  side: Side;
  value: number;
  total: number;
  label?: string;
}) {
  const share = total > 0 ? value / total : 0;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className={`w-20 shrink-0 font-semibold ${SIDE_STYLE[side].text}`}>
        {label ?? SIDES[side].short}
      </span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-strong">
        <div
          className={`h-full rounded-full transition-all duration-700 ${SIDE_STYLE[side].bar}`}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <span className="w-10 shrink-0 text-right tabular-nums text-muted">
        {percent(share)}
      </span>
    </div>
  );
}
