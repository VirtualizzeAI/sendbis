"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { ORG_COOKIE } from "@/lib/auth";
import { serverEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export interface ActionState {
  error?: string;
  success?: string;
}

const loginSchema = z.object({
  email: z.string().email("Informe um email valido."),
  password: z.string().min(1, "Informe a senha."),
});

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    return {
      error:
        error.message === "Invalid login credentials"
          ? "Email ou senha incorretos."
          : "Nao foi possivel entrar. Tente novamente.",
    };
  }

  const redirectTo = (formData.get("redirect") as string) || "/dashboard";
  redirect(redirectTo.startsWith("/") ? redirectTo : "/dashboard");
}

const signupSchema = z.object({
  fullName: z.string().min(2, "Informe seu nome."),
  organizationName: z.string().min(2, "Informe o nome da organizacao."),
  email: z.string().email("Informe um email valido."),
  password: z.string().min(8, "A senha precisa de pelo menos 8 caracteres."),
});

/** Cadastro aberto: o usuario vira owner de uma organizacao nova. */
export async function signupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signupSchema.safeParse({
    fullName: formData.get("fullName"),
    organizationName: formData.get("organizationName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // Lido pelo trigger handle_new_user() para criar a organizacao.
      data: {
        full_name: parsed.data.fullName,
        organization_name: parsed.data.organizationName,
      },
      emailRedirectTo: `${serverEnv.appUrl}/login`,
    },
  });

  if (error) {
    return {
      error: error.message.includes("already registered")
        ? "Ja existe uma conta com este email."
        : `Nao foi possivel criar a conta: ${error.message}`,
    };
  }

  // Projeto com confirmacao de email ligada nao devolve sessao.
  if (!data.session) {
    return { success: "Conta criada. Confirme o email para acessar a plataforma." };
  }

  redirect("/dashboard");
}

const inviteSignupSchema = z.object({
  token: z.string().min(1),
  fullName: z.string().min(2, "Informe seu nome."),
  email: z.string().email("Informe um email valido."),
  password: z.string().min(8, "A senha precisa de pelo menos 8 caracteres."),
});

/** Cadastro a partir de um convite: entra direto na organizacao que convidou. */
export async function acceptInviteWithSignupAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = inviteSignupSchema.safeParse({
    token: formData.get("token"),
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName, invitation_token: parsed.data.token },
      emailRedirectTo: `${serverEnv.appUrl}/login`,
    },
  });

  if (error) {
    return { error: `Nao foi possivel criar a conta: ${error.message}` };
  }
  if (!data.session) {
    return { success: "Conta criada. Confirme o email para acessar a plataforma." };
  }

  redirect("/dashboard");
}

/** Aceite de convite por quem ja tem conta e esta logado. */
export async function acceptInviteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  if (!token) return { error: "Convite invalido." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });

  if (error) {
    const messages: Record<string, string> = {
      invitation_invalid: "Este convite nao existe mais ou expirou.",
      invitation_email_mismatch: "Este convite foi enviado para outro email.",
      not_authenticated: "Faca login para aceitar o convite.",
    };
    return { error: messages[error.message] ?? "Nao foi possivel aceitar o convite." };
  }

  if (typeof data === "string") {
    const cookieStore = await cookies();
    cookieStore.set(ORG_COOKIE, data, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  }

  redirect("/dashboard");
}

export async function logoutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function switchOrganizationAction(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (organizationId) {
    const cookieStore = await cookies();
    cookieStore.set(ORG_COOKIE, organizationId, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect("/dashboard");
}
