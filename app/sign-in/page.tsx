import type { Metadata } from "next";
import { Logo } from "../../src/ui/shell.tsx";
import { SignIn } from "../../src/ui/start.tsx";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <>
      <header className="bar">
        <Logo />
      </header>
      <main className="page stack" style={{ maxWidth: 460 }}>
        <h1>Sign in</h1>
        <p className="soft">Whoever runs this gateway gave you a token that starts with tk_person.</p>
        <SignIn />
      </main>
    </>
  );
}
