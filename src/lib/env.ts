/**
 * Leitura centralizada das variaveis de ambiente.
 * Falha cedo e com mensagem clara quando algo obrigatorio nao esta configurado.
 */

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === "") {
    throw new Error(
      `Variavel de ambiente ${name} nao configurada. Copie .env.example para .env e preencha.`,
    );
  }
  return value;
}

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

/** So pode ser lido no servidor. */
export const serverEnv = {
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  get supabaseAnonKey() {
    return required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  },
  get supabaseServiceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
  },
  get encryptionKey() {
    return required("ENCRYPTION_KEY", process.env.ENCRYPTION_KEY);
  },
  get appUrl() {
    return process.env.APP_URL?.replace(/\/$/, "") ?? "http://localhost:3000";
  },
  get metaGraphVersion() {
    return process.env.META_GRAPH_VERSION ?? "v22.0";
  },
  get metaWebhookVerifyToken() {
    return process.env.META_WEBHOOK_VERIFY_TOKEN ?? "";
  },
  get defaultCountry() {
    return (process.env.DEFAULT_COUNTRY ?? "BR").toUpperCase();
  },
  get messagesPerSecond() {
    return Number(process.env.MESSAGES_PER_SECOND ?? 10);
  },
  get maxAttempts() {
    return Number(process.env.MAX_ATTEMPTS ?? 3);
  },
  get workerBatchSize() {
    return Number(process.env.WORKER_BATCH_SIZE ?? 50);
  },
  get workerPollIntervalMs() {
    return Number(process.env.WORKER_POLL_INTERVAL_MS ?? 3000);
  },
};
