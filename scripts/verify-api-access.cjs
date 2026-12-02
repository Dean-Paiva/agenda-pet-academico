const apiOrigin = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const appAccessKey = process.env.EXPO_PUBLIC_APP_ACCESS_KEY;

async function probe(endpoint, key) {
  const startedAt = Date.now();
  const headers = { Accept: "application/json" };
  if (key) headers["X-App-Key"] = key;

  try {
    const response = await fetch(`${apiOrigin}${endpoint}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
    let responseBody = null;
    let recordCount = null;
    try {
      responseBody = await response.json();
      if (Array.isArray(responseBody)) recordCount = responseBody.length;
    } catch {
      // Response shape is reported without logging any body contents.
    }
    const normalizedMessage = typeof responseBody?.message === "string"
      ? responseBody.message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      : "";
    const authErrorType = normalizedMessage.includes("acesso nao autorizado")
      ? "app_key_middleware"
      : normalizedMessage.includes("autenticacao") || normalizedMessage.includes("sessao")
        ? "legacy_session_auth"
        : "other_or_no_message";
    console.log(JSON.stringify({
      endpoint,
      status: response.status,
      durationMs: Date.now() - startedAt,
      recordCount,
      authErrorType: response.status === 401 ? authErrorType : undefined,
    }));
    return response.status;
  } catch (error) {
    console.log(JSON.stringify({
      endpoint,
      category: "connection",
      durationMs: Date.now() - startedAt,
      errorType: error instanceof Error ? error.name : "UnknownError",
    }));
    return 0;
  }
}

async function main() {
  if (!apiOrigin) {
    console.error(JSON.stringify({
      event: "api_environment_check",
      apiUrlConfigured: false,
      error: "Set EXPO_PUBLIC_API_URL to the intended academic API before running this check.",
    }));
    process.exitCode = 2;
    return;
  }

  let parsedApiUrl;
  try {
    parsedApiUrl = new URL(apiOrigin);
  } catch {
    parsedApiUrl = null;
  }
  if (!parsedApiUrl || !["http:", "https:"].includes(parsedApiUrl.protocol) || parsedApiUrl.username || parsedApiUrl.password) {
    console.error(JSON.stringify({
      event: "api_environment_check",
      apiUrlConfigured: true,
      error: "EXPO_PUBLIC_API_URL must be a valid HTTP(S) URL without embedded credentials.",
    }));
    process.exitCode = 2;
    return;
  }

  console.log(JSON.stringify({
    event: "eas_environment_check",
    appAccessKeyConfigured: Boolean(appAccessKey),
  }));

  await probe("/health");
  await probe("/api/appointments");
  await probe("/api/appointments", "invalid-diagnostic-key");
  if (!appAccessKey) {
    process.exitCode = 2;
    return;
  }

  const protectedEndpoints = [
    "/api/appointments",
    "/api/availability-blocks",
    "/api/customers",
    "/api/pets",
    "/api/services",
  ];
  const statuses = await Promise.all(
    protectedEndpoints.map((endpoint) => probe(endpoint, appAccessKey)),
  );
  if (statuses.some((status) => status < 200 || status >= 300)) {
    process.exitCode = 1;
  }
}

void main();
