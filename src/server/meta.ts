import "server-only";

import { decrypt } from "@/lib/crypto";
import { MetaClient } from "@/lib/meta/client";
import { createClient } from "@/lib/supabase/server";

export class MissingCredentialsError extends Error {
  constructor() {
    super("Configure as credenciais da Meta em Configuracoes > Meta antes de continuar.");
    this.name = "MissingCredentialsError";
  }
}

/**
 * Cliente da Graph API ja autenticado com o token da organizacao.
 * O token e decifrado apenas em memoria, no servidor.
 */
export async function getMetaClient(organizationId: string): Promise<{
  client: MetaClient;
  businessId: string;
}> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("meta_credentials")
    .select("business_id, access_token_ciphertext, graph_version")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!data?.access_token_ciphertext) throw new MissingCredentialsError();

  return {
    client: new MetaClient({
      accessToken: decrypt(data.access_token_ciphertext),
      graphVersion: data.graph_version,
    }),
    businessId: data.business_id,
  };
}
