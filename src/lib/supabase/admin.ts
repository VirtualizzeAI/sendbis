import { createClient } from "@supabase/supabase-js";

import { serverEnv } from "@/lib/env";

/**
 * Cliente com a service role: ignora RLS.
 *
 * Use apenas quando nao houver sessao de usuario para carregar a autorizacao
 * (worker de envio, webhook da Meta, convites por email). Em qualquer outro
 * caminho prefira `@/lib/supabase/server`, que aplica RLS.
 */
export function createAdminClient() {
  return createClient(serverEnv.supabaseUrl, serverEnv.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
