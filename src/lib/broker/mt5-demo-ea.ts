import { DEMO_EA_SOURCE } from "./mt5-demo-source";
import { mt5EaOrigin } from "./mt5-ea";

const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");

export function buildDemoEa(origin: string, key: string): string {
  if (!mt5EaOrigin(origin) || !/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid EA input");
  return crlf(DEMO_EA_SOURCE.replace("__DEMO_URL__", origin).replace("__DEMO_KEY__", key));
}
