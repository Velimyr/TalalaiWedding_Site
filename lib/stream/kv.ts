import { Redis } from "@upstash/redis";

/**
 * Мінімальний набір команд сховища, який потрібен стріму.
 *
 * У продакшні це Upstash Redis (підключається з Vercel Marketplace; він
 * задає або UPSTASH_REDIS_REST_*, або KV_REST_API_*). Локально, поки ключів
 * немає, — сховище в памʼяті процесу: щоб сторінку можна було прогнати без
 * жодних налаштувань. У продакшні без ключів сховища немає зовсім, і стрім
 * чесно показує «інтерактив недоступний» (мʼяка деградація, як і решта сайту).
 */
export interface Kv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  incrby(key: string, by: number): Promise<number>;
  hget(key: string, field: string): Promise<string | null>;
  hmget(key: string, fields: string[]): Promise<(string | null)[]>;
  hgetall(key: string): Promise<Record<string, string>>;
  hset(key: string, field: string, value: string): Promise<void>;
  /** true — поле записане, false — воно вже було. */
  hsetnx(key: string, field: string, value: string): Promise<boolean>;
  hdel(key: string, field: string): Promise<void>;
  hincrby(key: string, field: string, by: number): Promise<number>;
  zincrby(key: string, member: string, by: number): Promise<number>;
  zscore(key: string, member: string): Promise<number>;
  /** Перші count елементів за спаданням рахунку. */
  ztop(key: string, count: number): Promise<{ member: string; score: number }[]>;
  /** Додати на початок списку й обрізати його до max елементів. */
  lpushCapped(key: string, value: string, max: number): Promise<void>;
  lrange(key: string, count: number): Promise<string[]>;
  /** Видалити всі ключі з префіксом. */
  clear(prefix: string): Promise<void>;
}

const asString = (value: unknown) =>
  value === null || value === undefined ? null : String(value);

function upstashKv(url: string, token: string): Kv {
  const redis = new Redis({
    url,
    token,
    automaticDeserialization: false,
    enableAutoPipelining: true,
  });

  return {
    get: async (key) => asString(await redis.get(key)),
    set: async (key, value) => {
      await redis.set(key, value);
    },
    incrby: (key, by) => redis.incrby(key, by),
    hget: async (key, field) => asString(await redis.hget(key, field)),
    // З automaticDeserialization: false клієнт віддає відповіді Redis як є:
    // HMGET — масив значень у порядку полів, HGETALL — пласкі пари
    // [поле, значення, поле, значення…]. Обʼєкт лишається запасним варіантом
    // на випадок, якщо клієнт колись почне розбирати їх сам.
    hmget: async (key, fields) => {
      if (fields.length === 0) return [];
      const result = (await redis.hmget(key, ...fields)) as unknown;
      if (Array.isArray(result)) return fields.map((_, index) => asString(result[index]));
      const record = (result ?? {}) as Record<string, unknown>;
      return fields.map((field) => asString(record[field]));
    },
    hgetall: async (key) => {
      const result = (await redis.hgetall(key)) as unknown;
      if (Array.isArray(result)) {
        const out: Record<string, string> = {};
        for (let i = 0; i + 1 < result.length; i += 2) {
          out[String(result[i])] = String(result[i + 1]);
        }
        return out;
      }
      return Object.fromEntries(
        Object.entries((result ?? {}) as Record<string, unknown>).map(([field, value]) => [
          field,
          String(value),
        ]),
      );
    },
    hset: async (key, field, value) => {
      await redis.hset(key, { [field]: value });
    },
    hsetnx: async (key, field, value) =>
      (await redis.hsetnx(key, field, value)) === 1,
    hdel: async (key, field) => {
      await redis.hdel(key, field);
    },
    hincrby: (key, field, by) => redis.hincrby(key, field, by),
    zincrby: (key, member, by) => redis.zincrby(key, by, member),
    zscore: async (key, member) => Number((await redis.zscore(key, member)) ?? 0),
    ztop: async (key, count) => {
      const flat = (await redis.zrange(key, 0, count - 1, {
        rev: true,
        withScores: true,
      })) as unknown[];
      const out: { member: string; score: number }[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        out.push({ member: String(flat[i]), score: Number(flat[i + 1]) });
      }
      return out;
    },
    lpushCapped: async (key, value, max) => {
      await redis.lpush(key, value);
      await redis.ltrim(key, 0, max - 1);
    },
    lrange: async (key, count) =>
      ((await redis.lrange(key, 0, count - 1)) as unknown[]).map(String),
    clear: async (prefix) => {
      let cursor: string | number = 0;
      do {
        const [next, keys]: [string | number, string[]] = await redis.scan(cursor, {
          match: `${prefix}*`,
          count: 200,
        });
        if (keys.length > 0) await redis.del(...keys);
        cursor = next;
      } while (String(cursor) !== "0");
    },
  };
}

type MemoryValue =
  | { type: "string"; value: string }
  | { type: "hash"; value: Map<string, string> }
  | { type: "zset"; value: Map<string, number> }
  | { type: "list"; value: string[] };

function memoryKv(): Kv {
  const data = new Map<string, MemoryValue>();

  const hash = (key: string) => {
    const entry = data.get(key);
    if (entry?.type === "hash") return entry.value;
    const value = new Map<string, string>();
    data.set(key, { type: "hash", value });
    return value;
  };
  const zset = (key: string) => {
    const entry = data.get(key);
    if (entry?.type === "zset") return entry.value;
    const value = new Map<string, number>();
    data.set(key, { type: "zset", value });
    return value;
  };
  const list = (key: string) => {
    const entry = data.get(key);
    if (entry?.type === "list") return entry.value;
    const value: string[] = [];
    data.set(key, { type: "list", value });
    return value;
  };

  return {
    get: async (key) => {
      const entry = data.get(key);
      return entry?.type === "string" ? entry.value : null;
    },
    set: async (key, value) => {
      data.set(key, { type: "string", value });
    },
    incrby: async (key, by) => {
      const entry = data.get(key);
      const next = (entry?.type === "string" ? Number(entry.value) : 0) + by;
      data.set(key, { type: "string", value: String(next) });
      return next;
    },
    hget: async (key, field) => hash(key).get(field) ?? null,
    hmget: async (key, fields) => fields.map((field) => hash(key).get(field) ?? null),
    hgetall: async (key) => Object.fromEntries(hash(key)),
    hset: async (key, field, value) => {
      hash(key).set(field, value);
    },
    hsetnx: async (key, field, value) => {
      const map = hash(key);
      if (map.has(field)) return false;
      map.set(field, value);
      return true;
    },
    hdel: async (key, field) => {
      hash(key).delete(field);
    },
    hincrby: async (key, field, by) => {
      const map = hash(key);
      const next = Number(map.get(field) ?? 0) + by;
      map.set(field, String(next));
      return next;
    },
    zincrby: async (key, member, by) => {
      const map = zset(key);
      const next = (map.get(member) ?? 0) + by;
      map.set(member, next);
      return next;
    },
    zscore: async (key, member) => zset(key).get(member) ?? 0,
    ztop: async (key, count) =>
      [...zset(key).entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, count)
        .map(([member, score]) => ({ member, score })),
    lpushCapped: async (key, value, max) => {
      const items = list(key);
      items.unshift(value);
      items.length = Math.min(items.length, max);
    },
    lrange: async (key, count) => list(key).slice(0, count),
    clear: async (prefix) => {
      for (const key of [...data.keys()]) {
        if (key.startsWith(prefix)) data.delete(key);
      }
    },
  };
}

const globalKv = globalThis as unknown as { __streamMemoryKv?: Kv };

let cached: Kv | null | undefined;

/** Сховище або null, якщо його не налаштовано (лише в продакшні). */
export function getKv(): Kv | null {
  if (cached !== undefined) return cached;

  const url =
    process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "";

  if (url && token) {
    cached = upstashKv(url, token);
  } else if (process.env.NODE_ENV !== "production") {
    console.warn(
      "[stream] Upstash не налаштовано — локально дані стріму живуть у памʼяті процесу",
    );
    // Один екземпляр на процес: роут-хендлери в dev збираються окремо.
    globalKv.__streamMemoryKv ??= memoryKv();
    cached = globalKv.__streamMemoryKv;
  } else {
    console.warn(
      "[stream] пропущено: не задані UPSTASH_REDIS_REST_URL / _TOKEN (або KV_REST_API_*)",
    );
    cached = null;
  }
  return cached;
}
