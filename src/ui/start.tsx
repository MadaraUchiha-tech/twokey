"use client";
import { useState, type FormEvent } from "react";
import { api } from "./api.ts";

export function StartDemo() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const start = async () => {
    setBusy(true);
    try {
      await api("/api/demo", "POST");
      location.assign("/calls");
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <button className="key" onClick={() => void start()} disabled={busy}>
        {busy ? "Setting up your shop" : "Try the live demo"}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </>
  );
}

export function SignIn() {
  const [problem, setProblem] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = new FormData(event.currentTarget).get("token");
    try {
      await api("/api/session", "POST", { token });
      location.assign("/calls");
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  return (
    <form className="stack" onSubmit={(event) => void submit(event)}>
      <label className="stack" style={{ gap: 4 }}>
        Your token
        <input name="token" type="password" autoComplete="current-password" required />
      </label>
      {problem && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}
      <div>
        <button className="key">Sign in</button>
      </div>
    </form>
  );
}
