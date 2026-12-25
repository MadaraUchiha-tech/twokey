import type { Metadata } from "next";
import { CallsPage } from "../../src/ui/calls.tsx";

export const metadata: Metadata = { title: "Calls" };

export default function Page() {
  return <CallsPage />;
}
