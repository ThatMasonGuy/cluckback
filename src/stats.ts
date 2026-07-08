import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, onAuthStateChanged, type Auth, type Unsubscribe, type User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";

export interface CluckbackTotals {
  playTimeSeconds: number;
  runsStarted: number;
  runsFinished: number;
  deaths: number;
  wavesCleared: number;
  chickensKilled: number;
  cashEarned: number;
  attacksMade: number;
  damageDealt: number;
  bestWaveReached: number;
  bestWaveCleared: number;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  bestWaveReached: number;
  bestWaveCleared: number;
  chickensKilled: number;
  playTimeSeconds: number;
  runsFinished: number;
}

export interface CluckbackAuthState {
  status: "loading" | "authed" | "guest" | "local";
  displayName: string;
  firestoreEnabled: boolean;
  syncStatus: "idle" | "syncing" | "offline" | "error";
  uid?: string;
  error?: string;
}

export interface CluckbackStatsSnapshot {
  auth: CluckbackAuthState;
  currentStats: CluckbackTotals;
  guestStats: CluckbackTotals;
  globalStats: CluckbackTotals;
  leaderboard: LeaderboardEntry[];
  leaderboardSource: "firestore" | "local";
}

type StatsDelta = Partial<CluckbackTotals>;
type PendingPlayerDeltas = Record<string, CluckbackTotals>;
type StatsListener = (snapshot: CluckbackStatsSnapshot) => void;

const GLOBAL_STATS_PATH = ["cluckback_global", "summary"] as const;
const LEADERBOARD_COLLECTION = "cluckback_leaderboard";
const LOCAL_GUEST_STATS_KEY = "cluckback.guestStats.v1";
const LOCAL_GLOBAL_STATS_KEY = "cluckback.devGlobalStats.v1";
const LOCAL_PENDING_GLOBAL_KEY = "cluckback.pendingGlobalStats.v1";
const LOCAL_PENDING_PLAYERS_KEY = "cluckback.pendingPlayerStats.v1";

const requiredFirebaseKeys = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
] as const;

export function createEmptyTotals(): CluckbackTotals {
  return {
    playTimeSeconds: 0,
    runsStarted: 0,
    runsFinished: 0,
    deaths: 0,
    wavesCleared: 0,
    chickensKilled: 0,
    cashEarned: 0,
    attacksMade: 0,
    damageDealt: 0,
    bestWaveReached: 0,
    bestWaveCleared: 0,
  };
}

export function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

export function formatBigNumber(value: number) {
  return new Intl.NumberFormat("en-AU", { maximumFractionDigits: 0 }).format(Math.max(0, Math.floor(value)));
}

function getEnvValue(key: string) {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

function hasFirebaseConfig() {
  return requiredFirebaseKeys.every((key) => getEnvValue(key).length > 0);
}

function firebaseConfig() {
  return {
    apiKey: getEnvValue("VITE_FIREBASE_API_KEY"),
    authDomain: getEnvValue("VITE_FIREBASE_AUTH_DOMAIN"),
    projectId: getEnvValue("VITE_FIREBASE_PROJECT_ID"),
    storageBucket: getEnvValue("VITE_FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: getEnvValue("VITE_FIREBASE_MESSAGING_SENDER_ID"),
    appId: getEnvValue("VITE_FIREBASE_APP_ID"),
    measurementId: getEnvValue("VITE_FIREBASE_MEASUREMENT_ID"),
  };
}

function cleanDisplayName(user: User) {
  return (user.displayName || user.email || "Signed-in Player").trim().slice(0, 48);
}

function sanitizeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function sanitizeTotals(raw: unknown): CluckbackTotals {
  const source = (raw ?? {}) as Partial<Record<keyof CluckbackTotals, unknown>>;
  return {
    playTimeSeconds: sanitizeNumber(source.playTimeSeconds),
    runsStarted: sanitizeNumber(source.runsStarted),
    runsFinished: sanitizeNumber(source.runsFinished),
    deaths: sanitizeNumber(source.deaths),
    wavesCleared: sanitizeNumber(source.wavesCleared),
    chickensKilled: sanitizeNumber(source.chickensKilled),
    cashEarned: sanitizeNumber(source.cashEarned),
    attacksMade: sanitizeNumber(source.attacksMade),
    damageDealt: sanitizeNumber(source.damageDealt),
    bestWaveReached: sanitizeNumber(source.bestWaveReached),
    bestWaveCleared: sanitizeNumber(source.bestWaveCleared),
  };
}

function sanitizeLeaderboardEntry(raw: unknown, fallbackUid: string): LeaderboardEntry {
  const source = (raw ?? {}) as Partial<LeaderboardEntry>;
  const displayName = typeof source.displayName === "string" && source.displayName.trim()
    ? source.displayName.trim().slice(0, 48)
    : "Anonymous Champion";

  return {
    uid: typeof source.uid === "string" && source.uid.trim() ? source.uid : fallbackUid,
    displayName,
    bestWaveReached: sanitizeNumber(source.bestWaveReached),
    bestWaveCleared: sanitizeNumber(source.bestWaveCleared),
    chickensKilled: sanitizeNumber(source.chickensKilled),
    playTimeSeconds: sanitizeNumber(source.playTimeSeconds),
    runsFinished: sanitizeNumber(source.runsFinished),
  };
}

function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry) {
  return (
    b.bestWaveReached - a.bestWaveReached ||
    b.bestWaveCleared - a.bestWaveCleared ||
    b.chickensKilled - a.chickensKilled ||
    b.playTimeSeconds - a.playTimeSeconds
  );
}

function isBetterLeaderboardEntry(candidate: LeaderboardEntry, existing: LeaderboardEntry) {
  return compareLeaderboardEntries(candidate, existing) < 0;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Local storage can be blocked in some browser privacy modes. Stats still keep working in memory.
  }
}

function addDelta(base: CluckbackTotals, delta: StatsDelta) {
  const next = { ...base };

  for (const key of Object.keys(createEmptyTotals()) as Array<keyof CluckbackTotals>) {
    const value = delta[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;

    if (key === "bestWaveReached" || key === "bestWaveCleared") {
      next[key] = Math.max(next[key], value);
    } else {
      next[key] += value;
    }
  }

  return next;
}

function hasDelta(delta: CluckbackTotals) {
  return Object.values(delta).some((value) => value > 0);
}

function compactDelta(delta: CluckbackTotals) {
  const result: Partial<Record<keyof CluckbackTotals, ReturnType<typeof increment> | number>> = {};

  for (const [key, value] of Object.entries(delta) as Array<[keyof CluckbackTotals, number]>) {
    if (value <= 0) continue;

    if (key === "bestWaveReached" || key === "bestWaveCleared") {
      result[key] = value;
    } else {
      result[key] = increment(roundStat(value));
    }
  }

  return result;
}

function roundStat(value: number) {
  return Math.round(value * 100) / 100;
}

function playerStatsPath(uid: string) {
  return ["users", uid, "cluckback", "stats"] as const;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export class CluckbackStatsService {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private firestore: Firestore | null = null;
  private authUnsubscribe: Unsubscribe | null = null;
  private globalUnsubscribe: Unsubscribe | null = null;
  private leaderboardUnsubscribe: Unsubscribe | null = null;
  private listeners = new Set<StatsListener>();
  private guestStats = sanitizeTotals(readJson(LOCAL_GUEST_STATS_KEY, createEmptyTotals()));
  private globalStats = sanitizeTotals(readJson(LOCAL_GLOBAL_STATS_KEY, createEmptyTotals()));
  private playerStats: CluckbackTotals | null = null;
  private leaderboard: LeaderboardEntry[] = [];
  private currentUser: User | null = null;
  private pendingGlobal = sanitizeTotals(readJson(LOCAL_PENDING_GLOBAL_KEY, createEmptyTotals()));
  private pendingPlayers = readJson<PendingPlayerDeltas>(LOCAL_PENDING_PLAYERS_KEY, {});
  private authState: CluckbackAuthState = {
    status: "loading",
    displayName: "Checking account",
    firestoreEnabled: false,
    syncStatus: "idle",
  };
  private flushTimer = 0;
  private flushPromise: Promise<void> | null = null;
  private bufferedPlayTime = 0;

  start() {
    if (!hasFirebaseConfig()) {
      this.authState = {
        status: "local",
        displayName: "Local guest",
        firestoreEnabled: false,
        syncStatus: "offline",
        error: "Firebase env is not configured; using local development stats.",
      };
      this.globalStats = addDelta(this.globalStats, this.pendingGlobal);
      this.pendingGlobal = createEmptyTotals();
      this.persistLocal();
      this.notify();
      return;
    }

    this.app = initializeApp(firebaseConfig(), "cluckback");
    this.auth = getAuth(this.app);
    this.firestore = getFirestore(this.app);
    this.authState = {
      status: "loading",
      displayName: "Checking account",
      firestoreEnabled: true,
      syncStatus: "idle",
    };
    this.subscribeGlobalStats();
    this.subscribeLeaderboard();
    this.authUnsubscribe = onAuthStateChanged(this.auth, (user) => {
      void this.handleAuthChange(user);
    });
    this.notify();
  }

  stop() {
    window.clearTimeout(this.flushTimer);
    this.authUnsubscribe?.();
    this.globalUnsubscribe?.();
    this.leaderboardUnsubscribe?.();
  }

  subscribe(listener: StatsListener) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  recordRunStarted(waveReached: number) {
    this.recordDelta({
      runsStarted: 1,
      bestWaveReached: waveReached,
    });
  }

  recordPlayTime(deltaSeconds: number) {
    this.bufferedPlayTime += deltaSeconds;
    if (this.bufferedPlayTime < 1) return;

    const seconds = roundStat(this.bufferedPlayTime);
    this.bufferedPlayTime = 0;
    this.recordDelta({ playTimeSeconds: seconds });
  }

  recordAttack() {
    this.recordDelta({ attacksMade: 1 });
  }

  recordDamage(amount: number) {
    this.recordDelta({ damageDealt: roundStat(amount) });
  }

  recordKill(cashEarned: number) {
    this.recordDelta({
      chickensKilled: 1,
      cashEarned,
    });
  }

  recordWaveCleared(waveCleared: number) {
    this.recordDelta({
      wavesCleared: 1,
      bestWaveCleared: waveCleared,
      bestWaveReached: waveCleared + 1,
    });
  }

  recordRunFinished(options: { died: boolean; waveReached: number }) {
    this.recordDelta({
      runsFinished: 1,
      deaths: options.died ? 1 : 0,
      bestWaveReached: options.waveReached,
    });
    void this.flushNow();
  }

  flushSoon() {
    window.clearTimeout(this.flushTimer);
    this.flushTimer = window.setTimeout(() => {
      void this.flushNow();
    }, 4500);
  }

  async flushNow() {
    if (this.flushPromise) return this.flushPromise;

    this.flushPromise = this.performFlush().finally(() => {
      this.flushPromise = null;
    });

    return this.flushPromise;
  }

  private async handleAuthChange(user: User | null) {
    this.currentUser = user;

    if (!user || !this.firestore) {
      this.playerStats = null;
      this.authState = {
        status: "guest",
        displayName: "Guest player",
        firestoreEnabled: !!this.firestore,
        syncStatus: this.firestore ? "idle" : "offline",
      };
      this.notify();
      return;
    }

    this.authState = {
      status: "authed",
      uid: user.uid,
      displayName: cleanDisplayName(user),
      firestoreEnabled: true,
      syncStatus: "syncing",
    };
    this.notify();

    try {
      const statsRef = doc(this.firestore, ...playerStatsPath(user.uid));
      const snapshot = await getDoc(statsRef);
      this.playerStats = snapshot.exists() ? sanitizeTotals(snapshot.data()) : createEmptyTotals();
      this.authState = {
        status: "authed",
        uid: user.uid,
        displayName: cleanDisplayName(user),
        firestoreEnabled: true,
        syncStatus: "idle",
      };
      await this.flushNow();
      await this.syncCurrentPlayerLeaderboard();
    } catch (error) {
      this.authState = {
        status: "authed",
        uid: user.uid,
        displayName: cleanDisplayName(user),
        firestoreEnabled: true,
        syncStatus: "error",
        error: errorMessage(error, "Could not load Cluckback account stats."),
      };
    }

    this.notify();
  }

  private subscribeGlobalStats() {
    if (!this.firestore) return;

    this.globalUnsubscribe = onSnapshot(
      doc(this.firestore, ...GLOBAL_STATS_PATH),
      (snapshot) => {
        if (snapshot.exists()) {
          this.globalStats = sanitizeTotals(snapshot.data());
          writeJson(LOCAL_GLOBAL_STATS_KEY, this.globalStats);
        }
        this.notify();
      },
      (error) => {
        this.authState = {
          ...this.authState,
          syncStatus: "error",
          error: error.message,
        };
        this.notify();
      },
    );
  }

  private subscribeLeaderboard() {
    if (!this.firestore) return;

    const leaderboardQuery = query(
      collection(this.firestore, LEADERBOARD_COLLECTION),
      orderBy("bestWaveReached", "desc"),
      limit(25),
    );

    this.leaderboardUnsubscribe = onSnapshot(
      leaderboardQuery,
      (snapshot) => {
        this.leaderboard = snapshot.docs.map((entry) => sanitizeLeaderboardEntry(entry.data(), entry.id));
        this.notify();
      },
      (error) => {
        this.authState = {
          ...this.authState,
          syncStatus: "error",
          error: error.message,
        };
        this.notify();
      },
    );
  }

  private recordDelta(delta: StatsDelta) {
    if (this.currentUser) {
      const uid = this.currentUser.uid;
      this.playerStats = addDelta(this.playerStats ?? createEmptyTotals(), delta);
      this.pendingPlayers[uid] = addDelta(sanitizeTotals(this.pendingPlayers[uid]), delta);
    } else {
      this.guestStats = addDelta(this.guestStats, delta);
    }

    this.globalStats = addDelta(this.globalStats, delta);
    this.pendingGlobal = addDelta(this.pendingGlobal, delta);
    this.persistLocal();
    this.notify();
    this.flushSoon();
  }

  private async performFlush() {
    window.clearTimeout(this.flushTimer);

    if (!hasDelta(this.pendingGlobal) && !Object.values(this.pendingPlayers).some(hasDelta)) return;

    if (!this.firestore) {
      this.globalStats = addDelta(sanitizeTotals(readJson(LOCAL_GLOBAL_STATS_KEY, createEmptyTotals())), this.pendingGlobal);
      this.pendingGlobal = createEmptyTotals();
      this.pendingPlayers = {};
      this.persistLocal();
      this.notify();
      return;
    }

    this.authState = { ...this.authState, syncStatus: "syncing" };
    this.notify();

    let syncError: Error | null = null;

    if (hasDelta(this.pendingGlobal)) {
      try {
        const bestWaveReached = Math.max(this.globalStats.bestWaveReached, this.pendingGlobal.bestWaveReached);
        const bestWaveCleared = Math.max(this.globalStats.bestWaveCleared, this.pendingGlobal.bestWaveCleared);
        await setDoc(
          doc(this.firestore, ...GLOBAL_STATS_PATH),
          {
            ...compactDelta(this.pendingGlobal),
            bestWaveReached,
            bestWaveCleared,
            schemaVersion: 1,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        this.pendingGlobal = createEmptyTotals();
      } catch (error) {
        syncError = new Error(errorMessage(error, "Could not sync Cluckback global stats."));
      }
    }

    if (this.currentUser) {
      try {
        await this.flushCurrentPlayer();
      } catch (error) {
        syncError = new Error(errorMessage(error, "Could not sync Cluckback account stats."));
      }
    }

    if (syncError) {
      this.authState = {
        ...this.authState,
        syncStatus: "error",
        error: syncError.message,
      };
    } else {
      this.authState = { ...this.authState, syncStatus: "idle", error: undefined };
    }

    this.persistLocal();
    this.notify();
  }

  private async flushCurrentPlayer() {
    if (!this.firestore || !this.currentUser) return;

    const user = this.currentUser;
    const pending = sanitizeTotals(this.pendingPlayers[user.uid]);
    if (!hasDelta(pending) || !this.playerStats) return;

    const statsRef = doc(this.firestore, ...playerStatsPath(user.uid));
    const playerStats = this.playerStats;

    await setDoc(
      statsRef,
      {
        ...compactDelta(pending),
        bestWaveReached: playerStats.bestWaveReached,
        bestWaveCleared: playerStats.bestWaveCleared,
        schemaVersion: 1,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    delete this.pendingPlayers[user.uid];
    await this.syncCurrentPlayerLeaderboard();
  }

  private async syncCurrentPlayerLeaderboard() {
    if (!this.firestore || !this.currentUser || !this.playerStats) return;
    if (this.playerStats.bestWaveReached <= 0) return;

    const user = this.currentUser;
    const displayName = cleanDisplayName(user);
    const leaderboardRef = doc(this.firestore, LEADERBOARD_COLLECTION, user.uid);
    const playerStats = this.playerStats;

    await setDoc(
      leaderboardRef,
      {
        uid: user.uid,
        displayName,
        bestWaveReached: playerStats.bestWaveReached,
        bestWaveCleared: playerStats.bestWaveCleared,
        chickensKilled: playerStats.chickensKilled,
        playTimeSeconds: playerStats.playTimeSeconds,
        runsFinished: playerStats.runsFinished,
        schemaVersion: 1,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  private snapshot(): CluckbackStatsSnapshot {
    const currentStats = this.playerStats ?? this.guestStats;

    return {
      auth: this.authState,
      currentStats,
      guestStats: this.guestStats,
      globalStats: this.globalStats,
      leaderboard: this.visibleLeaderboard(currentStats),
      leaderboardSource: this.firestore ? "firestore" : "local",
    };
  }

  private visibleLeaderboard(currentStats: CluckbackTotals) {
    const localEntry = this.localLeaderboardEntry(currentStats);
    const rows = this.firestore ? [...this.leaderboard] : [];

    if (localEntry) {
      const existingIndex = rows.findIndex((entry) => entry.uid === localEntry.uid);
      if (existingIndex >= 0) {
        const existing = rows[existingIndex];
        if (existing && isBetterLeaderboardEntry(localEntry, existing)) {
          rows[existingIndex] = localEntry;
        }
      } else {
        rows.push(localEntry);
      }
    }

    return rows
      .sort(compareLeaderboardEntries)
      .slice(0, 25);
  }

  private localLeaderboardEntry(currentStats: CluckbackTotals): LeaderboardEntry | null {
    if (currentStats.bestWaveReached <= 0) return null;

    const user = this.authState.status === "authed" ? this.currentUser : null;
    return {
      uid: user?.uid ?? "local-device",
      displayName: user ? this.authState.displayName : "Your Local Best",
      bestWaveReached: currentStats.bestWaveReached,
      bestWaveCleared: currentStats.bestWaveCleared,
      chickensKilled: currentStats.chickensKilled,
      playTimeSeconds: currentStats.playTimeSeconds,
      runsFinished: currentStats.runsFinished,
    };
  }

  private notify() {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private persistLocal() {
    writeJson(LOCAL_GUEST_STATS_KEY, this.guestStats);
    writeJson(LOCAL_GLOBAL_STATS_KEY, this.globalStats);
    writeJson(LOCAL_PENDING_GLOBAL_KEY, this.pendingGlobal);
    writeJson(LOCAL_PENDING_PLAYERS_KEY, this.pendingPlayers);
  }

  async refreshLeaderboardOnce() {
    if (!this.firestore) {
      this.notify();
      return;
    }

    const leaderboardQuery = query(
      collection(this.firestore, LEADERBOARD_COLLECTION),
      orderBy("bestWaveReached", "desc"),
      limit(25),
    );
    const snapshot = await getDocs(leaderboardQuery);
    this.leaderboard = snapshot.docs.map((entry) => sanitizeLeaderboardEntry(entry.data(), entry.id));
    this.notify();
  }
}
