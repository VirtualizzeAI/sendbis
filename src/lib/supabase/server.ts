import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import { serverEnv } from "@/lib/env";

/**
 * Cliente Supabase autenticado como o usuario da sessao.
 * Todas as consultas passam por RLS — e o caminho padrao da aplicacao.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Component nao pode escrever cookie; o middleware ja renova a sessao.
        }
      },
    },
  });
}
