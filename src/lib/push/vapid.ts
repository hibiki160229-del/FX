import { sql } from "@/lib/db";
import * as webpush from "web-push";

export type VapidKeys = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

const g = globalThis as typeof globalThis & {
  __enmyakuVapid?: VapidKeys;
  __enmyakuVapidLoading?: Promise<VapidKeys>;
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

function apply(keys: VapidKeys): VapidKeys {
  g.__enmyakuVapid = keys;
  webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  return keys;
}

async function loadOrCreate(): Promise<VapidKeys> {
  const env = fromEnv();
  if (env) return apply(env);

  const rows = await sql<{
    public_key: string;
    private_key: string;
    subject: string;
  }>(
    `select public_key, private_key, subject from vapid_keys where id = 1 limit 1`,
  );
  const row = rows[0];
  if (row?.public_key && row?.private_key) {
    return apply({
      publicKey: row.public_key,
      privateKey: row.private_key,
      subject: row.subject || "mailto:enmyaku@localhost",
    });
  }

  const generated = webpush.generateVAPIDKeys();
  const next: VapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: process.env.VAPID_SUBJECT?.trim() || "mailto:enmyaku@localhost",
  };
  await sql(
    `insert into vapid_keys (id, public_key, private_key, subject, updated_at_ms)
     values (1, $1, $2, $3, $4)
     on conflict (id) do nothing`,
    [next.publicKey, next.privateKey, next.subject, Date.now()],
  );
  // Re-read in case another instance won the insert
  const again = await sql<{
    public_key: string;
    private_key: string;
    subject: string;
  }>(
    `select public_key, private_key, subject from vapid_keys where id = 1 limit 1`,
  );
  const stable = again[0];
  if (stable?.public_key && stable?.private_key) {
    return apply({
      publicKey: stable.public_key,
      privateKey: stable.private_key,
      subject: stable.subject || next.subject,
    });
  }
  return apply(next);
}

/** Resolve VAPID keys (env → DB → generate). Configures web-push. */
export async function getVapidKeys(): Promise<VapidKeys> {
  if (g.__enmyakuVapid) {
    webpush.setVapidDetails(
      g.__enmyakuVapid.subject,
      g.__enmyakuVapid.publicKey,
      g.__enmyakuVapid.privateKey,
    );
    return g.__enmyakuVapid;
  }
  if (!g.__enmyakuVapidLoading) {
    g.__enmyakuVapidLoading = loadOrCreate().finally(() => {
      g.__enmyakuVapidLoading = undefined;
    });
  }
  return g.__enmyakuVapidLoading;
}
