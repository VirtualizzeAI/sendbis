/** Tipos compartilhados entre a aplicacao web e o worker. */

export type MemberRole = "owner" | "admin" | "member";
export type MemberStatus = "active" | "disabled";

export type TemplateCategory = "MARKETING" | "UTILITY" | "AUTHENTICATION";
export type TemplateStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "PAUSED"
  | "DISABLED"
  | "IN_APPEAL"
  | "DELETED";

export type BroadcastStatus =
  | "draft"
  | "queued"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "canceled";

export type RecipientStatus =
  | "pending"
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

/** Componentes de template no formato da Graph API. Sem midia nesta fase. */
export type TemplateButton =
  | { type: "QUICK_REPLY"; text: string }
  | { type: "URL"; text: string; url: string; example?: string[] }
  | { type: "PHONE_NUMBER"; text: string; phone_number: string };

export type TemplateComponent =
  | { type: "HEADER"; format: "TEXT"; text: string; example?: { header_text?: string[] } }
  | { type: "BODY"; text: string; example?: { body_text?: string[][] } }
  | { type: "FOOTER"; text: string }
  | { type: "BUTTONS"; buttons: TemplateButton[] };

export interface TemplateVariable {
  index: number;
  sample: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
}

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  created_at: string;
  profiles?: Profile | null;
}

export interface Invitation {
  id: string;
  organization_id: string;
  email: string;
  role: MemberRole;
  token: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface WhatsappAccount {
  id: string;
  organization_id: string;
  waba_id: string;
  name: string | null;
  status: string | null;
  currency: string | null;
  timezone_id: string | null;
  synced_at: string;
}

export interface WhatsappChannel {
  id: string;
  organization_id: string;
  whatsapp_account_id: string;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  quality_rating: string | null;
  status: string | null;
  synced_at: string;
}

export interface Template {
  id: string;
  organization_id: string;
  whatsapp_account_id: string;
  meta_template_id: string | null;
  name: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  components: TemplateComponent[];
  variables: TemplateVariable[];
  rejected_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateSnapshot {
  name: string;
  language: string;
  category: TemplateCategory;
  components: TemplateComponent[];
}

/** Origem de cada variavel do template: coluna da planilha ou valor fixo. */
export type VariableSource =
  | { type: "column"; value: string }
  | { type: "static"; value: string };

export interface ColumnMapping {
  phone: string;
  variables: Record<string, VariableSource>;
}

export interface Broadcast {
  id: string;
  organization_id: string;
  name: string;
  template_id: string | null;
  channel_id: string | null;
  created_by: string | null;
  status: BroadcastStatus;
  template_snapshot: TemplateSnapshot | null;
  column_mapping: ColumnMapping | Record<string, never>;
  source_file_name: string | null;
  total_recipients: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface BroadcastRecipient {
  id: number;
  broadcast_id: string;
  organization_id: string;
  phone_e164: string;
  raw_phone: string | null;
  variables: Record<string, string>;
  status: RecipientStatus;
  wamid: string | null;
  error_code: string | null;
  error_message: string | null;
  attempts: number;
  sent_at: string | null;
}

/** Linha devolvida por public.claim_broadcast_batch(). */
export interface ClaimedRecipient {
  recipient_id: number;
  broadcast_id: string;
  organization_id: string;
  phone_e164: string;
  variables: Record<string, string>;
  attempts: number;
  template_snapshot: TemplateSnapshot | null;
  phone_number_id: string;
  access_token_ciphertext: string;
  graph_version: string | null;
}

export interface DashboardStats {
  organization_id: string;
  total_broadcasts: number;
  total_sent: number;
  total_delivered: number;
  total_failed: number;
  total_recipients: number;
}
