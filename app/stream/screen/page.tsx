import type { Metadata } from "next";
import QRCode from "qrcode";
import ScreenApp from "@/components/stream/ScreenApp";
import { BOOK } from "@/config/book";

export const metadata: Metadata = {
  title: "Екран стріму",
  robots: { index: false, follow: false },
};

export default async function StreamScreenPage() {
  const url = `${BOOK.siteUrl}/stream`;
  const qrSvg = await QRCode.toString(url, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#0e4a2e", light: "#ffffff" },
  });
  return <ScreenApp qrSvg={qrSvg} url={url.replace(/^https?:\/\//, "")} />;
}
