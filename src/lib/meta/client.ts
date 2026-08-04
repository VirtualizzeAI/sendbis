import { serverEnv } from "@/lib/env";
import type { TemplateCategory, TemplateComponent, TemplateStatus } from "@/lib/types";

const GRAPH_BASE = "https://graph.facebook.com";

export interface MetaErrorPayload {
  message: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  error_data?: { details?: string };
  fbtrace_id?: string;
}

export class MetaApiError extends Error {
  readonly code: number | undefined;
  readonly subcode: number | undefined;
  readonly httpStatus: number;
  readonly details: string | undefined;

  constructor(httpStatus: number, payload?: MetaErrorPayload) {
    super(payload?.error_data?.details || payload?.message || `Erro HTTP ${httpStatus} na Graph API`);
    this.name = "MetaApiError";
    this.httpStatus = httpStatus;
    this.code = payload?.code;
    this.subcode = payload?.error_subcode;
    this.details = payload?.error_data?.details;
  }

  /**
   * Falhas transitorias: vale reenfileirar o destinatario.
   * 4  / 80007 / 130429 -> limites de taxa
   * 131056             -> pair rate limit (mesmo par remetente/destinatario)
   * 1  / 2   / 500+    -> instabilidade do lado da Meta
   */
  get retryable(): boolean {
    if (this.httpStatus >= 500) return true;
    if (this.httpStatus === 429) return true;
    return [1, 2, 4, 80007, 130429, 131056, 131000, 131048].includes(this.code ?? -1);
  }

  /** Token invalido/expirado: adianta avisar o admin em vez de retentar. */
  get isAuthError(): boolean {
    return this.httpStatus === 401 || [190, 102, 10, 200, 3].includes(this.code ?? -1);
  }
}

export interface MetaClientOptions {
  accessToken: string;
  graphVersion?: string;
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  searchParams?: Record<string, string | number | undefined>;
  body?: unknown;
}

export class MetaClient {
  private readonly accessToken: string;
  private readonly version: string;

  constructor({ accessToken, graphVersion }: MetaClientOptions) {
    this.accessToken = accessToken;
    this.version = graphVersion || serverEnv.metaGraphVersion;
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = new URL(`${GRAPH_BASE}/${this.version}/${path.replace(/^\//, "")}`);
    for (const [key, value] of Object.entries(options.searchParams ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });

    const text = await response.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};

    if (!response.ok) {
      throw new MetaApiError(response.status, json.error as MetaErrorPayload | undefined);
    }
    return json as T;
  }

  /** Percorre todas as paginas de um endpoint de listagem. */
  private async paginate<T>(path: string, searchParams: Record<string, string | number | undefined>): Promise<T[]> {
    const items: T[] = [];
    let after: string | undefined;

    do {
      const page = await this.request<{ data: T[]; paging?: { cursors?: { after?: string }; next?: string } }>(
        path,
        { searchParams: { ...searchParams, limit: 100, after } },
      );
      items.push(...(page.data ?? []));
      after = page.paging?.next ? page.paging?.cursors?.after : undefined;
    } while (after && items.length < 1000);

    return items;
  }

  /** Valida o token e devolve o nome da Business Manager. */
  async getBusiness(businessId: string) {
    return this.request<{ id: string; name?: string }>(businessId, {
      searchParams: { fields: "id,name" },
    });
  }

  async listWabas(businessId: string) {
    return this.paginate<{
      id: string;
      name?: string;
      account_review_status?: string;
      currency?: string;
      timezone_id?: string;
      message_template_namespace?: string;
    }>(`${businessId}/owned_whatsapp_business_accounts`, {
      fields: "id,name,account_review_status,currency,timezone_id,message_template_namespace",
    });
  }

  async listPhoneNumbers(wabaId: string) {
    return this.paginate<{
      id: string;
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
      code_verification_status?: string;
      platform_type?: string;
    }>(`${wabaId}/phone_numbers`, {
      fields: "id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type",
    });
  }

  async listTemplates(wabaId: string) {
    return this.paginate<{
      id: string;
      name: string;
      language: string;
      status: TemplateStatus;
      category: TemplateCategory;
      components: TemplateComponent[];
      rejected_reason?: string;
    }>(`${wabaId}/message_templates`, {
      fields: "id,name,language,status,category,components,rejected_reason",
    });
  }

  async createTemplate(
    wabaId: string,
    payload: {
      name: string;
      language: string;
      category: TemplateCategory;
      components: TemplateComponent[];
    },
  ) {
    return this.request<{ id: string; status: TemplateStatus; category: TemplateCategory }>(
      `${wabaId}/message_templates`,
      { method: "POST", body: payload },
    );
  }

  /** A Meta so permite editar componentes (e categoria) de templates ja criados. */
  async updateTemplate(
    metaTemplateId: string,
    payload: { category?: TemplateCategory; components?: TemplateComponent[] },
  ) {
    return this.request<{ success: boolean }>(metaTemplateId, { method: "POST", body: payload });
  }

  async deleteTemplate(wabaId: string, name: string, metaTemplateId?: string | null) {
    return this.request<{ success: boolean }>(`${wabaId}/message_templates`, {
      method: "DELETE",
      searchParams: { name, ...(metaTemplateId ? { hsm_id: metaTemplateId } : {}) },
    });
  }

  /** Envia uma mensagem de template e devolve o wamid. */
  async sendTemplateMessage(params: {
    phoneNumberId: string;
    to: string;
    templateName: string;
    language: string;
    components?: Array<Record<string, unknown>>;
  }) {
    const response = await this.request<{ messages?: Array<{ id: string }> }>(
      `${params.phoneNumberId}/messages`,
      {
        method: "POST",
        body: {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: params.to,
          type: "template",
          template: {
            name: params.templateName,
            language: { code: params.language },
            ...(params.components?.length ? { components: params.components } : {}),
          },
        },
      },
    );
    return response.messages?.[0]?.id ?? null;
  }
}
