import type { Metadata } from "next";
import { ToolsPage } from "../../src/ui/tools.tsx";

export const metadata: Metadata = { title: "Tools" };

export default function Page() {
  return <ToolsPage />;
}
