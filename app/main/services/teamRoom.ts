import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { lstat, open, readdir, writeFile } from "node:fs/promises";

export interface TeamMessage { author: string; body: string; time: number }

function valid(m: TeamMessage): boolean {
  return typeof m?.author === "string" && !!m.author.trim() && m.author.length <= 60 &&
    typeof m.body === "string" && !!m.body.trim() && m.body.length <= 2000 &&
    Number.isSafeInteger(m.time) && m.time > 0 && m.time <= 9999999999999;
}

// One immutable file per send avoids lost updates on synchronised drives.
export async function sendMessage(folder: string, author: string, body: string) {
  const message = { author, body, time: Date.now() };
  if (!valid(message)) throw new Error("Enter your name and message.");
  await writeFile(join(folder, `kkss-${message.time}-${randomUUID()}.json`), JSON.stringify(message), { flag: "wx" });
}

export async function readRoom(folder: string): Promise<TeamMessage[]> {
  const names = (await readdir(folder)).filter(f => /^kkss-\d{13}-[a-f0-9-]{36}\.json$/.test(f)).sort().slice(-60);
  const messages: TeamMessage[] = [];
  for (const name of names) {
    try {
      const file = join(folder, name);
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > 16384) continue;
      const handle = await open(file, "r");
      try {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(16385));
        if (bytesRead > 16384) continue;
        const m = JSON.parse(buffer.toString("utf8", 0, bytesRead));
        if (valid(m) && name.startsWith(`kkss-${m.time}-`)) messages.push({ author: m.author, body: m.body, time: m.time });
      } finally { await handle.close(); }
    } catch { /* Partial sync or malformed message. Retry on the next poll. */ }
  }
  return messages;
}
