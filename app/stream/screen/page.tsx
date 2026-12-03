import type { Metadata } from "next";
import { headers } from "next/headers";
import QRCode from "qrcode";
import ScreenApp from "@/components/stream/ScreenApp";

export const metadata: Metadata = {
  title: "Екран стріму",
  robots: { index: false, follow: false },
};

/**
 * Адреса для QR береться з самого запиту, а не з NEXT_PUBLIC_SITE_URL:
 * екран відкривають на тому ж домені, куди мають прийти глядачі, і QR
 * не поведе на localhost, якщо змінну забули задати.
 */
async function siteOrigin() {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const proto =
    list.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

const qr = (url: string) =>
  QRCode.toString(url, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#0e4a2e", light: "#ffffff" },
  });

const bare = (url: string) => url.replace(/^https?:\/\//, "");

export default async function StreamScreenPage() {
  const origin = await siteOrigin();
  const guestUrl = `${origin}/stream`;
  // Блок «Книжка»: QR веде не на стрім, а на форму замовлення на головній.
  const orderUrl = `${origin}/#order`;
  const [qrSvg, orderQrSvg] = await Promise.all([qr(guestUrl), qr(orderUrl)]);
  return (
    <ScreenApp
      qrSvg={qrSvg}
      url={bare(guestUrl)}
      orderQrSvg={orderQrSvg}
      orderUrl={bare(orderUrl)}
    />
  );
}
