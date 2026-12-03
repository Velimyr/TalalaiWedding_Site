import type { Metadata } from "next";
import HostApp from "@/components/stream/HostApp";

export const metadata: Metadata = {
  title: "Пульт ведучого — стрім",
  robots: { index: false, follow: false },
};

export default function StreamHostPage() {
  return <HostApp />;
}
