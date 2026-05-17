const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.VITE_API_BASE_URL ?? "http://localhost:8000/api/v1";
const AUTH_TOKEN_KEY = "farmos.authToken";
const ACTIVE_FARM_KEY = "farmos.activeFarmId";

export function getStoredAuthToken() {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function setStoredAuthToken(token: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearStoredAuthToken() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

export function getStoredActiveFarmId() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACTIVE_FARM_KEY);
}

export function setStoredActiveFarmId(farmId: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACTIVE_FARM_KEY, farmId);
}

export function clearStoredActiveFarmId() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACTIVE_FARM_KEY);
}

export type UserProfile = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: "owner" | "manager" | "viewer";
  is_active: boolean;
  created_at: string;
};

export type FarmRead = {
  id: string;
  name: string;
  location: string | null;
  timezone: string;
  is_active: boolean;
};

export type FarmDirectoryEntry = {
  id: string;
  name: string;
  location: string | null;
  timezone: string;
};

export type FarmMembership = {
  farm: FarmRead;
  role: "owner" | "manager" | "viewer";
  is_default: boolean;
  is_active: boolean;
};

export type AuthSession = {
  access_token: string;
  token_type: "bearer";
  expires_in_minutes: number;
  active_farm_id: string | null;
  user: UserProfile;
  farms: FarmMembership[];
  verification_required?: boolean;
  email_verified?: boolean;
};

export type OverviewKpis = {
  farm_id: string;
  as_of_date: string;
  active_flock_count: number;
  current_bird_count: number;
  feed_stock_kg: string;
  avg_daily_feed_usage_kg: string;
  feed_days_remaining: string | null;
  feed_cost_14d_ksh: string;
  ledger_cost_14d_ksh: string;
  total_cost_14d_ksh: string;
  cost_per_bird_14d_ksh: string | null;
  mortality_rate_pct: string | null;
  average_fcr: string | null;
};

export type StockSummary = {
  feed_batch_id: string;
  batch_code: string;
  phase: "chick" | "growers" | "layers";
  mixed_on: string;
  expiry_date: string;
  is_expired: boolean;
  status: "available" | "depleted" | "discarded";
  stock_kg: string;
  cost_per_kg_ksh: string;
  dcp_pct: string;
  dcp_is_within_target: boolean;
};

export type FeedCostRow = {
  log_date: string;
  feed_batch_id: string;
  flock_batch_id: string;
  qty_kg: string;
  cost_per_kg_ksh: string;
  feed_cost_ksh: string;
};

export type FcrRow = {
  flock_batch_id: string;
  batch_code: string;
  current_count: number;
  fcr: string | null;
};

export type FlockOption = {
  id: string;
  batch_code: string;
  phase: "chick" | "growers" | "layers";
  current_count: number;
  status: "active" | "sold" | "closed";
  start_date: string;
};

export type FeedBatchOption = {
  id: string;
  batch_code: string;
  phase: "chick" | "growers" | "layers";
  stock_kg: string;
  status: "available" | "depleted" | "discarded";
  is_expired: boolean;
  expiry_date: string;
};

export type FeedIngredient = {
  id: string;
  farm_id: string;
  name: string;
  dcp_pct: string;
  default_unit: string;
  role: string | null;
  source_notes: string | null;
  is_active: boolean;
};

export type Observation = {
  id: string;
  farm_id: string;
  flock_batch_id: string | null;
  observed_on: string;
  status: "pending_upload" | "uploaded" | "manual_review" | "analyzed";
  health_status: "unknown" | "healthy" | "watch" | "critical";
  image_object_key: string;
  image_url: string | null;
  content_type: string;
  summary: string | null;
  recommendations: string[] | null;
  confidence_pct: string | null;
  analysis_provider: string | null;
  raw_analysis: Record<string, unknown> | null;
  notes: string | null;
  created_at: string;
};

export type ObservationUpload = {
  observation: Observation;
  upload_url: string;
  object_key: string;
  public_url: string | null;
  expires_in_seconds: number;
  required_headers: Record<string, string>;
};

export type HomemadeFormulaResult = {
  id: string;
  farm_id: string;
  name: string;
  phase: "chick" | "growers" | "layers";
  target_dcp_min: string;
  target_dcp_max: string;
  calculated_dcp_pct: string;
  is_within_target: boolean;
  notes: string | null;
};

export type ImageFeedPlanResult = {
  phase: "chick" | "growers" | "layers";
  target_dcp_min: string;
  target_dcp_max: string;
  dcp_pct: string;
  total_kg: string;
  total_cost_ksh: string;
  is_within_target: boolean;
  notes: string;
  suggestions: Array<{
    ingredient_id: string;
    ingredient_name: string;
    proposed_qty_kg: string;
    dcp_pct: string;
    proposed_unit_cost_ksh: string;
    proposed_line_cost_ksh: string;
  }>;
};

type RequestOptions = {
  method?: string;
  body?: unknown;
};

let refreshInFlight: Promise<string | null> | null = null;

function normalizeErrorDetail(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string } | string;
    if (typeof first === "string") return first;
    if (first && typeof first === "object" && typeof first.msg === "string") return first.msg;
    return `Request failed with ${status}`;
  }
  return `Request failed with ${status}`;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const shouldSkipRefresh = path.startsWith("/auth/login") || path.startsWith("/auth/register") || path.startsWith("/auth/refresh");

  const execute = async (retry: boolean): Promise<T> => {
    const token = getStoredAuthToken();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401 && !retry && !shouldSkipRefresh) {
        if (!refreshInFlight) {
          refreshInFlight = fetch(`${API_BASE_URL}/auth/refresh`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
          })
            .then(async (refreshResponse) => {
              if (!refreshResponse.ok) return null;
              const refreshed = (await refreshResponse.json().catch(() => null)) as
                | { access_token?: string }
                | null;
              if (!refreshed?.access_token) return null;
              setStoredAuthToken(refreshed.access_token);
              return refreshed.access_token;
            })
            .catch(() => null)
            .finally(() => {
              refreshInFlight = null;
            });
        }
        const refreshedToken = await refreshInFlight;
        if (refreshedToken) return execute(true);
        }
        if (response.status === 401) {
          if (shouldSkipRefresh) {
            const payload = await response.json().catch(() => ({}));
            throw new Error(normalizeErrorDetail(payload.detail, response.status));
          }
          clearStoredAuthToken();
          throw new Error("Your session expired. Please log in again.");
        }
      const payload = await response.json().catch(() => ({}));
      throw new Error(normalizeErrorDetail(payload.detail, response.status));
    }

    return response.json() as Promise<T>;
  };

  return execute(false);
}

export async function tryRefreshSession() {
  try {
    const refreshed = await request<{ access_token: string; expires_in_minutes: number }>("/auth/refresh", { method: "POST" });
    setStoredAuthToken(refreshed.access_token);
    return true;
  } catch {
    clearStoredAuthToken();
    return false;
  }
}

export const api = {
  register: (payload: { name: string; email: string; password: string; phone?: string | null }) =>
    request<UserProfile>("/auth/register", { method: "POST", body: payload }),
  login: (payload: { email: string; password: string; farm_id?: string | null }) =>
    request<AuthSession>("/auth/login", { method: "POST", body: payload }),
  refreshSession: () => request<{ access_token: string; token_type: string; expires_in_minutes: number }>("/auth/refresh", { method: "POST" }),
  logout: () => request<{ status: string }>("/auth/logout", { method: "POST" }),
  logoutAll: () => request<{ revoked_sessions: number }>("/auth/logout-all", { method: "POST" }),
  getEmailVerificationStatus: () =>
    request<{ email: string; verification_required: boolean; is_verified: boolean }>("/auth/email/verify/status"),
  requestEmailVerification: (payload: { email: string }) =>
    request<{ email: string; verification_required: boolean; is_verified: boolean }>("/auth/email/verify/request", {
      method: "POST",
      body: payload,
    }),
  confirmEmailVerification: (payload: { token: string }) =>
    request<{ email: string; verification_required: boolean; is_verified: boolean }>("/auth/email/verify/confirm", {
      method: "POST",
      body: payload,
    }),
  me: () => request<UserProfile>("/auth/me"),
  listFarms: () => request<FarmMembership[]>("/farms"),
  listFarmDirectory: () => request<FarmDirectoryEntry[]>("/farms/directory"),
  createFarm: (payload: {
    name: string;
    location?: string | null;
    timezone?: string;
    first_flock_batch_code?: string | null;
    first_flock_count?: number;
    first_flock_phase?: "chick" | "growers" | "layers";
    first_flock_breed?: string;
    first_flock_start_date?: string;
  }) => request<FarmRead>("/farms", { method: "POST", body: payload }),
  joinFarm: (payload: { farm_id: string; role?: "owner" | "manager" | "viewer" }) =>
    request<FarmMembership>("/farms/join", { method: "POST", body: payload }),
  switchFarm: (payload: { farm_id: string }) =>
    request<{ access_token: string; token_type: string; expires_in_minutes: number; active_farm_id: string }>("/farms/switch", {
      method: "POST",
      body: payload,
    }),
  getOverview: (farmId: string) => request<OverviewKpis>(`/kpis/overview?farm_id=${farmId}`),
  getStockSummary: (farmId: string) => request<StockSummary[]>(`/feed/batches/stock-summary?farm_id=${farmId}`),
  getFlocks: (farmId: string) => request<FlockOption[]>(`/flocks?farm_id=${farmId}`),
  getFeedBatchOptions: (farmId: string) => request<FeedBatchOption[]>(`/feed/batches/options?farm_id=${farmId}`),
  getFeedIngredients: (farmId: string) => request<FeedIngredient[]>(`/feed/ingredients?farm_id=${farmId}`),
  getFeedCostReport: (farmId: string) => request<FeedCostRow[]>(`/kpis/reports/feed-cost?farm_id=${farmId}`),
  getFcrReport: (farmId: string) => request<FcrRow[]>(`/kpis/reports/fcr?farm_id=${farmId}`),
  getObservations: (farmId: string) => request<Observation[]>(`/observations?farm_id=${farmId}`),
  createObservationUpload: (payload: unknown) => request<ObservationUpload>("/observations/uploads", { method: "POST", body: payload }),
  markObservationUploaded: (observationId: string) => request<Observation>(`/observations/${observationId}/uploaded`, { method: "PATCH" }),
  analyzeObservation: (observationId: string) => request<Observation>(`/observations/${observationId}/analyze`, { method: "POST" }),
  reviewObservation: (observationId: string, payload: unknown) =>
    request<Observation>(`/observations/${observationId}/review`, { method: "POST", body: payload }),
  calculateFeedBatch: (payload: unknown) => request("/feed/batches/calculate", { method: "POST", body: payload }),
  createFeedBatch: (payload: unknown) => request("/feed/batches", { method: "POST", body: payload }),
  createDailyFeedLog: (payload: unknown) => request("/operations/daily-feed-logs", { method: "POST", body: payload }),
  createBirdWeight: (payload: unknown) => request("/operations/bird-weights", { method: "POST", body: payload }),
  createMortalityEvent: (payload: unknown) => request("/operations/mortality-events", { method: "POST", body: payload }),
  createCostLedger: (payload: unknown) => request("/kpis/cost-ledger", { method: "POST", body: payload }),
  createHomemadeFormula: (payload: unknown) =>
    request<HomemadeFormulaResult>("/feed/planner/formulas", { method: "POST", body: payload }),
  listHomemadeFormulas: (farmId: string) => request<HomemadeFormulaResult[]>(`/feed/planner/formulas?farm_id=${farmId}`),
  createImageFeedPlan: (payload: unknown) =>
    request<ImageFeedPlanResult>("/feed/planner/image-plan", { method: "POST", body: payload }),
  createImageFeedPlanFromObservation: (payload: unknown) =>
    request<ImageFeedPlanResult>("/feed/planner/image-plan-from-observation", { method: "POST", body: payload }),
};
