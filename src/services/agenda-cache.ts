import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";

export type AgendaCacheCategory = "appointments" | "availability" | "customers";

type CacheEnvelope<T> = { version: number; data: T };

const cacheVersion = 1;
const appAccessKey = process.env.EXPO_PUBLIC_APP_ACCESS_KEY ?? "";
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") ?? "";
const revisions = new Map<AgendaCacheCategory, number>();
const lastSavedValues = new Map<string, string>();
const writeQueues = new Map<string, Promise<void>>();
let namespacePromise: Promise<string> | undefined;

async function getNamespace() {
  namespacePromise ??= Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${apiUrl}\n${appAccessKey}`,
  );
  return namespacePromise;
}

async function getStorageKey(category: AgendaCacheCategory) {
  return `agenda-cache:${await getNamespace()}:${category}`;
}

export function getAgendaCacheRevision(category: AgendaCacheCategory) {
  return revisions.get(category) ?? 0;
}

export function invalidateAgendaCacheRevision(category: AgendaCacheCategory) {
  const nextRevision = getAgendaCacheRevision(category) + 1;
  revisions.set(category, nextRevision);
  return nextRevision;
}

export async function readAgendaCache<T>(category: AgendaCacheCategory): Promise<T[] | null> {
  try {
    const key = await getStorageKey(category);
    const serialized = await AsyncStorage.getItem(key);
    if (serialized === null) {
      return null;
    }

    const envelope = JSON.parse(serialized) as Partial<CacheEnvelope<unknown>>;
    if (envelope.version !== cacheVersion || !Array.isArray(envelope.data)) {
      await AsyncStorage.removeItem(key);
      lastSavedValues.delete(key);
      return null;
    }

    lastSavedValues.set(key, serialized);
    return envelope.data as T[];
  } catch {
    return null;
  }
}

export async function writeAgendaCache<T>(
  category: AgendaCacheCategory,
  data: T[],
  expectedRevision?: number,
) {
  if (expectedRevision !== undefined && expectedRevision !== getAgendaCacheRevision(category)) return;

  let key: string;
  let serialized: string;
  try {
    key = await getStorageKey(category);
    serialized = JSON.stringify({ version: cacheVersion, data } satisfies CacheEnvelope<T[]>);
  } catch {
    return;
  }

  if (lastSavedValues.get(key) === serialized) return;

  const previousWrite = writeQueues.get(key) ?? Promise.resolve();
  const currentWrite = previousWrite
    .catch(() => undefined)
    .then(async () => {
      if (expectedRevision !== undefined && expectedRevision !== getAgendaCacheRevision(category)) return;
      if (lastSavedValues.get(key) === serialized) return;
      await AsyncStorage.setItem(key, serialized);
      lastSavedValues.set(key, serialized);
    })
    .catch(() => undefined)
    .finally(() => {
      if (writeQueues.get(key) === currentWrite) writeQueues.delete(key);
    });

  writeQueues.set(key, currentWrite);
  await currentWrite;
}

export async function clearAgendaCache() {
  try {
    const namespace = await getNamespace();
    const keys = await AsyncStorage.getAllKeys();
    const prefix = `agenda-cache:${namespace}:`;
    const matchingKeys = keys.filter((key) => key.startsWith(prefix));
    await AsyncStorage.multiRemove(matchingKeys);
    lastSavedValues.clear();
    for (const category of ["appointments", "availability", "customers"] as const) {
      invalidateAgendaCacheRevision(category);
    }
  } catch {}
}
