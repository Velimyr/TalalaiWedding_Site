import type { Metadata } from "next";
import GuestApp from "@/components/stream/GuestApp";
import { BOOK } from "@/config/book";

export const metadata: Metadata = {
  title: `Весілля в прямому ефірі — ${BOOK.title}`,
  description: "Інтерактивна сторінка стріму-презентації книги «Талалаївське весілля».",
  alternates: { canonical: "/stream" },
};

export default function StreamPage() {
  return <GuestApp />;
}
