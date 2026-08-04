"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireRole, requireSession } from "@/lib/auth";
import { encrypt, last4 } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";
import { MetaApiError, MetaClient } from "@/lib/meta/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/lib/types";

export interface ActionState {
  error?: string;
  success?: string;
}

function fail(error: unknown): ActionState {
  if (error instanceof MetaApiError) {
    if (error.isAuthError) {
      return { error: `Token recusado pela Meta: ${error.message}` };
    }
    return { error: `Meta: ${error.message}` };
  }
  return { error: error instanceof Error ? error.message : "Erro inesperado." };
}

/* -------------------------------------------------------------------------- */
/* Aba Meta                                                                    */
/* -------------------------------------------------------------------------- */

const credentialsSchema = z.object({
  businessId: z.string().regex(/^\d+$/, "O ID da Business Manager e apenas numeros."),
  accessToken: z.string().min(20, "Cole o token completo do System User."),
  appSecret: z.string().optional(),
  graphVersion: z.string().regex(/^v\d+\.\d+$/, "Use o formato vXX.Y (ex.: v22.0)."),
});

/**
 * Salva as credenciais da Meta. O token e validado contra a Graph API antes de
 * ser cifrado e gravado — assim o erro aparece na hora, nao no primeiro disparo.
 */
export async function saveMetaCredentialsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await requireRole("admin");
    const supabase = await createClient();

    const existing = await supabase
      .from("meta_credentials")
      .select("access_token_ciphertext, app_secret_ciphertext")
      .eq("organization_id", session.organization.id)
      .maybeSingle();

    const rawToken = String(formData.get("accessToken") ?? "").trim();
    const rawSecret = String(formData.get("appSecret") ?? "").trim();

    // Campo em branco com credencial ja salva = manter o que esta la.
    const keepToken = rawToken === "" && existing.data?.access_token_ciphertext;
    if (keepToken && !formData.get("businessId")) {
      return { error: "Informe o ID da Business Manager." };
    }

    const parsed = credentialsSchema.safeParse({
      businessId: String(formData.get("businessId") ?? "").trim(),
      accessToken: keepToken ? "token-mantido-do-registro-atual" : rawToken,
      appSecret: rawSecret,
      graphVersion: String(formData.get("graphVersion") ?? serverEnv.metaGraphVersion).trim(),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const { businessId, graphVersion } = parsed.data;

    let tokenCiphertext = existing.data?.access_token_ciphertext ?? null;
    let tokenLast4: string | null = null;

    if (!keepToken) {
      // Chamada real a Graph API para provar que o token funciona.
      const probe = new MetaClient({ accessToken: rawToken, graphVersion });
      await probe.getBusiness(businessId);
      tokenCiphertext = encrypt(rawToken);
      tokenLast4 = last4(rawToken);
    }

    const secretCiphertext = rawSecret
      ? encrypt(rawSecret)
      : (existing.data?.app_secret_ciphertext ?? null);

    const { error } = await supabase.from("meta_credentials").upsert(
      {
        organization_id: session.organization.id,
        business_id: businessId,
        access_token_ciphertext: tokenCiphertext!,
        app_secret_ciphertext: secretCiphertext,
        ...(tokenLast4 ? { token_last4: tokenLast4 } : {}),
        graph_version: graphVersion,
        status: "valid",
        status_message: null,
        updated_by: session.user.id,
      },
      { onConflict: "organization_id" },
    );
    if (error) return { error: `Nao foi possivel salvar: ${error.message}` };

    revalidatePath("/configuracoes");
    return { success: "Credenciais validadas e salvas." };
  } catch (error) {
    return fail(error);
  }
}

export async function removeMetaCredentialsAction(): Promise<ActionState> {
  try {
    const session = await requireRole("admin");
    const supabase = await createClient();
    await supabase.from("meta_credentials").delete().eq("organization_id", session.organization.id);
    revalidatePath("/configuracoes");
    return { success: "Credenciais removidas." };
  } catch (error) {
    return fail(error);
  }
}

/* -------------------------------------------------------------------------- */
/* Aba Conexoes                                                                */
/* -------------------------------------------------------------------------- */

/** Importa da Meta as WABAs da BM e os numeros conectados a cada uma. */
export async function syncConnectionsAction(): Promise<ActionState> {
  try {
    const session = await requireRole("admin");
    const supabase = await createClient();

    const { getMetaClient } = await import("@/server/meta");
    const { client, businessId } = await getMetaClient(session.organization.id);

    const wabas = await client.listWabas(businessId);
    if (wabas.length === 0) {
      return {
        error:
          "Nenhuma conta WhatsApp encontrada nesta Business Manager. Verifique se o System User tem acesso as WABAs.",
      };
    }

    let channelCount = 0;

    for (const waba of wabas) {
      const { data: account, error: accountError } = await supabase
        .from("whatsapp_accounts")
        .upsert(
          {
            organization_id: session.organization.id,
            waba_id: waba.id,
            name: waba.name ?? null,
            status: waba.account_review_status ?? null,
            currency: waba.currency ?? null,
            timezone_id: waba.timezone_id ?? null,
            message_template_namespace: waba.message_template_namespace ?? null,
            synced_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,waba_id" },
        )
        .select("id")
        .single();

      if (accountError || !account) continue;

      const numbers = await client.listPhoneNumbers(waba.id);
      channelCount += numbers.length;

      for (const number of numbers) {
        await supabase.from("whatsapp_channels").upsert(
          {
            organization_id: session.organization.id,
            whatsapp_account_id: account.id,
            phone_number_id: number.id,
            display_phone_number: number.display_phone_number ?? null,
            verified_name: number.verified_name ?? null,
            quality_rating: number.quality_rating ?? null,
            status: number.code_verification_status ?? null,
            synced_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,phone_number_id" },
        );
      }
    }

    await supabase
      .from("meta_credentials")
      .update({ last_synced_at: new Date().toISOString(), status: "valid" })
      .eq("organization_id", session.organization.id);

    revalidatePath("/configuracoes");
    revalidatePath("/disparos");
    return {
      success: `${wabas.length} conta(s) e ${channelCount} numero(s) sincronizados.`,
    };
  } catch (error) {
    return fail(error);
  }
}

/* -------------------------------------------------------------------------- */
/* Aba Equipe                                                                  */
/* -------------------------------------------------------------------------- */

const inviteSchema = z.object({
  email: z.string().email("Informe um email valido."),
  role: z.enum(["admin", "member"]),
});

export async function inviteMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await requireRole("admin");
    const parsed = inviteSchema.safeParse({
      email: String(formData.get("email") ?? "").trim().toLowerCase(),
      role: formData.get("role"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const supabase = await createClient();

    // Ja e membro? Evita convite que nunca seria util.
    const admin = createAdminClient();
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", parsed.data.email)
      .maybeSingle();

    if (existingProfile) {
      const { data: membership } = await supabase
        .from("organization_members")
        .select("id, status")
        .eq("organization_id", session.organization.id)
        .eq("user_id", existingProfile.id)
        .maybeSingle();

      if (membership?.status === "active") {
        return { error: "Esta pessoa ja faz parte da equipe." };
      }
    }

    // Reenviar convite gera um link novo: apaga o pendente antes de inserir.
    await supabase
      .from("invitations")
      .delete()
      .eq("organization_id", session.organization.id)
      .ilike("email", parsed.data.email)
      .is("accepted_at", null);

    const { data, error } = await supabase
      .from("invitations")
      .insert({
        organization_id: session.organization.id,
        email: parsed.data.email,
        role: parsed.data.role,
        invited_by: session.user.id,
        expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      })
      .select("token")
      .single();

    if (error || !data) {
      return { error: `Nao foi possivel criar o convite: ${error?.message ?? "erro desconhecido"}` };
    }

    revalidatePath("/configuracoes");
    return {
      success: `Convite criado. Envie este link: ${serverEnv.appUrl}/convite/${data.token}`,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function revokeInvitationAction(formData: FormData): Promise<void> {
  const session = await requireRole("admin");
  const supabase = await createClient();
  await supabase
    .from("invitations")
    .delete()
    .eq("id", String(formData.get("invitationId")))
    .eq("organization_id", session.organization.id);
  revalidatePath("/configuracoes");
}

/** Ativa ou desativa o acesso de um membro sem apagar o historico dele. */
export async function toggleMemberStatusAction(formData: FormData): Promise<void> {
  const session = await requireRole("admin");
  const supabase = await createClient();
  const memberId = String(formData.get("memberId"));
  const nextStatus = String(formData.get("status")) === "active" ? "active" : "disabled";

  await supabase
    .from("organization_members")
    .update({ status: nextStatus })
    .eq("id", memberId)
    .eq("organization_id", session.organization.id);

  revalidatePath("/configuracoes");
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const session = await requireRole("admin");
  const supabase = await createClient();
  await supabase
    .from("organization_members")
    .delete()
    .eq("id", String(formData.get("memberId")))
    .eq("organization_id", session.organization.id);
  revalidatePath("/configuracoes");
}

export async function changeMemberRoleAction(formData: FormData): Promise<void> {
  const session = await requireRole("owner");
  const supabase = await createClient();
  const role = String(formData.get("role")) as MemberRole;
  if (!["owner", "admin", "member"].includes(role)) return;

  await supabase
    .from("organization_members")
    .update({ role })
    .eq("id", String(formData.get("memberId")))
    .eq("organization_id", session.organization.id);
  revalidatePath("/configuracoes");
}

/* -------------------------------------------------------------------------- */
/* Aba Perfil                                                                  */
/* -------------------------------------------------------------------------- */

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await requireSession();
    const supabase = await createClient();

    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim().toLowerCase();

    if (fullName.length < 2) return { error: "Informe seu nome." };
    if (!z.string().email().safeParse(email).success) return { error: "Informe um email valido." };

    const emailChanged = email !== (session.user.email ?? "").toLowerCase();
    const { error: authError } = await supabase.auth.updateUser({
      data: { full_name: fullName },
      ...(emailChanged ? { email } : {}),
    });
    if (authError) return { error: `Nao foi possivel atualizar: ${authError.message}` };

    await supabase
      .from("profiles")
      .update({ full_name: fullName, ...(emailChanged ? {} : { email }) })
      .eq("id", session.user.id);

    revalidatePath("/configuracoes");
    return {
      success: emailChanged
        ? "Nome atualizado. Confirme o novo email pela mensagem que enviamos."
        : "Perfil atualizado.",
    };
  } catch (error) {
    return fail(error);
  }
}

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireSession();
    const password = String(formData.get("password") ?? "");
    const confirmation = String(formData.get("passwordConfirmation") ?? "");

    if (password.length < 8) return { error: "A senha precisa de pelo menos 8 caracteres." };
    if (password !== confirmation) return { error: "As senhas nao conferem." };

    const supabase = await createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { error: `Nao foi possivel trocar a senha: ${error.message}` };

    return { success: "Senha alterada." };
  } catch (error) {
    return fail(error);
  }
}
