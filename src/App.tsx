"use client";

import {
  Activity,
  AlertTriangle,
  BarChart3,
  Camera,
  ClipboardList,
  ImageUp,
  LineChart,
  PackageCheck,
  RefreshCw,
  Scale,
  Skull,
  Wheat,
} from "lucide-react";
import type { ChangeEvent, ComponentType, FormEvent, ReactNode, SVGProps } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  api,
  clearStoredActiveFarmId,
  clearStoredAuthToken,
  type FcrRow,
  type FarmDirectoryEntry,
  type FarmMembership,
  type FeedBatchOption,
  type FeedIngredient,
  type FeedCostRow,
  type FlockOption,
  type Observation,
  type OverviewKpis,
  type StockSummary,
  type UserProfile,
  getStoredActiveFarmId,
  getStoredAuthToken,
  setStoredActiveFarmId,
  setStoredAuthToken,
  tryRefreshSession,
} from "./lib/api";

type Page = "today" | "record-feed" | "photos" | "farm-data" | "reports";
type LoadState = "idle" | "loading" | "ready" | "error";
type IconType = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

type RecentEvent = {
  id: string;
  date: string;
  title: string;
  detail: string;
  tone: "normal" | "alert";
};

const defaultFarmId = process.env.NEXT_PUBLIC_DEFAULT_FARM_ID ?? process.env.VITE_DEFAULT_FARM_ID ?? "";

const pages: ReadonlyArray<{ id: Page; label: string; icon: IconType }> = [
  { id: "today", label: "Today", icon: Activity },
  { id: "record-feed", label: "Record Feed", icon: Wheat },
  { id: "photos", label: "Photos", icon: Camera },
  { id: "farm-data", label: "Farm Data", icon: ClipboardList },
  { id: "reports", label: "Reports", icon: BarChart3 },
];

const emptyOverview: OverviewKpis = {
  farm_id: "",
  as_of_date: "",
  active_flock_count: 0,
  current_bird_count: 0,
  feed_stock_kg: "0",
  avg_daily_feed_usage_kg: "0",
  feed_days_remaining: null,
  feed_cost_14d_ksh: "0",
  ledger_cost_14d_ksh: "0",
  total_cost_14d_ksh: "0",
  cost_per_bird_14d_ksh: null,
  mortality_rate_pct: null,
  average_fcr: null,
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function fmt(value: string | number | null | undefined, suffix = "") {
  if (value === null || value === undefined || value === "") return "N/A";
  const numeric = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(numeric)) return `${value}${suffix}`;
  return `${numeric.toLocaleString(undefined, { maximumFractionDigits: 2 })}${suffix}`;
}

function shortId(value: string) {
  if (!value) return "not set";
  return value.length > 12 ? `${value.slice(0, 8)}...${value.slice(-4)}` : value;
}

function statusLabel(status: Observation["health_status"]) {
  if (status === "healthy") return "Healthy";
  if (status === "watch") return "Watch";
  if (status === "critical") return "Critical";
  return "Unknown";
}

function statusClass(status: Observation["health_status"]) {
  if (status === "critical") return "badge bad";
  if (status === "watch") return "badge warn";
  return "badge good";
}

function flockLabel(flock: FlockOption) {
  return `${flock.batch_code} | ${flock.phase} | ${flock.current_count} birds`;
}

function feedBatchLabel(batch: FeedBatchOption) {
  const expired = batch.is_expired ? "expired" : "fresh";
  return `${batch.batch_code} | ${batch.phase} | ${fmt(batch.stock_kg, " kg")} | ${expired}`;
}

export function App() {
  const [page, setPage] = useState<Page>("today");
  const [user, setUser] = useState<UserProfile | null>(null);
  const [farmMemberships, setFarmMemberships] = useState<FarmMembership[]>([]);
  const [farmId, setFarmId] = useState(() => getStoredActiveFarmId() ?? defaultFarmId);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [overview, setOverview] = useState<OverviewKpis>(emptyOverview);
  const [stock, setStock] = useState<StockSummary[]>([]);
  const [flocks, setFlocks] = useState<FlockOption[]>([]);
  const [feedBatchOptions, setFeedBatchOptions] = useState<FeedBatchOption[]>([]);
  const [feedCosts, setFeedCosts] = useState<FeedCostRow[]>([]);
  const [fcrRows, setFcrRows] = useState<FcrRow[]>([]);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [message, setMessage] = useState("Sign in to load your farm data.");
  const [farmCreateName, setFarmCreateName] = useState("");
  const [farmCreateLocation, setFarmCreateLocation] = useState("");
  const [farmCreateBatchCode, setFarmCreateBatchCode] = useState("");
  const [farmCreateCount, setFarmCreateCount] = useState("100");
  const [farmCreateNotice, setFarmCreateNotice] = useState("");
  const [farmDirectory, setFarmDirectory] = useState<FarmDirectoryEntry[]>([]);
  const [joinFarmId, setJoinFarmId] = useState("");
  const [joinFarmNotice, setJoinFarmNotice] = useState("");

  function clearDashboardData() {
    setOverview(emptyOverview);
    setStock([]);
    setFlocks([]);
    setFeedBatchOptions([]);
    setFeedCosts([]);
    setFcrRows([]);
    setObservations([]);
  }

  async function refresh(farmIdOverride?: string) {
    const cleanFarmId = (farmIdOverride ?? farmId ?? "").trim();
    if (!cleanFarmId) {
      clearDashboardData();
      setLoadState("idle");
      setMessage("Create or join a farm to start.");
      return;
    }

    setStoredActiveFarmId(cleanFarmId);
    setFarmId(cleanFarmId);
    setLoadState("loading");
    try {
      const [overviewData, stockData, flockData, feedBatchData, feedCostData, fcrData, observationData] = await Promise.all([
        api.getOverview(cleanFarmId),
        api.getStockSummary(cleanFarmId),
        api.getFlocks(cleanFarmId),
        api.getFeedBatchOptions(cleanFarmId),
        api.getFeedCostReport(cleanFarmId),
        api.getFcrReport(cleanFarmId),
        api.getObservations(cleanFarmId),
      ]);
      setOverview(overviewData);
      setStock(stockData);
      setFlocks(flockData);
      setFeedBatchOptions(feedBatchData);
      setFeedCosts(feedCostData);
      setFcrRows(fcrData);
      setObservations(observationData);
      setMessage("Live farm data loaded.");
      setLoadState("ready");
    } catch (error) {
      clearDashboardData();
      setMessage(error instanceof Error ? error.message : "Could not load live data.");
      setLoadState("error");
    }
  }

  async function hydrateAuthenticatedState() {
    let token = getStoredAuthToken();
    if (!token) {
      const refreshed = await tryRefreshSession();
      if (refreshed) token = getStoredAuthToken();
    }
    if (!token) {
      setUser(null);
      setFarmMemberships([]);
      clearDashboardData();
      setFarmId("");
      setLoadState("idle");
      setMessage("Sign in to load your farm data.");
      return;
    }
    try {
      const [userData, farmsData, directoryData] = await Promise.all([
        api.me(),
        api.listFarms(),
        api.listFarmDirectory(),
      ]);
      setUser(userData);
      setFarmMemberships(farmsData);
      setFarmDirectory(directoryData);
      const storedFarmId = getStoredActiveFarmId();
      const availableFarmIds = new Set(farmsData.map((item) => item.farm.id));
      const preferred = storedFarmId && availableFarmIds.has(storedFarmId) ? storedFarmId : farmsData.find((item) => item.is_default)?.farm.id ?? farmsData[0]?.farm.id ?? "";
      setFarmId(preferred);
      if (preferred) {
        await refresh(preferred);
      } else {
        clearDashboardData();
        setLoadState("idle");
        setMessage("No farm connected yet. Create your first farm.");
      }
    } catch (error) {
      clearStoredAuthToken();
      clearStoredActiveFarmId();
      setUser(null);
      setFarmMemberships([]);
      setFarmDirectory([]);
      setFarmId("");
      clearDashboardData();
      setLoadState("idle");
      setMessage(error instanceof Error ? error.message : "Sign in required.");
    }
  }

  useEffect(() => {
    void hydrateAuthenticatedState();
  }, []);

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    setAuthNotice("");
    try {
      if (authMode === "register") {
        await api.register({
          name: authName,
          email: authEmail,
          password: authPassword,
          phone: authPhone || null,
        });
        setAuthMode("login");
        setAuthNotice("Registration complete. Please log in.");
        setAuthPassword("");
        return;
      }

      const session = await api.login({ email: authEmail, password: authPassword });
      const directoryData = await api.listFarmDirectory();
      setStoredAuthToken(session.access_token);
      if (session.active_farm_id) setStoredActiveFarmId(session.active_farm_id);
      setUser(session.user);
      setFarmMemberships(session.farms);
      setFarmDirectory(directoryData);
      const selectedFarmId = session.active_farm_id ?? session.farms[0]?.farm.id ?? "";
      setFarmId(selectedFarmId);
      setAuthPassword("");
      if (session.verification_required) {
        setAuthNotice("Login successful. Verify your email to unlock protected actions.");
      } else {
        setAuthNotice("Login successful.");
      }
      if (selectedFarmId) {
        await refresh(selectedFarmId);
      } else {
        setMessage("No farm connected yet. Create your first farm.");
      }
    } catch (error) {
      setAuthNotice(error instanceof Error ? error.message : "Authentication failed.");
    }
  }

  async function handleSwitchFarm(selectedFarmId: string) {
    if (!selectedFarmId) {
      setFarmId("");
      clearStoredActiveFarmId();
      clearDashboardData();
      setLoadState("idle");
      return;
    }
    try {
      const switched = await api.switchFarm({ farm_id: selectedFarmId });
      setStoredAuthToken(switched.access_token);
      setStoredActiveFarmId(switched.active_farm_id);
      setFarmId(switched.active_farm_id);
      await refresh(switched.active_farm_id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not switch farm.");
    }
  }

  async function createFirstFarm(event: FormEvent) {
    event.preventDefault();
    setFarmCreateNotice("");
    try {
      await api.createFarm({
        name: farmCreateName,
        location: farmCreateLocation || null,
        first_flock_batch_code: farmCreateBatchCode || null,
        first_flock_count: Number(farmCreateCount),
      });
      const farms = await api.listFarms();
      setFarmMemberships(farms);
      const nextFarmId = farms.find((item) => item.is_default)?.farm.id ?? farms[0]?.farm.id ?? "";
      if (nextFarmId) {
        await handleSwitchFarm(nextFarmId);
      }
      setFarmCreateNotice("Farm created successfully.");
      setFarmCreateName("");
      setFarmCreateLocation("");
      setFarmCreateBatchCode("");
      setFarmCreateCount("100");
    } catch (error) {
      setFarmCreateNotice(error instanceof Error ? error.message : "Could not create farm.");
    }
  }

  async function joinExistingFarm(event: FormEvent) {
    event.preventDefault();
    setJoinFarmNotice("");
    if (!joinFarmId) {
      setJoinFarmNotice("Select a farm to join.");
      return;
    }
    try {
      await api.joinFarm({ farm_id: joinFarmId, role: "manager" });
      const [farms, directory] = await Promise.all([api.listFarms(), api.listFarmDirectory()]);
      setFarmMemberships(farms);
      setFarmDirectory(directory);
      await handleSwitchFarm(joinFarmId);
      setJoinFarmNotice("Farm joined successfully.");
    } catch (error) {
      setJoinFarmNotice(error instanceof Error ? error.message : "Could not join farm.");
    }
  }

  function logout() {
    void api.logout().catch(() => undefined);
    clearStoredAuthToken();
    clearStoredActiveFarmId();
    setUser(null);
    setFarmMemberships([]);
    setFarmDirectory([]);
    setFarmId("");
    clearDashboardData();
    setLoadState("idle");
    setMessage("Signed out. Log in to continue.");
  }

  const attentionCount = useMemo(() => {
    let total = 0;
    if (Number(overview.feed_days_remaining ?? "999") < 7) total += 1;
    if (Number(overview.mortality_rate_pct ?? "0") > 5) total += 1;
    total += observations.filter((entry) => entry.health_status === "critical").length;
    return total;
  }, [observations, overview.feed_days_remaining, overview.mortality_rate_pct]);

  const recentEvents = useMemo<RecentEvent[]>(() => {
    const feedEvents = feedCosts.slice(0, 4).map((entry) => ({
      id: `feed-${entry.log_date}-${entry.feed_batch_id}`,
      date: entry.log_date,
      title: "Feed recorded",
      detail: `${fmt(entry.qty_kg, " kg")} used, KSh ${fmt(entry.feed_cost_ksh)} cost.`,
      tone: "normal" as const,
    }));
    const photoEvents = observations.slice(0, 4).map((entry) => ({
      id: `photo-${entry.id}`,
      date: entry.observed_on,
      title: "Photo check",
      detail: `${statusLabel(entry.health_status)} status recorded.`,
      tone: entry.health_status === "critical" ? ("alert" as const) : ("normal" as const),
    }));
    return [...feedEvents, ...photoEvents]
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, 6);
  }, [feedCosts, observations]);

  return (
    <div className="dashboard-shell">
      <header className="masthead">
        <div className="brand-area">
          <div className="brand-stamp">F</div>
          <div>
            <h1>FarmOS</h1>
            <p>Simple daily control for improved kienyeji</p>
          </div>
        </div>
        <div className="farm-area">
          {user ? (
            <>
              <label>
                Active Farm
                <div className="farm-control">
                  <select value={farmId} onChange={(event) => void handleSwitchFarm(event.target.value)} aria-label="Active Farm">
                    {!farmMemberships.length ? <option value="">No farms available</option> : null}
                    {farmMemberships.map((membership) => (
                      <option key={membership.farm.id} value={membership.farm.id}>
                        {membership.farm.name} ({membership.role})
                      </option>
                    ))}
                  </select>
                  <button className="icon-button" onClick={() => void refresh()} title="Refresh data">
                    <RefreshCw size={18} />
                  </button>
                </div>
              </label>
              <div className="farm-user-line">
                <small>{user.name}</small>
                <button className="secondary" onClick={logout} type="button">
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <p className="empty-state">Sign in to access your farms.</p>
          )}
          <StatusPill state={loadState} message={message} />
        </div>
      </header>

      <nav className="top-tabs">
        {pages.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.id}
              className={page === entry.id ? "tab-item active" : "tab-item"}
              onClick={() => setPage(entry.id)}
            >
              <Icon size={17} />
              <span>{entry.label}</span>
            </button>
          );
        })}
      </nav>

      <main className="page-body">
        {!user ? (
          <AuthGate
            mode={authMode}
            onModeChange={setAuthMode}
            name={authName}
            onNameChange={setAuthName}
            email={authEmail}
            onEmailChange={setAuthEmail}
            password={authPassword}
            onPasswordChange={setAuthPassword}
            phone={authPhone}
            onPhoneChange={setAuthPhone}
            notice={authNotice}
            onSubmit={submitAuth}
          />
        ) : !farmMemberships.length ? (
          <NoFarmConfiguredState
            farmCreateName={farmCreateName}
            onFarmCreateName={setFarmCreateName}
            farmCreateLocation={farmCreateLocation}
            onFarmCreateLocation={setFarmCreateLocation}
            farmCreateBatchCode={farmCreateBatchCode}
            onFarmCreateBatchCode={setFarmCreateBatchCode}
            farmCreateCount={farmCreateCount}
            onFarmCreateCount={setFarmCreateCount}
            farmCreateNotice={farmCreateNotice}
            onCreateFirstFarm={createFirstFarm}
            farmDirectory={farmDirectory}
            joinFarmId={joinFarmId}
            onJoinFarmId={setJoinFarmId}
            joinFarmNotice={joinFarmNotice}
            onJoinFarm={joinExistingFarm}
          />
        ) : !farmId.trim() ? (
          <NoFarmSelectedState />
        ) : (
          <>
            {page === "today" && (
              <TodayPage
                overview={overview}
                stock={stock}
                attentionCount={attentionCount}
                recentEvents={recentEvents}
                onNavigate={setPage}
              />
            )}
            {page === "record-feed" && (
              <RecordFeedPage
                farmId={farmId}
                overview={overview}
                stock={stock}
                flocks={flocks}
                feedBatchOptions={feedBatchOptions}
                onDone={refresh}
              />
            )}
            {page === "photos" && <PhotosPage farmId={farmId} observations={observations} flocks={flocks} onDone={refresh} />}
            {page === "farm-data" && (
              <FarmDataPage
                farmId={farmId}
                feedCosts={feedCosts}
                observations={observations}
                flocks={flocks}
                feedBatchOptions={feedBatchOptions}
                onDone={refresh}
              />
            )}
            {page === "reports" && <ReportsPage overview={overview} feedCosts={feedCosts} fcrRows={fcrRows} />}
          </>
        )}
      </main>

      <nav className="mobile-tabs">
        {pages.map((entry) => {
          const Icon = entry.icon;
          return (
            <button key={entry.id} className={page === entry.id ? "active" : ""} onClick={() => setPage(entry.id)}>
              <Icon size={18} />
              <span>{entry.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function AuthGate({
  mode,
  onModeChange,
  name,
  onNameChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  phone,
  onPhoneChange,
  notice,
  onSubmit,
}: {
  mode: "login" | "register";
  onModeChange: (mode: "login" | "register") => void;
  name: string;
  onNameChange: (value: string) => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  phone: string;
  onPhoneChange: (value: string) => void;
  notice: string;
  onSubmit: (event: FormEvent) => Promise<void>;
}) {
  return (
    <section className="view">
      <div className="section-title">
        <h2>Welcome</h2>
        <p>Sign in to manage your farm or create a new account.</p>
      </div>
      <Panel title={mode === "login" ? "Sign in" : "Create account"}>
        <form className="form-panel" onSubmit={(event) => void onSubmit(event)}>
          {mode === "register" ? <SimpleField label="Full name" value={name} onChange={onNameChange} /> : null}
          <SimpleField label="Email" value={email} onChange={onEmailChange} type="email" />
          <SimpleField label="Password" value={password} onChange={onPasswordChange} type="password" />
          {mode === "register" ? <SimpleField label="Phone optional" value={phone} onChange={onPhoneChange} /> : null}
          <button className="primary" type="submit">
            {mode === "login" ? "Sign in" : "Create account"}
          </button>
          <button className="secondary" type="button" onClick={() => onModeChange(mode === "login" ? "register" : "login")}>
            {mode === "login" ? "Need an account? Register" : "Already registered? Sign in"}
          </button>
          {notice ? <p className="form-note">{notice}</p> : null}
        </form>
      </Panel>
    </section>
  );
}

function NoFarmConfiguredState({
  farmCreateName,
  onFarmCreateName,
  farmCreateLocation,
  onFarmCreateLocation,
  farmCreateBatchCode,
  onFarmCreateBatchCode,
  farmCreateCount,
  onFarmCreateCount,
  farmCreateNotice,
  onCreateFirstFarm,
  farmDirectory,
  joinFarmId,
  onJoinFarmId,
  joinFarmNotice,
  onJoinFarm,
}: {
  farmCreateName: string;
  onFarmCreateName: (value: string) => void;
  farmCreateLocation: string;
  onFarmCreateLocation: (value: string) => void;
  farmCreateBatchCode: string;
  onFarmCreateBatchCode: (value: string) => void;
  farmCreateCount: string;
  onFarmCreateCount: (value: string) => void;
  farmCreateNotice: string;
  onCreateFirstFarm: (event: FormEvent) => Promise<void>;
  farmDirectory: FarmDirectoryEntry[];
  joinFarmId: string;
  onJoinFarmId: (value: string) => void;
  joinFarmNotice: string;
  onJoinFarm: (event: FormEvent) => Promise<void>;
}) {
  return (
    <section className="view">
      <div className="section-title">
        <h2>Create Your First Farm</h2>
        <p>Set up one farm workspace. You can add more farms later.</p>
      </div>
      <Panel title="Farm onboarding">
        <div className="split">
          <form className="form-panel" onSubmit={(event) => void onCreateFirstFarm(event)}>
            <SimpleField label="Farm name" value={farmCreateName} onChange={onFarmCreateName} placeholder="Kienyeji Chicks" />
            <SimpleField label="Location optional" value={farmCreateLocation} onChange={onFarmCreateLocation} placeholder="Kiambu" />
            <SimpleField
              label="First flock batch code optional"
              value={farmCreateBatchCode}
              onChange={onFarmCreateBatchCode}
              placeholder="KEN-001"
            />
            <SimpleField label="First flock bird count" value={farmCreateCount} onChange={onFarmCreateCount} type="number" />
            <button className="primary" type="submit">
              Create farm
            </button>
            {farmCreateNotice ? <p className="form-note">{farmCreateNotice}</p> : null}
          </form>
          <form className="form-panel" onSubmit={(event) => void onJoinFarm(event)}>
            <label className="field">
              <span>Select existing farm</span>
              <select value={joinFarmId} onChange={(event) => onJoinFarmId(event.target.value)}>
                <option value="">Choose farm</option>
                {farmDirectory.map((farm) => (
                  <option key={farm.id} value={farm.id}>
                    {farm.name} {farm.location ? `| ${farm.location}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button className="secondary" type="submit">
              Join selected farm
            </button>
            {joinFarmNotice ? <p className="form-note">{joinFarmNotice}</p> : null}
          </form>
        </div>
      </Panel>
    </section>
  );
}

function NoFarmSelectedState() {
  return (
    <section className="view">
      <Panel title="No active farm">
        <p className="empty-state">Select a farm from the Active Farm dropdown to load data.</p>
      </Panel>
    </section>
  );
}

function StatusPill({ state, message }: { state: LoadState; message: string }) {
  return (
    <div className={`status-pill ${state}`}>
      <span />
      <p>{message}</p>
    </div>
  );
}

function TodayPage({
  overview,
  stock,
  attentionCount,
  recentEvents,
  onNavigate,
}: {
  overview: OverviewKpis;
  stock: StockSummary[];
  attentionCount: number;
  recentEvents: RecentEvent[];
  onNavigate: (page: Page) => void;
}) {
  return (
    <section className="view">
      <div className="section-title">
        <h2>Today</h2>
        <p>What needs attention right now.</p>
      </div>

      <div className="signal-board">
        <SignalRow
          icon={PackageCheck}
          label="Feed remaining"
          value={`${fmt(overview.feed_days_remaining)} days`}
          detail={`Current stock ${fmt(overview.feed_stock_kg, " kg")}`}
          tone={Number(overview.feed_days_remaining ?? "0") < 7 ? "warn" : "safe"}
        />
        <SignalRow
          icon={Scale}
          label="Birds alive"
          value={fmt(overview.current_bird_count)}
          detail={`Loss rate ${fmt(overview.mortality_rate_pct, "%")}`}
          tone={Number(overview.mortality_rate_pct ?? "0") > 5 ? "warn" : "neutral"}
        />
        <SignalRow
          icon={LineChart}
          label="Feed efficiency"
          value={fmt(overview.average_fcr)}
          detail="Lower is better. Target around 2.5 or below."
          tone={Number(overview.average_fcr ?? "0") > 2.5 ? "warn" : "safe"}
        />
        <SignalRow
          icon={AlertTriangle}
          label="Needs attention"
          value={fmt(attentionCount)}
          detail={attentionCount > 0 ? "Open issues need action today." : "No critical issues right now."}
          tone={attentionCount > 0 ? "warn" : "safe"}
        />
      </div>

      <Panel title="What do you want to do now?">
        <div className="action-grid">
          <button className="action-btn" onClick={() => onNavigate("record-feed")}>
            <Wheat size={18} />
            Record feed used
          </button>
          <button className="action-btn" onClick={() => onNavigate("photos")}>
            <Camera size={18} />
            Upload chicken photo
          </button>
          <button className="action-btn" onClick={() => onNavigate("farm-data")}>
            <Skull size={18} />
            Add mortality
          </button>
          <button className="action-btn" onClick={() => onNavigate("reports")}>
            <BarChart3 size={18} />
            Check reports
          </button>
        </div>
      </Panel>

      <div className="split">
        <Panel title="Feed stock snapshot">
          <div className="stock-grid">
            {stock.length ? (
              stock.slice(0, 4).map((entry) => (
                <div className="stock-tile" key={entry.feed_batch_id}>
                  <strong>{entry.batch_code}</strong>
                  <p>{entry.phase} mash</p>
                  <span>{fmt(entry.stock_kg, " kg")} available</span>
                </div>
              ))
            ) : (
              <p className="empty-state">No feed stock records yet. Add a feed batch in Farm Data.</p>
            )}
          </div>
        </Panel>
        <Panel title="Recent activity">
          <div className="timeline">
            {recentEvents.length ? (
              recentEvents.map((event) => (
                <article className={event.tone === "alert" ? "timeline-item alert" : "timeline-item"} key={event.id}>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                  <small>{event.date}</small>
                </article>
              ))
            ) : (
              <p className="empty-state">No activity yet. Start by recording feed or uploading a photo.</p>
            )}
          </div>
        </Panel>
      </div>
    </section>
  );
}

function RecordFeedPage({
  farmId,
  overview,
  stock,
  flocks,
  feedBatchOptions,
  onDone,
}: {
  farmId: string;
  overview: OverviewKpis;
  stock: StockSummary[];
  flocks: FlockOption[];
  feedBatchOptions: FeedBatchOption[];
  onDone: () => Promise<void>;
}) {
  const [logDate, setLogDate] = useState(today());
  const [flockBatchId, setFlockBatchId] = useState("");
  const [feedBatchId, setFeedBatchId] = useState("");
  const [qtyKg, setQtyKg] = useState("3.5");
  const [birdCount, setBirdCount] = useState("50");
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setNotice("Set a farm ID before recording feed.");
      return;
    }

    try {
      await api.createDailyFeedLog({
        farm_id: farmId,
        log_date: logDate,
        flock_batch_id: flockBatchId,
        feed_batch_id: feedBatchId,
        qty_kg: qtyKg,
        bird_count: birdCount,
        notes: notes || null,
      });
      await onDone();
      setNotice(`Saved. ${fmt(qtyKg, " kg")} feed recorded. Estimated feed left: ${fmt(overview.feed_days_remaining)} days.`);
      setNotes("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not record feed.");
    }
  }

  return (
    <section className="view">
      <div className="section-title">
        <h2>Record Feed</h2>
        <p>Simple daily entry form for the feed you used today.</p>
      </div>

      <div className="split">
        <form className="panel form-panel" onSubmit={submit}>
          <p className="helper-text">Use your saved flock and feed references from Farm Data. Technical IDs are optional details.</p>
          <SimpleField label="Date" value={logDate} onChange={setLogDate} type="date" />
          <SelectField
            label="Flock"
            value={flockBatchId}
            onChange={setFlockBatchId}
            placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
            helper={flocks.length ? "Choose the flock you fed today." : "Add a flock in Farm Data to use the selector."}
            options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
          />
          <SelectField
            label="Feed batch"
            value={feedBatchId}
            onChange={setFeedBatchId}
            placeholder={feedBatchOptions.length ? "Choose a feed batch" : "No feed batches found"}
            helper={
              feedBatchOptions.length
                ? "Choose the feed batch you used."
                : "Add a feed batch in Farm Data to use the selector."
            }
            options={feedBatchOptions.map((batch) => ({ value: batch.id, label: feedBatchLabel(batch) }))}
          />
          <SimpleField label="Feed used (kg)" value={qtyKg} onChange={setQtyKg} type="number" />
          <SimpleField label="Birds fed" value={birdCount} onChange={setBirdCount} type="number" />
          <SimpleField label="Notes optional" value={notes} onChange={setNotes} placeholder="Any extra note for today's feed record" />
          <button className="primary" type="submit">
            <Wheat size={17} />
            Save feed record
          </button>
          {notice && <p className="form-note">{notice}</p>}
        </form>

        <Panel title="Current feed stock">
          <div className="stock-grid">
            {stock.length ? (
              stock.map((entry) => (
                <div className="stock-tile" key={entry.feed_batch_id}>
                  <strong>{entry.batch_code}</strong>
                  <p>{entry.phase} mash</p>
                  <span>{fmt(entry.stock_kg, " kg")} left</span>
                  <small>Expires {entry.expiry_date}</small>
                </div>
              ))
            ) : (
              <p className="empty-state">No feed batches yet. Add feed batches in Farm Data before recording feed.</p>
            )}
          </div>
        </Panel>
      </div>

      <details className="advanced-block">
        <summary>Advanced internal references</summary>
        <p>Use these only if you need to paste raw IDs instead of selecting from the dropdowns.</p>
        <div className="record-grid single-column">
          <SimpleField label="Flock ID fallback" value={flockBatchId} onChange={setFlockBatchId} placeholder="Paste flock ID" />
          <SimpleField label="Feed batch ID fallback" value={feedBatchId} onChange={setFeedBatchId} placeholder="Paste feed batch ID" />
        </div>
      </details>
    </section>
  );
}

function PhotosPage({
  farmId,
  observations,
  flocks,
  onDone,
}: {
  farmId: string;
  observations: Observation[];
  flocks: FlockOption[];
  onDone: () => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [flockBatchId, setFlockBatchId] = useState("");
  const [observedOn, setObservedOn] = useState(today());
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState("");

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setNotice("Set a farm ID before uploading photos.");
      return;
    }
    if (!file) {
      setNotice("Choose a JPEG, PNG, or WebP photo.");
      return;
    }

    try {
      const upload = await api.createObservationUpload({
        farm_id: farmId,
        flock_batch_id: flockBatchId || null,
        observed_on: observedOn,
        content_type: file.type,
        file_size_bytes: file.size,
        file_name: file.name,
      });
      const uploadResponse = await fetch(upload.upload_url, {
        method: "PUT",
        headers: upload.required_headers,
        body: file,
      });
      if (!uploadResponse.ok) {
        throw new Error(`R2 upload failed with ${uploadResponse.status}`);
      }
      await api.markObservationUploaded(upload.observation.id);
      if (notes.trim()) {
        await api.reviewObservation(upload.observation.id, {
          health_status: "watch",
          summary: "Manual note added after upload.",
          recommendations: [],
          notes,
        });
      }
      await onDone();
      setNotice("Photo uploaded and timeline updated.");
      setFile(null);
      setNotes("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Photo upload failed.");
    }
  }

  async function analyze(observationId: string) {
    try {
      await api.analyzeObservation(observationId);
      await onDone();
      setNotice("Photo sent for analysis.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not analyze this photo.");
    }
  }

  async function markCritical(observationId: string) {
    try {
      await api.reviewObservation(observationId, {
        health_status: "critical",
        summary: "Marked critical after manual review.",
        recommendations: ["Inspect flock now.", "Separate weak birds and monitor water/feed intake."],
      });
      await onDone();
      setNotice("Critical status saved and alert triggered.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save critical review.");
    }
  }

  return (
    <section className="view">
      <div className="section-title">
        <h2>Photos</h2>
        <p>Upload flock photos, review health signals, and track recommendations.</p>
      </div>

      <div className="split">
        <form className="panel form-panel" onSubmit={submit}>
          <SimpleField label="Observed on" value={observedOn} onChange={setObservedOn} type="date" />
          <SelectField
            label="Flock"
            value={flockBatchId}
            onChange={setFlockBatchId}
            placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
            helper={flocks.length ? "Optional. Choose the flock in the photo." : "Add a flock in Farm Data if you want to link the photo."}
            allowBlank
            options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
          />
          <label className="field">
            <span>Chicken photo</span>
            <input accept="image/jpeg,image/png,image/webp" onChange={selectFile} type="file" />
          </label>
          <SimpleField label="Concern note optional" value={notes} onChange={setNotes} placeholder="What looks unusual?" />
          <button className="primary" type="submit">
            <ImageUp size={17} />
            Upload photo
          </button>
          {notice && <p className="form-note">{notice}</p>}
        </form>

        <Panel title="How to take useful photos">
          <div className="note-list">
            <p>Use daylight and keep the bird body fully visible.</p>
            <p>Capture posture, feathers, eyes, and legs in one frame if possible.</p>
            <p>Use one clear photo per concern instead of many blurry photos.</p>
          </div>
        </Panel>
      </div>

      <Panel title="Recent photo checks">
        <div className="observation-list">
          {observations.length ? (
            observations.map((entry) => (
              <article className="observation-card" key={entry.id}>
                <div className="observation-thumb">{entry.image_url ? <img alt="" src={entry.image_url} /> : <Camera size={24} />}</div>
                <div>
                  <div className="observation-head">
                    <strong>{entry.observed_on}</strong>
                    <span className={statusClass(entry.health_status)}>{statusLabel(entry.health_status)}</span>
                  </div>
                  <p>{entry.summary ?? "Photo uploaded. Waiting for review or analysis."}</p>
                  <small>Analysis status: {entry.status}</small>
                  {entry.recommendations?.length ? (
                    <ul className="recommendations">
                      {entry.recommendations.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="actions">
                    <button className="secondary" onClick={() => analyze(entry.id)}>
                      <LineChart size={16} />
                      Analyze
                    </button>
                    <button className="secondary danger" onClick={() => markCritical(entry.id)}>
                      <AlertTriangle size={16} />
                      Mark critical
                    </button>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <p className="empty-state">No photos uploaded yet. Upload your first photo to start analysis.</p>
          )}
        </div>
      </Panel>
    </section>
  );
}

function FarmDataPage({
  farmId,
  feedCosts,
  observations,
  flocks,
  feedBatchOptions,
  onDone,
}: {
  farmId: string;
  feedCosts: FeedCostRow[];
  observations: Observation[];
  flocks: FlockOption[];
  feedBatchOptions: FeedBatchOption[];
  onDone: () => Promise<void>;
}) {
  const [feedDate, setFeedDate] = useState(today());
  const [feedFlockId, setFeedFlockId] = useState("");
  const [feedBatchId, setFeedBatchId] = useState("");
  const [feedQty, setFeedQty] = useState("3.5");
  const [feedBirdCount, setFeedBirdCount] = useState("50");
  const [feedNotice, setFeedNotice] = useState("");

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoDate, setPhotoDate] = useState(today());
  const [photoFlockId, setPhotoFlockId] = useState("");
  const [photoNotes, setPhotoNotes] = useState("");
  const [photoNotice, setPhotoNotice] = useState("");

  const [weightFlockId, setWeightFlockId] = useState("");
  const [weekNo, setWeekNo] = useState("10");
  const [sampleSize, setSampleSize] = useState("5");
  const [avgWeight, setAvgWeight] = useState("1.8");
  const [weightDate, setWeightDate] = useState(today());
  const [weightNotice, setWeightNotice] = useState("");
  const [recentWeights, setRecentWeights] = useState<Array<{ id: string; date: string; flock: string; avg: string }>>([]);

  const [mortalityFlockId, setMortalityFlockId] = useState("");
  const [mortalityDate, setMortalityDate] = useState(today());
  const [mortalityCount, setMortalityCount] = useState("1");
  const [mortalityCause, setMortalityCause] = useState("");
  const [mortalityNotice, setMortalityNotice] = useState("");
  const [recentMortality, setRecentMortality] = useState<Array<{ id: string; date: string; flock: string; count: string }>>([]);

  const [expenseDate, setExpenseDate] = useState(today());
  const [expenseCategory, setExpenseCategory] = useState("vet");
  const [expenseAmount, setExpenseAmount] = useState("500");
  const [expenseNotes, setExpenseNotes] = useState("");
  const [expenseNotice, setExpenseNotice] = useState("");
  const [recentExpenses, setRecentExpenses] = useState<Array<{ id: string; date: string; category: string; amount: string }>>([]);

  const [ingredients, setIngredients] = useState<FeedIngredient[]>([]);
  const [formulaName, setFormulaName] = useState("");
  const [formulaPhase, setFormulaPhase] = useState<"chick" | "growers" | "layers">("chick");
  const [formulaIngredientA, setFormulaIngredientA] = useState("");
  const [formulaIngredientB, setFormulaIngredientB] = useState("");
  const [formulaIngredientC, setFormulaIngredientC] = useState("");
  const [formulaQtyA, setFormulaQtyA] = useState("70");
  const [formulaQtyB, setFormulaQtyB] = useState("20");
  const [formulaQtyC, setFormulaQtyC] = useState("10");
  const [formulaNotice, setFormulaNotice] = useState("");

  const [imagePlanPhase, setImagePlanPhase] = useState<"chick" | "growers" | "layers">("chick");
  const [imagePlanText, setImagePlanText] = useState("maize germ:70, fish meal:20, soya meal:10");
  const [imagePlanNotice, setImagePlanNotice] = useState("");
  const [imagePlanObservationId, setImagePlanObservationId] = useState("");

  function selectPhotoFile(event: ChangeEvent<HTMLInputElement>) {
    setPhotoFile(event.target.files?.[0] ?? null);
  }

  useEffect(() => {
    if (!farmId) return;
    void (async () => {
      try {
        const ingredientRows = await api.getFeedIngredients(farmId);
        setIngredients(ingredientRows);
        if (!formulaIngredientA && ingredientRows.length) setFormulaIngredientA(ingredientRows[0].id);
        if (!formulaIngredientB && ingredientRows.length > 1) setFormulaIngredientB(ingredientRows[1].id);
        if (!formulaIngredientC && ingredientRows.length > 2) setFormulaIngredientC(ingredientRows[2].id);
      } catch {
        setIngredients([]);
      }
    })();
  }, [farmId]);

  async function submitFeed(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setFeedNotice("Set a farm ID first.");
      return;
    }
    if (!feedFlockId || !feedBatchId) {
      setFeedNotice("Choose a flock and feed batch, or open Advanced and paste the internal IDs.");
      return;
    }
    try {
      await api.createDailyFeedLog({
        farm_id: farmId,
        log_date: feedDate,
        flock_batch_id: feedFlockId,
        feed_batch_id: feedBatchId,
        qty_kg: feedQty,
        bird_count: feedBirdCount,
      });
      await onDone();
      setFeedNotice("Feed log saved.");
    } catch (error) {
      setFeedNotice(error instanceof Error ? error.message : "Could not save feed log.");
    }
  }

  async function submitPhoto(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setPhotoNotice("Set a farm ID first.");
      return;
    }
    if (!photoFile) {
      setPhotoNotice("Choose a JPEG, PNG, or WebP photo.");
      return;
    }
    try {
      const upload = await api.createObservationUpload({
        farm_id: farmId,
        flock_batch_id: photoFlockId || null,
        observed_on: photoDate,
        content_type: photoFile.type,
        file_size_bytes: photoFile.size,
        file_name: photoFile.name,
      });
      const uploadResponse = await fetch(upload.upload_url, {
        method: "PUT",
        headers: upload.required_headers,
        body: photoFile,
      });
      if (!uploadResponse.ok) {
        throw new Error(`R2 upload failed with ${uploadResponse.status}`);
      }
      await api.markObservationUploaded(upload.observation.id);
      if (photoNotes.trim()) {
        await api.reviewObservation(upload.observation.id, {
          health_status: "watch",
          summary: "Manual note added from Farm Data page.",
          recommendations: [],
          notes: photoNotes,
        });
      }
      await onDone();
      setPhotoNotice("Photo uploaded.");
      setPhotoFile(null);
      setPhotoNotes("");
    } catch (error) {
      setPhotoNotice(error instanceof Error ? error.message : "Could not upload photo.");
    }
  }

  async function submitWeight(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setWeightNotice("Set a farm ID first.");
      return;
    }
    if (!weightFlockId) {
      setWeightNotice("Choose a flock, or open Advanced and paste the internal flock ID.");
      return;
    }
    try {
      await api.createBirdWeight({
        farm_id: farmId,
        flock_batch_id: weightFlockId,
        week_no: weekNo,
        sample_size: sampleSize,
        avg_weight_kg: avgWeight,
        recorded_on: weightDate,
      });
      await onDone();
      setWeightNotice("Weight record saved.");
      setRecentWeights((current) =>
        [{ id: `${Date.now()}`, date: weightDate, flock: shortId(weightFlockId), avg: avgWeight }, ...current].slice(0, 5)
      );
    } catch (error) {
      setWeightNotice(error instanceof Error ? error.message : "Could not save weight record.");
    }
  }

  async function submitMortality(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setMortalityNotice("Set a farm ID first.");
      return;
    }
    if (!mortalityFlockId) {
      setMortalityNotice("Choose a flock, or open Advanced and paste the internal flock ID.");
      return;
    }
    try {
      await api.createMortalityEvent({
        farm_id: farmId,
        flock_batch_id: mortalityFlockId,
        event_date: mortalityDate,
        count: mortalityCount,
        cause: mortalityCause || null,
      });
      await onDone();
      setMortalityNotice("Mortality event saved.");
      setRecentMortality((current) =>
        [{ id: `${Date.now()}`, date: mortalityDate, flock: shortId(mortalityFlockId), count: mortalityCount }, ...current].slice(0, 5)
      );
    } catch (error) {
      setMortalityNotice(error instanceof Error ? error.message : "Could not save mortality event.");
    }
  }

  async function submitExpense(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setExpenseNotice("Set a farm ID first.");
      return;
    }
    try {
      await api.createCostLedger({
        farm_id: farmId,
        entry_date: expenseDate,
        category: expenseCategory,
        amount_ksh: expenseAmount,
        notes: expenseNotes || null,
      });
      await onDone();
      setExpenseNotice("Expense saved.");
      setRecentExpenses((current) =>
        [{ id: `${Date.now()}`, date: expenseDate, category: expenseCategory, amount: expenseAmount }, ...current].slice(0, 5)
      );
      setExpenseNotes("");
    } catch (error) {
      setExpenseNotice(error instanceof Error ? error.message : "Could not save expense.");
    }
  }

  async function submitHomemadeFormula(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setFormulaNotice("Set a farm first.");
      return;
    }

    const items = [
      { ingredient_id: formulaIngredientA, qty_kg: formulaQtyA },
      { ingredient_id: formulaIngredientB, qty_kg: formulaQtyB },
      { ingredient_id: formulaIngredientC, qty_kg: formulaQtyC },
    ]
      .filter((item) => item.ingredient_id && Number(item.qty_kg) > 0)
      .map((item) => ({ ingredient_id: item.ingredient_id, qty_kg: item.qty_kg }));

    if (!formulaName.trim()) {
      setFormulaNotice("Add a formula name.");
      return;
    }
    if (!items.length) {
      setFormulaNotice("Add at least one ingredient row.");
      return;
    }

    try {
      const created = await api.createHomemadeFormula({
        farm_id: farmId,
        name: formulaName.trim(),
        phase: formulaPhase,
        items,
      });
      setFormulaNotice(
        `Saved ${created.name}. DCP ${fmt(created.calculated_dcp_pct, "%")} target ${fmt(created.target_dcp_min, "%")} - ${fmt(created.target_dcp_max, "%")}.`
      );
    } catch (error) {
      setFormulaNotice(error instanceof Error ? error.message : "Could not save formula.");
    }
  }

  async function submitImagePlan(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setImagePlanNotice("Set a farm first.");
      return;
    }
    const observed = imagePlanText
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [rawName, rawQty] = part.split(":").map((value) => value.trim());
        return {
          ingredient_name: rawName,
          estimated_qty_kg: rawQty || "0",
          estimated_unit_cost_ksh: "0",
        };
      })
      .filter((item) => item.ingredient_name && Number(item.estimated_qty_kg) > 0);

    if (!observed.length) {
      setImagePlanNotice("Use format: maize germ:70, fish meal:20, soya meal:10");
      return;
    }

    try {
      const result = await api.createImageFeedPlan({
        farm_id: farmId,
        phase: imagePlanPhase,
        observed_ingredients: observed,
        notes: "Estimated from quick farmer input.",
      });
      const status = result.is_within_target ? "within target" : "outside target";
      setImagePlanNotice(
        `Plan DCP ${fmt(result.dcp_pct, "%")} (${status}), total ${fmt(result.total_kg, " kg")}, cost KSh ${fmt(result.total_cost_ksh)}.`
      );
    } catch (error) {
      setImagePlanNotice(error instanceof Error ? error.message : "Could not generate feed plan.");
    }
  }

  async function submitImagePlanFromObservation(event: FormEvent) {
    event.preventDefault();
    if (!farmId) {
      setImagePlanNotice("Set a farm first.");
      return;
    }
    if (!imagePlanObservationId) {
      setImagePlanNotice("Select an observation first.");
      return;
    }

    try {
      const result = await api.createImageFeedPlanFromObservation({
        farm_id: farmId,
        observation_id: imagePlanObservationId,
        phase: imagePlanPhase,
      });
      const status = result.is_within_target ? "within target" : "outside target";
      setImagePlanNotice(`Observation plan DCP ${fmt(result.dcp_pct, "%")} (${status}) for ${fmt(result.total_kg, " kg")}.`);
    } catch (error) {
      setImagePlanNotice(error instanceof Error ? error.message : "Could not generate plan from observation.");
    }
  }

  return (
    <section className="view">
      <div className="section-title">
        <h2>Farm Data</h2>
        <p>One records workspace for daily data entry.</p>
      </div>

      <div className="records-stack">
        <section className="record-block panel">
          <div className="record-header">
            <h3>Feed logs</h3>
            <p>Record daily feed usage and keep stock movement clean.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitFeed}>
              <SimpleField label="Date" value={feedDate} onChange={setFeedDate} type="date" />
              <SelectField
                label="Flock"
                value={feedFlockId}
                onChange={setFeedFlockId}
                placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
                helper={flocks.length ? "Choose the flock that was fed." : "Add a flock in Farm Data to use the selector."}
                options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
              />
              <SelectField
                label="Feed batch"
                value={feedBatchId}
                onChange={setFeedBatchId}
                placeholder={feedBatchOptions.length ? "Choose a feed batch" : "No feed batches found"}
                helper={
                  feedBatchOptions.length
                    ? "Choose the feed batch that was used."
                    : "Add a feed batch in Farm Data to use the selector."
                }
                options={feedBatchOptions.map((batch) => ({ value: batch.id, label: feedBatchLabel(batch) }))}
              />
              <SimpleField label="Feed used kg" value={feedQty} onChange={setFeedQty} type="number" />
              <SimpleField label="Birds fed" value={feedBirdCount} onChange={setFeedBirdCount} type="number" />
              <button className="primary" type="submit">
                <Wheat size={16} />
                Save feed log
              </button>
              {feedNotice && <p className="form-note">{feedNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Recent feed records</h4>
              {feedCosts.length ? (
                <ul className="history-list">
                  {feedCosts.slice(0, 5).map((entry) => (
                    <li key={`${entry.log_date}-${entry.feed_batch_id}`}>
                      <strong>{entry.log_date}</strong>
                      <span>{fmt(entry.qty_kg, " kg")} used</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No feed records yet.</p>
              )}
            </aside>
          </div>
        </section>

        <section className="record-block panel">
          <div className="record-header">
            <h3>Photo upload</h3>
            <p>Upload a clear flock photo and keep the health timeline updated.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitPhoto}>
              <SimpleField label="Observed on" value={photoDate} onChange={setPhotoDate} type="date" />
              <SelectField
                label="Flock"
                value={photoFlockId}
                onChange={setPhotoFlockId}
                placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
                helper={flocks.length ? "Optional. Choose the flock in the photo." : "Add a flock in Farm Data if you want to link the photo."}
                allowBlank
                options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
              />
              <label className="field">
                <span>Chicken photo</span>
                <input accept="image/jpeg,image/png,image/webp" onChange={selectPhotoFile} type="file" />
              </label>
              <SimpleField label="Concern note optional" value={photoNotes} onChange={setPhotoNotes} />
              <button className="primary" type="submit">
                <ImageUp size={16} />
                Upload photo
              </button>
              {photoNotice && <p className="form-note">{photoNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Recent photo checks</h4>
              {observations.length ? (
                <ul className="history-list">
                  {observations.slice(0, 5).map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.observed_on}</strong>
                      <span>{statusLabel(entry.health_status)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No photo checks yet.</p>
              )}
            </aside>
          </div>
        </section>

        <section className="record-block panel">
          <div className="record-header">
            <h3>Weights</h3>
            <p>Capture weekly weight samples for growth tracking.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitWeight}>
              <SelectField
                label="Flock"
                value={weightFlockId}
                onChange={setWeightFlockId}
                placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
                helper={flocks.length ? "Choose the flock you sampled." : "Add a flock in Farm Data to use the selector."}
                options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
              />
              <SimpleField label="Week number" value={weekNo} onChange={setWeekNo} type="number" />
              <SimpleField label="Sample birds" value={sampleSize} onChange={setSampleSize} type="number" />
              <SimpleField label="Average kg" value={avgWeight} onChange={setAvgWeight} type="number" />
              <SimpleField label="Date" value={weightDate} onChange={setWeightDate} type="date" />
              <button className="primary" type="submit">
                <Scale size={16} />
                Save weight
              </button>
              {weightNotice && <p className="form-note">{weightNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Recent weight saves</h4>
              {recentWeights.length ? (
                <ul className="history-list">
                  {recentWeights.map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.date}</strong>
                      <span>
                        {entry.avg} kg for {entry.flock}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No local weight saves in this session.</p>
              )}
            </aside>
          </div>
        </section>

        <section className="record-block panel">
          <div className="record-header">
            <h3>Mortality</h3>
            <p>Capture bird losses with date and cause.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitMortality}>
              <SelectField
                label="Flock"
                value={mortalityFlockId}
                onChange={setMortalityFlockId}
                placeholder={flocks.length ? "Choose a flock" : "No flocks found"}
                helper={flocks.length ? "Choose the flock you are updating." : "Add a flock in Farm Data to use the selector."}
                options={flocks.map((flock) => ({ value: flock.id, label: flockLabel(flock) }))}
              />
              <SimpleField label="Date" value={mortalityDate} onChange={setMortalityDate} type="date" />
              <SimpleField label="Bird count" value={mortalityCount} onChange={setMortalityCount} type="number" />
              <SimpleField label="Cause optional" value={mortalityCause} onChange={setMortalityCause} />
              <button className="primary" type="submit">
                <Skull size={16} />
                Save mortality
              </button>
              {mortalityNotice && <p className="form-note">{mortalityNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Recent mortality saves</h4>
              {recentMortality.length ? (
                <ul className="history-list">
                  {recentMortality.map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.date}</strong>
                      <span>
                        {entry.count} birds in {entry.flock}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No local mortality saves in this session.</p>
              )}
            </aside>
          </div>
        </section>

        <section className="record-block panel">
          <div className="record-header">
            <h3>Expenses</h3>
            <p>Log operational spending quickly by date and category.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitExpense}>
              <SimpleField label="Date" value={expenseDate} onChange={setExpenseDate} type="date" />
              <SimpleField label="Category" value={expenseCategory} onChange={setExpenseCategory} />
              <SimpleField label="Amount KSh" value={expenseAmount} onChange={setExpenseAmount} type="number" />
              <SimpleField label="Notes optional" value={expenseNotes} onChange={setExpenseNotes} />
              <button className="primary" type="submit">
                <BarChart3 size={16} />
                Save expense
              </button>
              {expenseNotice && <p className="form-note">{expenseNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Recent expense saves</h4>
              {recentExpenses.length ? (
                <ul className="history-list">
                  {recentExpenses.map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.date}</strong>
                      <span>
                        {entry.category} - KSh {fmt(entry.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No local expense saves in this session.</p>
              )}
            </aside>
          </div>
        </section>

        <section className="record-block panel">
          <div className="record-header">
            <h3>Homemade feed planner</h3>
            <p>Create simple feed formulas and estimate DCP from photo notes.</p>
          </div>
          <div className="record-grid">
            <form className="form-panel" onSubmit={submitHomemadeFormula}>
              <SimpleField label="Formula name" value={formulaName} onChange={setFormulaName} placeholder="Chick mix week 3" />
              <label className="field">
                <span>Phase</span>
                <select value={formulaPhase} onChange={(event) => setFormulaPhase(event.target.value as "chick" | "growers" | "layers")}>
                  <option value="chick">chick</option>
                  <option value="growers">growers</option>
                  <option value="layers">layers</option>
                </select>
              </label>
              <SelectField
                label="Ingredient A"
                value={formulaIngredientA}
                onChange={setFormulaIngredientA}
                placeholder={ingredients.length ? "Select ingredient" : "No ingredients found"}
                options={ingredients.map((item) => ({ value: item.id, label: `${item.name} (${fmt(item.dcp_pct, "%")} DCP)` }))}
              />
              <SimpleField label="Ingredient A qty kg" value={formulaQtyA} onChange={setFormulaQtyA} type="number" />
              <SelectField
                label="Ingredient B"
                value={formulaIngredientB}
                onChange={setFormulaIngredientB}
                placeholder={ingredients.length ? "Select ingredient" : "No ingredients found"}
                options={ingredients.map((item) => ({ value: item.id, label: `${item.name} (${fmt(item.dcp_pct, "%")} DCP)` }))}
              />
              <SimpleField label="Ingredient B qty kg" value={formulaQtyB} onChange={setFormulaQtyB} type="number" />
              <SelectField
                label="Ingredient C optional"
                value={formulaIngredientC}
                onChange={setFormulaIngredientC}
                placeholder={ingredients.length ? "Select ingredient" : "No ingredients found"}
                allowBlank
                options={ingredients.map((item) => ({ value: item.id, label: `${item.name} (${fmt(item.dcp_pct, "%")} DCP)` }))}
              />
              <SimpleField label="Ingredient C qty kg" value={formulaQtyC} onChange={setFormulaQtyC} type="number" />
              <button className="primary" type="submit">
                Save homemade formula
              </button>
              {formulaNotice && <p className="form-note">{formulaNotice}</p>}
            </form>
            <aside className="record-history">
              <h4>Image feed estimate</h4>
              <form className="form-panel" onSubmit={submitImagePlan}>
                <label className="field">
                  <span>Phase</span>
                  <select
                    value={imagePlanPhase}
                    onChange={(event) => setImagePlanPhase(event.target.value as "chick" | "growers" | "layers")}
                  >
                    <option value="chick">chick</option>
                    <option value="growers">growers</option>
                    <option value="layers">layers</option>
                  </select>
                </label>
                <label className="field">
                  <span>Ingredient hints from photo</span>
                  <input
                    value={imagePlanText}
                    onChange={(event) => setImagePlanText(event.target.value)}
                    placeholder="maize germ:70, fish meal:20, soya meal:10"
                  />
                </label>
                <button className="secondary" type="submit">
                  Analyze feed hint
                </button>
              </form>
              <form className="form-panel" onSubmit={submitImagePlanFromObservation}>
                <label className="field">
                  <span>Or use existing photo observation</span>
                  <select value={imagePlanObservationId} onChange={(event) => setImagePlanObservationId(event.target.value)}>
                    <option value="">Choose observation</option>
                    {observations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.observed_on} | {statusLabel(item.health_status)} | {shortId(item.id)}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="secondary" type="submit">
                  Plan from observation
                </button>
              </form>
              {imagePlanNotice ? <p className="form-note">{imagePlanNotice}</p> : null}
            </aside>
          </div>
        </section>
      </div>

      <details className="advanced-block">
        <summary>Advanced internal references</summary>
        <p>Use these only if you need to paste raw IDs instead of selecting from the dropdowns.</p>
        <div className="records-stack compact-advanced">
          <SimpleField label="Feed log flock ID" value={feedFlockId} onChange={setFeedFlockId} placeholder="Paste flock ID" />
          <SimpleField label="Feed log batch ID" value={feedBatchId} onChange={setFeedBatchId} placeholder="Paste feed batch ID" />
          <SimpleField label="Photo flock ID" value={photoFlockId} onChange={setPhotoFlockId} placeholder="Paste flock ID" />
          <SimpleField label="Weight flock ID" value={weightFlockId} onChange={setWeightFlockId} placeholder="Paste flock ID" />
          <SimpleField label="Mortality flock ID" value={mortalityFlockId} onChange={setMortalityFlockId} placeholder="Paste flock ID" />
        </div>
      </details>
    </section>
  );
}

function ReportsPage({
  overview,
  feedCosts,
  fcrRows,
}: {
  overview: OverviewKpis;
  feedCosts: FeedCostRow[];
  fcrRows: FcrRow[];
}) {
  const feedDays = Number(overview.feed_days_remaining ?? "0");
  const mortalityRate = Number(overview.mortality_rate_pct ?? "0");
  const averageFcr = Number(overview.average_fcr ?? "0");
  const feedCost14d = Number(overview.feed_cost_14d_ksh ?? "0");
  const ledgerCost14d = Number(overview.ledger_cost_14d_ksh ?? "0");
  const totalCost14d = Number(overview.total_cost_14d_ksh ?? "0");
  const feedSharePct = totalCost14d > 0 ? (feedCost14d / totalCost14d) * 100 : 0;

  const comparisonRows = [
    {
      label: "Feed days remaining",
      actual: `${fmt(overview.feed_days_remaining)} days`,
      target: "7 days minimum",
      status: feedDays >= 7 ? "On track" : "Needs action",
      tone: feedDays >= 7 ? ("safe" as const) : ("warn" as const),
    },
    {
      label: "Feed efficiency",
      actual: fmt(overview.average_fcr),
      target: "2.5 or below",
      status: averageFcr <= 2.5 ? "On track" : "Needs action",
      tone: averageFcr <= 2.5 ? ("safe" as const) : ("warn" as const),
    },
    {
      label: "Bird losses",
      actual: `${fmt(overview.mortality_rate_pct, "%")}`,
      target: "5% or below",
      status: mortalityRate <= 5 ? "On track" : "Needs action",
      tone: mortalityRate <= 5 ? ("safe" as const) : ("warn" as const),
    },
  ];

  return (
    <section className="view">
      <div className="section-title">
        <h2>Reports</h2>
        <p>Plain-language view of cost, feed efficiency, and flock status.</p>
      </div>

      <div className="insight-grid">
        <InsightBlock
          icon={BarChart3}
          title="Cost summary"
          body={`Total 14-day farm cost is KSh ${fmt(overview.total_cost_14d_ksh)}. Feed is ${fmt(feedSharePct, "%")} of that spend.`}
          tone="neutral"
        />
        <InsightBlock
          icon={Wheat}
          title="Feed spend split"
          body={`Feed cost is KSh ${fmt(feedCost14d)} and other recorded costs are KSh ${fmt(ledgerCost14d)}.`}
          tone="neutral"
        />
        <InsightBlock
          icon={Activity}
          title="Efficiency summary"
          body={`Feed efficiency is ${fmt(overview.average_fcr)}. ${averageFcr <= 2.5 ? "Performance is within target." : "Efficiency is above target and needs review."}`}
          tone={averageFcr <= 2.5 ? "safe" : "warn"}
        />
        <InsightBlock
          icon={Skull}
          title="Health summary"
          body={`Bird losses are ${fmt(overview.mortality_rate_pct, "%")}. ${mortalityRate <= 5 ? "Loss trend is controlled." : "Loss trend is above threshold."}`}
          tone={mortalityRate <= 5 ? "safe" : "warn"}
        />
      </div>

      <Panel title="Target checks">
        <div className="comparison-table">
          {comparisonRows.map((row) => (
            <ComparisonRow
              key={row.label}
              label={row.label}
              actual={row.actual}
              target={row.target}
              status={row.status}
              tone={row.tone}
            />
          ))}
        </div>
      </Panel>

      <Panel title="Trend snapshots">
        <div className="signal-board compact">
          <SignalRow
            icon={BarChart3}
            label="14-day total cost"
            value={`KSh ${fmt(totalCost14d)}`}
            detail={`Feed KSh ${fmt(feedCost14d)} | Other KSh ${fmt(ledgerCost14d)}`}
            tone="neutral"
          />
          <SignalRow
            icon={Wheat}
            label="Feed records counted"
            value={fmt(feedCosts.length)}
            detail="Count of feed cost rows loaded in this report."
            tone="neutral"
          />
          <SignalRow
            icon={Scale}
            label="Cost per bird"
            value={`KSh ${fmt(overview.cost_per_bird_14d_ksh)}`}
            detail="Based on 14-day cost and active birds."
            tone="neutral"
          />
        </div>
      </Panel>

      <div className="split">
        <Panel title="Feed usage records">
          <table className="mobile-stack">
            <thead>
              <tr>
                <th>Date</th>
                <th>Feed kg</th>
                <th>Cost per kg</th>
                <th>Total cost</th>
              </tr>
            </thead>
            <tbody>
              {feedCosts.length ? (
                feedCosts.map((entry) => (
                  <tr key={`${entry.log_date}-${entry.feed_batch_id}`}>
                    <td data-label="Date">{entry.log_date}</td>
                    <td data-label="Feed kg">{fmt(entry.qty_kg)}</td>
                    <td data-label="Cost per kg">KSh {fmt(entry.cost_per_kg_ksh)}</td>
                    <td data-label="Total cost">KSh {fmt(entry.feed_cost_ksh)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="table-empty" colSpan={4}>
                    No feed records found for this report period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>

        <Panel title="Flock efficiency records">
          <table className="mobile-stack">
            <thead>
              <tr>
                <th>Flock</th>
                <th>Birds</th>
                <th>Efficiency</th>
              </tr>
            </thead>
            <tbody>
              {fcrRows.length ? (
                fcrRows.map((entry) => (
                  <tr key={entry.flock_batch_id}>
                    <td data-label="Flock">{entry.batch_code}</td>
                    <td data-label="Birds">{entry.current_count}</td>
                    <td data-label="Efficiency">{fmt(entry.fcr)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="table-empty" colSpan={3}>
                    No flock efficiency records yet. Add weekly weight logs to compute efficiency.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>
      </div>
    </section>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <h3>{title}</h3>
      </div>
      {children}
    </section>
  );
}

function SimpleField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  helpText,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  helpText?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} type={type} placeholder={placeholder} />
      {helpText ? <small className="field-help">{helpText}</small> : null}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  placeholder,
  helper,
  options,
  allowBlank = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  helper?: string;
  options: Array<{ value: string; label: string }>;
  allowBlank?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value === "__none__" ? "" : event.target.value)}>
        <option value="">{placeholder}</option>
        {allowBlank ? <option value="__none__">None</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {helper ? <small className="field-help">{helper}</small> : null}
    </label>
  );
}

function SignalRow({
  icon: Icon,
  label,
  value,
  detail,
  tone = "neutral",
}: {
  icon: IconType;
  label: string;
  value: string;
  detail: string;
  tone?: "neutral" | "safe" | "warn";
}) {
  return (
    <article className={`signal-row ${tone}`}>
      <Icon size={20} />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </article>
  );
}

function InsightBlock({
  icon: Icon,
  title,
  body,
  tone = "neutral",
}: {
  icon: IconType;
  title: string;
  body: string;
  tone?: "neutral" | "safe" | "warn";
}) {
  return (
    <article className={`insight-block ${tone}`}>
      <div className="insight-head">
        <Icon size={18} />
        <h3>{title}</h3>
      </div>
      <p>{body}</p>
    </article>
  );
}

function ComparisonRow({
  label,
  actual,
  target,
  status,
  tone,
}: {
  label: string;
  actual: string;
  target: string;
  status: string;
  tone: "safe" | "warn";
}) {
  return (
    <div className="comparison-row">
      <strong>{label}</strong>
      <span>{actual}</span>
      <span>{target}</span>
      <span className={tone === "safe" ? "badge good" : "badge bad"}>{status}</span>
    </div>
  );
}
