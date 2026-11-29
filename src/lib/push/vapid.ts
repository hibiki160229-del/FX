import { mkdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import path from "path";
import * as webpush from "web-push";

export type VapidKeys = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

const DATA_DIR = path.join(process.cwd(), ".data");
const VAPID_FILE = path.join(DATA_DIR, "vapid.json");

const g = globalThis as typeof globalThis & {
  __enmyakuVapid?: VapidKeys;
};

function fromEnv(): VapidKeys | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT?.trim() || "mailto:enmyaku@localhost",
  };
}

function fromDisk(): VapidKeys | null {
  try {
    if (!existsSync(VAPID_FILE)) return null;
    const raw = JSON.parse(readFileSync(VAPID_FILE, "utf8")) as VapidKeys;
    if (raw?.publicKey && raw?.privateKey) {
      return {
        publicKey: raw.publicKey,
        privateKey: raw.privateKey,
        subject: raw.subject || "mailto:enmyaku@localhost",
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function persist(keys: VapidKeys) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2), "utf8");
  } catch {
    // ephemeral hosts may refuse writes
  }
}

/** Resolve VAPID keys (env → disk → generate). Configures web-push. */
export function getVapidKeys(): VapidKeys {
  if (g.__enmyakuVapid) {
    webpush.setVapidDetails(
      g.__enmyakuVapid.subject,
      g.__enmyakuVapid.publicKey,
      g.__enmyakuVapid.privateKey,
    );
    return g.__enmyakuVapid;
  }

  const keys = fromEnv() ?? fromDisk() ?? (() => {
    const generated = webpush.generateVAPIDKeys();
    const next: VapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: process.env.VAPID_SUBJECT?.trim() || "mailto:enmyaku@localhost",
    };
    persist(next);
    return next;
  })();

  g.__enmyakuVapid = keys;
  webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  return keys;
}
