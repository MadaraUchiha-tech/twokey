import type { Metadata } from "next";
import { LogPage } from "../../src/ui/log.tsx";

export const metadata: Metadata = { title: "Log" };

export default function Page() {
  return <LogPage />;
}
