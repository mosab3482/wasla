type Level = "info" | "warn" | "error";

/** One JSON object per line, so any log collector can read it. */
export function log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  if (process.env.LOG_LEVEL === "silent") return;
  const entry = { time: new Date().toISOString(), level, message, ...fields };
  process[level === "error" ? "stderr" : "stdout"].write(`${JSON.stringify(entry)}\n`);
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
