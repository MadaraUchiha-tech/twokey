"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export async function api<T = unknown>(path: string, method = "GET", data?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    ...(data === undefined
      ? {}
      : { body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
  });
  const answer = (await response
    .json()
    .catch(() => ({ error: "The server gave no usable answer." }))) as T & { error?: string };
  if (response.status === 401 && location.pathname !== "/sign-in") location.assign("/");
  if (!response.ok) throw new Error(answer.error ?? "Something went wrong.");
  return answer;
}

/** Keeps data fresh, but only while someone is looking at the page. */
export function useLive<T>(path: string, everyMs?: number) {
  const [data, setData] = useState<T>();
  const [problem, setProblem] = useState<string>();
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const answer = await api<T>(path);
      if (turn !== latest.current) return; // a newer request is under way
      setData(answer);
      setProblem(undefined);
    } catch (error) {
      if (turn === latest.current) setProblem((error as Error).message);
    }
  }, [path]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const tick = async () => {
      if (!document.hidden) await reload();
      if (everyMs && !over) timer = setTimeout(tick, everyMs);
    };
    const back = () => {
      if (!document.hidden) void reload();
    };
    void tick();
    document.addEventListener("visibilitychange", back);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [reload, everyMs]);
  return { data, problem, reload };
}
