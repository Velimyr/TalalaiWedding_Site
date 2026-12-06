import type { Metadata } from "next";
import GuestApp from "@/components/stream/GuestApp";
import { BOOK } from "@/config/book";
import { TEXTS } from "@/config/stream";

export const metadata: Metadata = {
  title: `${TEXTS.common.pageTitle} — ${BOOK.title}`,
  description: TEXTS.common.pageDescription,
  alternates: { canonical: "/stream" },
};

export default function StreamPage() {
  return <GuestApp />;
}
