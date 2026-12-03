import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

/**
 * Гість — випадковий ID у httpOnly-куці: його не видно в адресі, а
 * підробити чужий неможливо (його не вгадати).
 *
 * Ведучий входить паролем (STREAM_HOST_PASSWORD). У куці лежить не пароль,
 * а HMAC від нього: зміна пароля одразу розлогінює всі старі сесії.
 */
const GUEST_COOKIE = "tw_stream_guest";
const HOST_COOKIE = "tw_stream_host";
const IS_PROD = process.env.NODE_ENV === "production";
const DEV_HOST_PASSWORD = "talalai";

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: IS_PROD,
  path: "/",
  maxAge,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function readGuestId() {
  const value = (await cookies()).get(GUEST_COOKIE)?.value;
  return value && UUID.test(value) ? value : null;
}

export function setGuestCookie(response: NextResponse, id: string) {
  response.cookies.set(GUEST_COOKIE, id, cookieOptions(60 * 60 * 24 * 14));
}

/** Пароль ведучого; локально без змінної — тестовий, у продакшні — обовʼязковий. */
function hostPassword() {
  const value = process.env.STREAM_HOST_PASSWORD?.trim();
  if (value) return value;
  return IS_PROD ? null : DEV_HOST_PASSWORD;
}

const tokenFor = (password: string) =>
  crypto.createHmac("sha256", password).update("tw-stream-host").digest("hex");

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

export function checkHostPassword(input: unknown) {
  const password = hostPassword();
  return password !== null && typeof input === "string" && safeEqual(input, password);
}

export function setHostCookie(response: NextResponse) {
  const password = hostPassword();
  if (password) response.cookies.set(HOST_COOKIE, tokenFor(password), cookieOptions(60 * 60 * 12));
}

export function clearHostCookie(response: NextResponse) {
  response.cookies.set(HOST_COOKIE, "", cookieOptions(0));
}

export async function isHost() {
  const password = hostPassword();
  const value = (await cookies()).get(HOST_COOKIE)?.value;
  return Boolean(password && value && safeEqual(value, tokenFor(password)));
}
