import { NextResponse } from "next/server";
import { ensureSchema } from "./schema";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

/** Wrap a route handler: make sure the schema exists and turn thrown errors into JSON. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      await ensureSchema();
      return await fn(...args);
    } catch (e: any) {
      if (e?.status >= 400 && e?.status < 500) return NextResponse.json({ error: e.message, ...(e.warnings ? { warnings: e.warnings } : {}) }, { status: e.status });
      console.error(e);
      return fail(e?.message || "Server error", 500);
    }
  };
}

export const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
