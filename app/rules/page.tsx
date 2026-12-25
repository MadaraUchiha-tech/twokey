import type { Metadata } from "next";
import { RulesPage } from "../../src/ui/rules.tsx";

export const metadata: Metadata = { title: "Rules" };

export default function Page() {
  return <RulesPage />;
}
