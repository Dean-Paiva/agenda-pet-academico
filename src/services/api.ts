import {
  getAgendaCacheRevision,
  invalidateAgendaCacheRevision,
  writeAgendaCache,
  type AgendaCacheCategory,
} from "@/services/agenda-cache";

export type AppointmentStatus = "Aguardando" | "Em andamento" | "Concluído";

export type AppointmentRecord = {
  id: string;
  customerId: string;
  date: string;
  time: string;
  pet: string;
  breed: string;
  owner: string;
  phone: string;
  service: string;
  price: number;
  status: AppointmentStatus;
  color: string;
};

export type AppointmentInput = {
  date: string;
  time: string;
  petName: string;
  ownerName: string;
  serviceName: string;
  price: number;
  customerId?: string;
  petId?: string;
  ownerPhone?: string;
  petBreed?: string;
};

export type CustomerPetInput = {
  id?: string;
  name: string;
  breed: string;
  size: "Pequeno" | "Medio" | "Grande";
  price: number;
  notes: string;
};

export type CustomerPetRecord = CustomerPetInput & {
  id: string;
  species: string;
};

export type CustomerRecord = {
  id: string;
  name: string;
  phone: string;
  notes: string;
  pets: CustomerPetRecord[];
};

export type AvailabilityBlockRecord = {
  id: string;
  date: string;
  time: string | null;
  reason: string;
};

export type CustomerInput = {
  name: string;
  phone: string;
  notes: string;
  pets: CustomerPetInput[];
};

export type AgendaNotificationRecord = {
  id: string;
  type: string;
  category: "appointments" | "availability" | "customers";
  title: string;
  body: string;
  petName: string;
  tutorName: string;
  date: string;
  time: string;
  serviceName: string;
  reason: string;
  readAt: string | null;
  createdAt: string;
};

type ApiErrorBody = { message?: string };
type CacheEntry = { value: unknown; expiresAt: number };

const apiBaseUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "");
const appAccessKey = process.env.EXPO_PUBLIC_APP_ACCESS_KEY;
const cacheTtlMs = 30_000;
const responseCache = new Map<string, CacheEntry>();
const pendingReads = new Map<string, Promise<unknown>>();
const cacheVersions = new Map<string, number>();

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export function clearApiCache(...paths: string[]) {
  if (paths.length === 0) {
    responseCache.clear();
    for (const path of pendingReads.keys()) cacheVersions.set(path, (cacheVersions.get(path) ?? 0) + 1);
    pendingReads.clear();
    return;
  }
  for (const path of paths) {
    responseCache.delete(path);
    cacheVersions.set(path, (cacheVersions.get(path) ?? 0) + 1);
    pendingReads.delete(path);
  }
}

function waitForRead<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request;
  if (signal.aborted) return Promise.reject(new Error("Request cancelled."));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new Error("Request cancelled."));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    request.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function apiRequestOnce<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!apiBaseUrl) {
    throw new Error("Configure EXPO_PUBLIC_API_URL para conectar à API da loja.");
  }
  if (!appAccessKey) {
    throw new Error("Configure EXPO_PUBLIC_APP_ACCESS_KEY para acessar a API da loja.");
  }

  const controller = new AbortController();
  const callerSignal = options.signal;
  const abortFromCaller = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  else callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  const cleanupRequest = () => {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener("abort", abortFromCaller);
  };

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/api${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        "X-App-Key": appAccessKey,
        ...options.headers,
      },
    });
  } catch {
    cleanupRequest();
    if (callerSignal?.aborted) throw new Error("Request cancelled.");
    if (controller.signal.aborted) throw new Error("O servidor demorou para responder. Tente novamente.");
    throw new Error("Não foi possível conectar ao servidor. Verifique a internet e o endereço da API.");
  }

  if (response.status === 204) {
    cleanupRequest();
    return undefined as T;
  }

  let payload: (T & ApiErrorBody) | null = null;
  try {
    payload = (await response.json()) as T & ApiErrorBody;
  } catch {
    cleanupRequest();
    if (callerSignal?.aborted) throw new Error("Request cancelled.");
    if (controller.signal.aborted) throw new Error("O servidor demorou para responder. Tente novamente.");
    if (response.ok) throw new Error("O servidor retornou uma resposta inválida.");
  }
  cleanupRequest();

  if (!response.ok) {
    throw new ApiError(payload?.message ?? "Não foi possível concluir a solicitação.", response.status);
  }
  return payload as T;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const retryableRead = method === "GET";
  const attempts = retryableRead ? 3 : 1;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await apiRequestOnce<T>(path, options);
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted) throw error;
      if (error instanceof ApiError && error.status < 500) throw error;
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("NÃ£o foi possÃ­vel atualizar agora. Tentaremos novamente em instantes.");
}
function categoryForPath(path: string): AgendaCacheCategory | null {
  if (path === "/appointments") return "appointments";
  if (path === "/availability-blocks") return "availability";
  if (path === "/customers") return "customers";
  return null;
}

function cachedRead<T>(path: string, signal?: AbortSignal, forceRefresh = false): Promise<T> {
  const cached = responseCache.get(path);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return waitForRead(Promise.resolve(cached.value as T), signal);
  }
  if (cached && (forceRefresh || cached.expiresAt <= Date.now())) responseCache.delete(path);

  let request = pendingReads.get(path) as Promise<T> | undefined;
  if (!request) {
    const version = cacheVersions.get(path) ?? 0;
    const category = categoryForPath(path);
    const persistentRevision = category ? getAgendaCacheRevision(category) : undefined;
    const newRequest = apiRequest<T>(path)
      .then((value) => {
        if ((cacheVersions.get(path) ?? 0) === version) {
          responseCache.set(path, { value, expiresAt: Date.now() + cacheTtlMs });
        }
        if (category && (value as unknown) instanceof Array) {
          void writeAgendaCache(category, value as unknown[], persistentRevision);
        }
        return value;
      })
      .finally(() => {
        if (pendingReads.get(path) === newRequest) pendingReads.delete(path);
      });
    request = newRequest;
    pendingReads.set(path, newRequest);
  }
  return waitForRead(request, signal);
}

export function listAppointments(_signal?: AbortSignal) {
  return cachedRead<AppointmentRecord[]>("/appointments", _signal);
}

export function refreshAppointments(signal?: AbortSignal) {
  return cachedRead<AppointmentRecord[]>("/appointments", signal, true);
}

export function listCustomers(_signal?: AbortSignal) {
  return cachedRead<CustomerRecord[]>("/customers", _signal);
}

export function refreshCustomers(signal?: AbortSignal) {
  return cachedRead<CustomerRecord[]>("/customers", signal, true);
}

export function listAvailabilityBlocks(_signal?: AbortSignal) {
  return cachedRead<AvailabilityBlockRecord[]>("/availability-blocks", _signal);
}

export function refreshAvailabilityBlocks(signal?: AbortSignal) {
  return cachedRead<AvailabilityBlockRecord[]>("/availability-blocks", signal, true);
}

export function registerPushDevice(input: { expoPushToken: string; platform: "android" | "ios" }) {
  return apiRequest<void>("/notifications/devices", { method: "POST", body: JSON.stringify(input) });
}

export function listAgendaNotifications() {
  return apiRequest<AgendaNotificationRecord[]>("/notifications?limit=100");
}

export function markAgendaNotificationRead(id: string) {
  return apiRequest<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
}

export function markAllAgendaNotificationsRead() {
  return apiRequest<void>("/notifications/read-all", { method: "PATCH" });
}

export function getRealtimeConnectionConfig() {
  if (!apiBaseUrl || !appAccessKey) return null;
  const url = new URL(apiBaseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/api/realtime`;
  url.search = "";
  url.hash = "";
  return { url: url.toString(), appKey: appAccessKey };
}

async function withCacheMutationBarrier<T>(
  categories: AgendaCacheCategory[],
  action: () => Promise<T>,
) {
  categories.forEach(invalidateAgendaCacheRevision);
  try {
    return await action();
  } finally {
    categories.forEach(invalidateAgendaCacheRevision);
  }
}

export async function createCustomer(input: CustomerInput) {
  const customer = await withCacheMutationBarrier(["customers"], () => apiRequest<CustomerRecord>("/customers", { method: "POST", body: JSON.stringify(input) }));
  clearApiCache("/customers", "/pets");
  return customer;
}

export async function updateCustomer(id: string, input: CustomerInput) {
  const customer = await withCacheMutationBarrier(["customers"], () => apiRequest<CustomerRecord>(`/customers/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) }));
  clearApiCache("/customers", "/pets");
  return customer;
}

export async function deleteCustomer(id: string) {
  await withCacheMutationBarrier(["customers", "appointments"], () => apiRequest<void>(`/customers/${encodeURIComponent(id)}`, { method: "DELETE" }));
  clearApiCache("/customers", "/pets", "/appointments");
}

export async function createAvailabilityBlock(input: { date: string; time: string | null; reason: string }) {
  const block = await withCacheMutationBarrier(["availability"], () => apiRequest<AvailabilityBlockRecord>("/availability-blocks", { method: "POST", body: JSON.stringify(input) }));
  clearApiCache("/availability-blocks");
  return block;
}

export async function deleteAvailabilityBlock(id: string) {
  await withCacheMutationBarrier(["availability"], () => apiRequest<void>(`/availability-blocks/${encodeURIComponent(id)}`, { method: "DELETE" }));
  clearApiCache("/availability-blocks");
}

export async function createAppointment(input: AppointmentInput) {
  const appointment = await withCacheMutationBarrier(["appointments", "customers"], () => apiRequest<AppointmentRecord>("/appointments", { method: "POST", body: JSON.stringify(input) }));
  clearApiCache("/appointments", "/customers", "/pets", "/services");
  return appointment;
}

export async function updateAppointment(id: string, input: AppointmentInput) {
  const appointment = await withCacheMutationBarrier(["appointments", "customers"], () => apiRequest<AppointmentRecord>(`/appointments/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) }));
  clearApiCache("/appointments", "/customers", "/pets", "/services");
  return appointment;
}

export async function updateAppointmentStatus(id: string, status: AppointmentStatus) {
  let appointment: AppointmentRecord;
  try {
    appointment = await withCacheMutationBarrier(["appointments"], () => apiRequest<AppointmentRecord>(`/appointments/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }) }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new Error("O servidor da agenda ainda não foi atualizado para salvar a conclusão. Atualize o serviço da API e tente novamente.");
    }
    throw error;
  }
  clearApiCache("/appointments");
  return appointment;
}

export async function rescheduleAppointment(id: string, input: { date: string; time: string }) {
  const appointment = await withCacheMutationBarrier(["appointments"], () => apiRequest<AppointmentRecord>(`/appointments/${encodeURIComponent(id)}/reschedule`, { method: "PATCH", body: JSON.stringify(input) }));
  clearApiCache("/appointments");
  return appointment;
}

export async function deleteAppointment(id: string) {
  await withCacheMutationBarrier(["appointments"], () => apiRequest<void>(`/appointments/${encodeURIComponent(id)}`, { method: "DELETE" }));
  clearApiCache("/appointments");
}
