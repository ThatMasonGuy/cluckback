import "./style.css";
import * as THREE from "three";
import {
  CluckbackStatsService,
  formatBigNumber,
  formatDuration,
  type CluckbackStatsSnapshot,
} from "./stats";

type GamePhase = "shop" | "combat" | "gameover";
type AppRoute = "home" | "game" | "stats" | "leaderboard";
type WeaponId = "fists" | "knife" | "pistol" | "shotgun" | "rifle";
type GunWeaponId = "pistol" | "shotgun" | "rifle";
type UpgradeId = "damageTraining" | "magazineRig" | "combatBoots" | "armorPlating";
type ChickenGear = "peck" | "knife" | "pistol" | "rifle";

interface Weapon {
  id: WeaponId;
  name: string;
  price: number;
  unlockWave: number;
  kind: "melee" | "gun";
  damage: number;
  cooldown: number;
  range: number;
  pellets?: number;
  spread?: number;
  magazineSize?: number;
  reloadTime?: number;
  description: string;
}

interface ShopItem {
  id: string;
  name: string;
  price: number;
  kind: "weapon" | "service";
  unlockWave: number;
  description: string;
  statusLabel?: () => string;
  buyLabel?: () => string;
  owned?: () => boolean;
  buy: () => boolean;
}

interface UpgradeDefinition {
  id: UpgradeId;
  name: string;
  basePrice: number;
  priceGrowth: number;
  unlockWave: number;
  maxRank: number;
  description: string;
  toast: string;
}

interface Chicken {
  id: number;
  group: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  health: number;
  maxHealth: number;
  speed: number;
  damage: number;
  attackCooldown: number;
  attackTimer: number;
  gear: ChickenGear;
  cashValue: number;
  alive: boolean;
  bobSeed: number;
  shootTimer: number;
  velocity: THREE.Vector3;
}

interface Projectile {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  damage: number;
  life: number;
  fromEnemy: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface BoxCollider {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}

interface TouchStickControl {
  reset: () => void;
}

const canvasElement = document.querySelector<HTMLCanvasElement>("#game");
if (!canvasElement) {
  throw new Error("Missing #game canvas");
}
const canvas = canvasElement;

const hud = {
  waveLabel: mustGet("#waveLabel"),
  healthBar: mustGet("#healthBar"),
  armorBar: mustGet("#armorBar"),
  healthText: mustGet("#healthText"),
  armorText: mustGet("#armorText"),
  cashText: mustGet("#cashText"),
  weaponText: mustGet("#weaponText"),
  enemyText: mustGet("#enemyText"),
  ammoLabel: mustGet("#ammoLabel"),
  ammoText: mustGet("#ammoText"),
  reloadText: mustGet("#reloadText"),
  touchControls: mustGet("#touchControls"),
  touchMoveStick: mustGet("#touchMoveStick"),
  touchMoveKnob: mustGet("#touchMoveKnob"),
  touchLookStick: mustGet("#touchLookStick"),
  touchLookKnob: mustGet("#touchLookKnob"),
  touchFireButton: mustGet<HTMLButtonElement>("#touchFireButton"),
  touchJumpButton: mustGet<HTMLButtonElement>("#touchJumpButton"),
  touchReloadButton: mustGet<HTMLButtonElement>("#touchReloadButton"),
  shopOverlay: mustGet("#shopOverlay"),
  shopKicker: mustGet("#shopKicker"),
  shopTitle: mustGet("#shopTitle"),
  waveSummary: mustGet("#waveSummary"),
  shopGrid: mustGet("#shopGrid"),
  forecast: mustGet("#forecast"),
  startWaveButton: mustGet<HTMLButtonElement>("#startWaveButton"),
  statusToast: mustGet("#statusToast"),
  damageVignette: mustGet("#damageVignette"),
  gameOverOverlay: mustGet("#gameOverOverlay"),
  gameOverTitle: mustGet("#gameOverTitle"),
  restartButton: mustGet<HTMLButtonElement>("#restartButton"),
};

const appUi = {
  nav: mustGet("#appNav"),
  pages: {
    home: mustGet("#homePage"),
    game: mustGet("#gamePage"),
    stats: mustGet("#statsPage"),
    leaderboard: mustGet("#leaderboardPage"),
  },
  homeAccountPill: mustGet("#homeAccountPill"),
  homeGlobalPlayTime: mustGet("#homeGlobalPlayTime"),
  homeGlobalWaves: mustGet("#homeGlobalWaves"),
  homeGlobalKills: mustGet("#homeGlobalKills"),
  homeBestWave: mustGet("#homeBestWave"),
  statsAccountLabel: mustGet("#statsAccountLabel"),
  statsSyncLabel: mustGet("#statsSyncLabel"),
  statsGrid: mustGet("#statsGrid"),
  leaderboardRows: mustGet("#leaderboardRows"),
  leaderboardNote: mustGet("#leaderboardNote"),
};

const moneyFormat = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
  maximumFractionDigits: 0,
});
const numberFormat = new Intl.NumberFormat("en-AU");
const statsService = new CluckbackStatsService();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x161b26);
scene.fog = new THREE.FogExp2(0x161b26, 0.018);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const camera = new THREE.PerspectiveCamera(74, 1, 0.1, 260);
camera.position.set(0, 1.72, 12);
camera.rotation.order = "YXZ";
scene.add(camera);

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const moveIntent = new THREE.Vector3();
const tmpVec = new THREE.Vector3();
const arenaHalfSize = 34;
const playerRadius = 0.72;
const playerHeight = 1.72;
const gravity = 17.5;
const jumpVelocity = 6.8;
const baseMaxArmor = 80;
const baseWalkSpeed = 6.15;
const baseSprintSpeed = 8.5;
const gunWeaponIds: GunWeaponId[] = ["pistol", "shotgun", "rifle"];

const weapons: Record<WeaponId, Weapon> = {
  fists: {
    id: "fists",
    name: "Fists",
    price: 0,
    unlockWave: 1,
    kind: "melee",
    damage: 24,
    cooldown: 0.34,
    range: 2.35,
    description: "Two furious hands and one terrible business plan.",
  },
  knife: {
    id: "knife",
    name: "Knife",
    price: 140,
    unlockWave: 2,
    kind: "melee",
    damage: 44,
    cooldown: 0.28,
    range: 2.85,
    description: "Turns close-range panic into close-range accounting.",
  },
  pistol: {
    id: "pistol",
    name: "Pistol",
    price: 420,
    unlockWave: 4,
    kind: "gun",
    damage: 42,
    cooldown: 0.22,
    range: 58,
    spread: 0.012,
    pellets: 1,
    magazineSize: 12,
    reloadTime: 1.1,
    description: "A neat little answer to poultry with cutlery.",
  },
  shotgun: {
    id: "shotgun",
    name: "Shotgun",
    price: 920,
    unlockWave: 6,
    kind: "gun",
    damage: 19,
    cooldown: 0.72,
    range: 34,
    spread: 0.08,
    pellets: 7,
    magazineSize: 6,
    reloadTime: 1.55,
    description: "Excellent for meetings where every chicken attends.",
  },
  rifle: {
    id: "rifle",
    name: "Rifle",
    price: 1_650,
    unlockWave: 8,
    kind: "gun",
    damage: 31,
    cooldown: 0.11,
    range: 76,
    spread: 0.009,
    pellets: 1,
    magazineSize: 30,
    reloadTime: 1.65,
    description: "For when the coop invents combined arms doctrine.",
  },
};

const upgradeDefinitions: Record<UpgradeId, UpgradeDefinition> = {
  damageTraining: {
    id: "damageTraining",
    name: "Butcher Drills",
    basePrice: 780,
    priceGrowth: 560,
    unlockWave: 9,
    maxRank: 5,
    description: "Post-rifle practice that adds 14% damage per rank to every weapon.",
    toast: "Damage drills complete. The coop noticed.",
  },
  magazineRig: {
    id: "magazineRig",
    name: "Magazine Rig",
    basePrice: 920,
    priceGrowth: 640,
    unlockWave: 9,
    maxRank: 4,
    description: "Larger magazines and faster reloads for pistols, shotguns, and rifles.",
    toast: "Magazine rig upgraded. Reload anxiety reduced.",
  },
  combatBoots: {
    id: "combatBoots",
    name: "Combat Boots",
    basePrice: 860,
    priceGrowth: 620,
    unlockWave: 10,
    maxRank: 3,
    description: "Move faster between crates and armed poultry formations.",
    toast: "Boots upgraded. Running from chickens is still strategy.",
  },
  armorPlating: {
    id: "armorPlating",
    name: "Apron Plating",
    basePrice: 1_040,
    priceGrowth: 760,
    unlockWave: 11,
    maxRank: 4,
    description: "Raises max armor by 25 per rank and adds armor immediately.",
    toast: "Apron plating reinforced.",
  },
};

const game = {
  phase: "shop" as GamePhase,
  wave: 1,
  cash: 0,
  score: 0,
  health: 100,
  maxHealth: 100,
  armor: 0,
  maxArmor: baseMaxArmor,
  weaponId: "fists" as WeaponId,
  ownedWeapons: new Set<WeaponId>(["fists"]),
  upgrades: createEmptyUpgradeRanks(),
  chickens: [] as Chicken[],
  projectiles: [] as Projectile[],
  particles: [] as Particle[],
  nextChickenId: 1,
  attackTimer: 0,
  damageFlashTimer: 0,
  weaponKick: 0,
  waveKills: 0,
  waveEarnings: 0,
  totalKills: 0,
  runActive: false,
  messageTimer: 0,
  combatGraceTimer: 0,
  playerDamageCooldown: 0,
  shopStartCooldownTimer: 0,
  reloadTimer: 0,
  reloadDuration: 0,
  reloadWeaponId: null as GunWeaponId | null,
  ammo: {
    pistol: 12,
    shotgun: 6,
    rifle: 30,
  } as Record<GunWeaponId, number>,
};

const keys = new Set<string>();
const touchMoveVector = new THREE.Vector2();
const touchLookVector = new THREE.Vector2();
const playerVelocity = new THREE.Vector3();
let playerVerticalVelocity = 0;
let playerGrounded = true;
const weaponRig = new THREE.Group();
const weaponParts: THREE.Object3D[] = [];
const obstacleColliders: BoxCollider[] = [];
const touchMoveControl = createTouchStickControl(hud.touchMoveStick, hud.touchMoveKnob, touchMoveVector);
const touchLookControl = createTouchStickControl(hud.touchLookStick, hud.touchLookKnob, touchLookVector);
let yaw = 0;
let pitch = 0;
let pointerLocked = false;
let pointerLockBlocked = false;
let pointerLockWarningShown = false;
let primaryFireHeld = false;

const routeSegments: Record<AppRoute, string> = {
  home: "",
  game: "game",
  stats: "stats",
  leaderboard: "leaderboard",
};
let currentRoute: AppRoute = readRouteFromLocation();

function appBasePath() {
  const base = import.meta.env.BASE_URL || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

function routePath(route: AppRoute) {
  const base = appBasePath();
  const segment = routeSegments[route];
  return segment ? `${base}${segment}` : base;
}

function isAppRoute(value: string | undefined): value is AppRoute {
  return value === "home" || value === "game" || value === "stats" || value === "leaderboard";
}

function readRouteFromLocation(): AppRoute {
  const segments = window.location.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  const segment = segments[segments.length - 1] || "";

  for (const [route, routeSegment] of Object.entries(routeSegments) as Array<[AppRoute, string]>) {
    if (routeSegment && segment === routeSegment) return route;
  }

  return "home";
}

function syncRouteLinks() {
  for (const element of document.querySelectorAll<HTMLElement>("[data-route]")) {
    const route = element.dataset.route;
    if (!isAppRoute(route)) continue;

    if (element instanceof HTMLAnchorElement) {
      element.href = routePath(route);
    }

    element.classList.toggle("is-active", route === currentRoute);
  }
}

function navigateToRoute(route: AppRoute, replace = false) {
  currentRoute = route;
  const path = routePath(route);
  if (window.location.pathname !== path) {
    if (replace) {
      window.history.replaceState({}, "", path);
    } else {
      window.history.pushState({}, "", path);
    }
  }
  showRoute(route);
}

function showRoute(route: AppRoute) {
  currentRoute = route;

  for (const [pageRoute, page] of Object.entries(appUi.pages) as Array<[AppRoute, HTMLElement]>) {
    page.classList.toggle("hidden", pageRoute !== route);
  }

  document.body.classList.toggle("is-game-route", route === "game");
  appUi.nav.classList.toggle("hidden", route === "game");
  syncRouteLinks();

  if (route !== "game") {
    primaryFireHeld = false;
    resetTouchControls();
    releasePointerLock();
    updateInputMode();
  } else {
    resize();
    updateInputMode();
  }
}

function accountLabel(snapshot: CluckbackStatsSnapshot) {
  if (snapshot.auth.status === "authed") return `Signed in as ${snapshot.auth.displayName}. Stats sync to your Tempest Studios account.`;
  if (snapshot.auth.status === "guest") return "Playing as a guest. Stats stay on this device, but global totals still sync when Firestore is available.";
  if (snapshot.auth.status === "local") return "Local development mode. Add Firebase Vite env values to test real account and global sync.";
  return "Checking Tempest Studios account...";
}

function syncLabel(snapshot: CluckbackStatsSnapshot) {
  if (snapshot.auth.syncStatus === "syncing") return "Syncing";
  if (snapshot.auth.syncStatus === "error") return "Sync issue";
  if (!snapshot.auth.firestoreEnabled) return "Local only";
  return snapshot.auth.status === "authed" ? "Account sync" : "Global sync";
}

function renderStats(snapshot: CluckbackStatsSnapshot) {
  const stats = snapshot.currentStats;
  const global = snapshot.globalStats;

  appUi.homeAccountPill.textContent = snapshot.auth.status === "authed"
    ? snapshot.auth.displayName
    : snapshot.auth.firestoreEnabled
      ? "Guest player"
      : "Local mode";
  appUi.homeGlobalPlayTime.textContent = formatDuration(global.playTimeSeconds);
  appUi.homeGlobalWaves.textContent = formatBigNumber(global.wavesCleared);
  appUi.homeGlobalKills.textContent = formatBigNumber(global.chickensKilled);
  appUi.homeBestWave.textContent = formatBigNumber(global.bestWaveReached);
  appUi.statsAccountLabel.textContent = accountLabel(snapshot);
  appUi.statsSyncLabel.textContent = syncLabel(snapshot);
  appUi.statsSyncLabel.classList.toggle("is-error", snapshot.auth.syncStatus === "error");
  appUi.statsSyncLabel.title = snapshot.auth.error ?? "";

  const cards: Array<[string, string]> = [
    ["Play time", formatDuration(stats.playTimeSeconds)],
    ["Best wave reached", formatBigNumber(stats.bestWaveReached)],
    ["Best wave cleared", formatBigNumber(stats.bestWaveCleared)],
    ["Waves cleared", formatBigNumber(stats.wavesCleared)],
    ["Chickens sold", formatBigNumber(stats.chickensKilled)],
    ["Cash earned", moneyFormat.format(stats.cashEarned)],
    ["Runs started", formatBigNumber(stats.runsStarted)],
    ["Deaths", formatBigNumber(stats.deaths)],
    ["Attacks made", formatBigNumber(stats.attacksMade)],
    ["Damage dealt", formatBigNumber(stats.damageDealt)],
  ];

  appUi.statsGrid.innerHTML = "";
  for (const [label, value] of cards) {
    const card = document.createElement("article");
    card.className = "stat-card";

    const labelElement = document.createElement("span");
    labelElement.textContent = label;
    const valueElement = document.createElement("strong");
    valueElement.textContent = value;

    card.append(labelElement, valueElement);
    appUi.statsGrid.append(card);
  }

  appUi.leaderboardNote.textContent = leaderboardNote(snapshot);
  renderLeaderboard(snapshot);
}

function leaderboardNote(snapshot: CluckbackStatsSnapshot) {
  if (snapshot.auth.syncStatus === "error") {
    return `Leaderboard sync issue: ${snapshot.auth.error ?? "Firestore rejected the leaderboard request"}. Your best score is still shown locally.`;
  }

  if (snapshot.leaderboardSource === "local") {
    return "Local development mode is showing this device only. Configure Firebase env values to test the shared leaderboard.";
  }

  if (snapshot.auth.status === "authed") {
    return "Shared account leaderboard. Your account best appears immediately while Firestore syncs.";
  }

  if (snapshot.auth.status === "guest") {
    return "Guests contribute to global totals. Your local best appears here on this device; sign in on Tempest Studios to publish it.";
  }

  return "Loading shared leaderboard...";
}

function renderLeaderboard(snapshot: CluckbackStatsSnapshot) {
  appUi.leaderboardRows.innerHTML = "";

  if (snapshot.leaderboard.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-row";
    empty.textContent = "No high scores yet. Somebody has to make poultry history first.";
    appUi.leaderboardRows.append(empty);
    return;
  }

  snapshot.leaderboard.forEach((entry, index) => {
    const row = document.createElement("div");
    row.className = "leaderboard-row";
    row.classList.toggle("is-local", entry.uid === "local-device");

    const rank = document.createElement("strong");
    rank.textContent = `#${index + 1}`;
    const player = document.createElement("strong");
    player.textContent = entry.displayName;

    for (const value of [
      rank,
      player,
      textCell(formatBigNumber(entry.bestWaveReached)),
      textCell(formatBigNumber(entry.bestWaveCleared)),
      textCell(formatBigNumber(entry.chickensKilled)),
      textCell(formatDuration(entry.playTimeSeconds)),
    ]) {
      row.append(value);
    }

    appUi.leaderboardRows.append(row);
  });
}

function textCell(value: string) {
  const element = document.createElement("span");
  element.textContent = value;
  return element;
}

const materials = createMaterials();
buildWorld();
buildWeaponRig();
resize();
updateInputMode();
renderShop();
updateHud();
syncRouteLinks();
showRoute(currentRoute);
statsService.subscribe(renderStats);
statsService.start();
setupTouchControls();

window.addEventListener("resize", () => {
  resize();
  updateInputMode();
});
window.addEventListener("beforeunload", () => {
  void statsService.flushNow();
});
window.addEventListener("popstate", () => showRoute(readRouteFromLocation()));
document.addEventListener("click", (event) => {
  const routeElement = (event.target as Element | null)?.closest<HTMLElement>("[data-route]");
  const route = routeElement?.dataset.route;
  if (!isAppRoute(route)) return;

  event.preventDefault();
  navigateToRoute(route);
});
window.addEventListener("mousemove", (event) => {
  if (game.phase !== "combat") return;
  if (!pointerLocked && !pointerLockBlocked) return;
  updateLook(event.movementX, event.movementY);
});
document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
});
document.addEventListener("pointerlockerror", () => {
  enablePointerLockFallback();
});
window.addEventListener("keydown", (event) => {
  if (event.code === "Space") {
    event.preventDefault();
  }
  keys.add(event.code);
  if (event.code === "KeyR") {
    startReload();
  }
  if (event.code === "Escape" && game.phase === "combat") {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    showToast("Paused by panic. Click the arena to resume.");
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("mouseup", () => {
  primaryFireHeld = false;
});
window.addEventListener("blur", () => {
  primaryFireHeld = false;
  keys.clear();
  resetTouchControls();
});
canvas.addEventListener("pointerdown", (event) => {
  if (isTouchControlsEnabled() && event.pointerType === "touch") return;
  if (event.button !== 0 || game.phase !== "combat") return;
  primaryFireHeld = true;
  requestPointerLock();
  attack();
});
hud.startWaveButton.addEventListener("click", startWave);
hud.restartButton.addEventListener("click", resetGame);

renderer.setAnimationLoop(tick);

function mustGet<T extends HTMLElement = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) {
    throw new Error(`Missing element ${selector}`);
  }
  return node;
}

function createMaterials() {
  return {
    ground: new THREE.MeshStandardMaterial({ color: 0x556b4e, roughness: 0.9 }),
    groundAlt: new THREE.MeshStandardMaterial({ color: 0x384937, roughness: 0.95 }),
    fence: new THREE.MeshStandardMaterial({ color: 0x9d6b3d, roughness: 0.82 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x30323d, roughness: 0.74 }),
    chickenBody: new THREE.MeshStandardMaterial({ color: 0xfff3d0, roughness: 0.7 }),
    chickenWing: new THREE.MeshStandardMaterial({ color: 0xf5d18d, roughness: 0.72 }),
    chickenHead: new THREE.MeshStandardMaterial({ color: 0xfff6dc, roughness: 0.66 }),
    beak: new THREE.MeshStandardMaterial({ color: 0xffa629, roughness: 0.5 }),
    comb: new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.62 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.28 }),
    leg: new THREE.MeshStandardMaterial({ color: 0xf78c2b, roughness: 0.6 }),
    knife: new THREE.MeshStandardMaterial({ color: 0xd8e2ec, metalness: 0.72, roughness: 0.28 }),
    weaponDark: new THREE.MeshStandardMaterial({ color: 0x22252d, metalness: 0.5, roughness: 0.42 }),
    weaponGrip: new THREE.MeshStandardMaterial({ color: 0x5a3525, roughness: 0.58 }),
    bullet: new THREE.MeshStandardMaterial({ color: 0xffcc4d, emissive: 0xff9f1c, emissiveIntensity: 0.72 }),
    enemyBullet: new THREE.MeshStandardMaterial({ color: 0xff335f, emissive: 0xef476f, emissiveIntensity: 0.95 }),
    feather: new THREE.MeshStandardMaterial({ color: 0xfff3d0, roughness: 0.88 }),
    coin: new THREE.MeshStandardMaterial({ color: 0xf9c74f, metalness: 0.24, roughness: 0.34 }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16 }),
  };
}

function buildWorld() {
  const hemi = new THREE.HemisphereLight(0xb8d8ff, 0x332213, 1.4);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 2.3);
  sun.position.set(-18, 34, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -48;
  sun.shadow.camera.right = 48;
  sun.shadow.camera.top = 48;
  sun.shadow.camera.bottom = -48;
  scene.add(sun);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(86, 86), materials.ground);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.Group();
  const stripeGeometry = new THREE.BoxGeometry(86, 0.025, 1.2);
  for (let i = -5; i <= 5; i += 1) {
    const stripe = new THREE.Mesh(stripeGeometry, i % 2 === 0 ? materials.groundAlt : materials.ground);
    stripe.position.set(0, 0.016, i * 7.4);
    stripe.receiveShadow = true;
    grid.add(stripe);
  }
  scene.add(grid);

  const wallGeometry = new THREE.BoxGeometry(72, 4.4, 1.4);
  const wallPositions: Array<[number, number, number, number]> = [
    [0, 2.2, -arenaHalfSize, 0],
    [0, 2.2, arenaHalfSize, 0],
    [-arenaHalfSize, 2.2, 0, Math.PI / 2],
    [arenaHalfSize, 2.2, 0, Math.PI / 2],
  ];
  for (const [x, y, z, rotation] of wallPositions) {
    const wall = new THREE.Mesh(wallGeometry, materials.wall);
    wall.position.set(x, y, z);
    wall.rotation.y = rotation;
    wall.castShadow = true;
    wall.receiveShadow = true;
    scene.add(wall);
  }

  const railGeometry = new THREE.BoxGeometry(68, 0.22, 0.22);
  for (const y of [1.15, 2.15, 3.1]) {
    const north = new THREE.Mesh(railGeometry, materials.fence);
    north.position.set(0, y, -arenaHalfSize + 0.98);
    north.castShadow = true;
    scene.add(north);

    const south = north.clone();
    south.position.z = arenaHalfSize - 0.98;
    scene.add(south);

    const west = new THREE.Mesh(railGeometry, materials.fence);
    west.rotation.y = Math.PI / 2;
    west.position.set(-arenaHalfSize + 0.98, y, 0);
    west.castShadow = true;
    scene.add(west);

    const east = west.clone();
    east.position.x = arenaHalfSize - 0.98;
    scene.add(east);
  }

  const crateMaterial = new THREE.MeshStandardMaterial({ color: 0x7b5b3d, roughness: 0.76 });
  for (let i = 0; i < 12; i += 1) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 2.2), crateMaterial);
    const angle = (i / 12) * Math.PI * 2;
    const radius = 17 + (i % 3) * 3.2;
    crate.position.set(Math.cos(angle) * radius, 0.72, Math.sin(angle) * radius);
    crate.rotation.y = angle * 0.7;
    crate.castShadow = true;
    crate.receiveShadow = true;
    scene.add(crate);
    obstacleColliders.push({
      x: crate.position.x,
      z: crate.position.z,
      halfX: 1.55,
      halfZ: 1.55,
    });
  }

  const sign = new THREE.Mesh(new THREE.BoxGeometry(8, 2.2, 0.3), new THREE.MeshStandardMaterial({ color: 0xf9c74f, roughness: 0.52 }));
  sign.position.set(0, 4.2, -arenaHalfSize + 1.25);
  sign.castShadow = true;
  scene.add(sign);
}

function buildWeaponRig() {
  weaponRig.position.set(0.55, -0.48, -0.9);
  camera.add(weaponRig);
  refreshWeaponModel();
}

function isTouchControlsEnabled() {
  return window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 820;
}

function updateInputMode() {
  const touchEnabled = isTouchControlsEnabled();
  document.body.classList.toggle("is-touch-device", touchEnabled);
  hud.touchControls.setAttribute("aria-hidden", touchEnabled && currentRoute === "game" ? "false" : "true");
  if (!touchEnabled) {
    resetTouchControls();
  }
}

function setupTouchControls() {
  setupTouchButton(
    hud.touchFireButton,
    () => {
      primaryFireHeld = true;
      attack();
    },
    () => {
      primaryFireHeld = false;
    },
  );
  setupTouchButton(hud.touchJumpButton, tryJump);
  setupTouchButton(hud.touchReloadButton, () => {
    startReload();
  });
}

function setupTouchButton(button: HTMLButtonElement, onPress: () => void, onRelease = () => {}) {
  button.addEventListener("pointerdown", (event) => {
    if (!isTouchControlsEnabled() || game.phase !== "combat") return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    onPress();
  });

  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(eventName, (event) => {
      event.preventDefault();
      onRelease();
    });
  }
}

function createTouchStickControl(element: HTMLElement, knob: HTMLElement, vector: THREE.Vector2): TouchStickControl {
  let pointerId: number | null = null;

  const reset = () => {
    pointerId = null;
    vector.set(0, 0);
    knob.style.transform = "";
  };

  const update = (event: PointerEvent) => {
    const rect = element.getBoundingClientRect();
    const maxDistance = Math.max(22, rect.width * 0.5 - 18);
    const x = THREE.MathUtils.clamp((event.clientX - (rect.left + rect.width * 0.5)) / maxDistance, -1, 1);
    const y = THREE.MathUtils.clamp((event.clientY - (rect.top + rect.height * 0.5)) / maxDistance, -1, 1);
    vector.set(x, y);
    if (vector.lengthSq() > 1) vector.normalize();
    knob.style.transform = `translate(-50%, -50%) translate(${vector.x * maxDistance}px, ${vector.y * maxDistance}px)`;
  };

  element.addEventListener("pointerdown", (event) => {
    if (!isTouchControlsEnabled() || game.phase !== "combat") return;
    event.preventDefault();
    pointerId = event.pointerId;
    element.setPointerCapture(event.pointerId);
    update(event);
  });

  element.addEventListener("pointermove", (event) => {
    if (pointerId !== event.pointerId) return;
    event.preventDefault();
    update(event);
  });

  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    element.addEventListener(eventName, (event) => {
      if ("pointerId" in event && pointerId !== event.pointerId) return;
      event.preventDefault();
      reset();
    });
  }

  return { reset };
}

function resetTouchControls() {
  touchMoveControl.reset();
  touchLookControl.reset();
  primaryFireHeld = false;
}

function requestPointerLock() {
  if (isTouchControlsEnabled()) return;
  if (pointerLocked || pointerLockBlocked) return;
  if (!canvas.requestPointerLock) {
    enablePointerLockFallback();
    return;
  }

  try {
    const lockAttempt = canvas.requestPointerLock() as Promise<void> | void;
    if (lockAttempt) {
      void lockAttempt.catch(() => enablePointerLockFallback());
    }
  } catch {
    enablePointerLockFallback();
  }
}

function releasePointerLock() {
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
  pointerLocked = false;
}

function enablePointerLockFallback() {
  pointerLockBlocked = true;
  pointerLocked = false;
  if (!pointerLockWarningShown && game.phase === "combat") {
    pointerLockWarningShown = true;
    showToast("Mouse capture is blocked here, fallback aim is active.");
  }
}

function updateLook(deltaX: number, deltaY: number) {
  yaw -= deltaX * 0.0021;
  pitch -= deltaY * 0.0021;
  pitch = THREE.MathUtils.clamp(pitch, -Math.PI / 2 + 0.06, Math.PI / 2 - 0.06);
  applyCameraRotation();
}

function applyCameraRotation() {
  camera.rotation.set(pitch, yaw, 0, "YXZ");
}

function refreshWeaponModel() {
  for (const part of weaponParts) {
    weaponRig.remove(part);
  }
  weaponParts.length = 0;

  if (game.weaponId === "fists") {
    const fistGeometry = new THREE.SphereGeometry(0.16, 18, 14);
    const armGeometry = new THREE.CapsuleGeometry(0.085, 0.4, 6, 12);
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2b98b, roughness: 0.62 });

    for (const handConfig of [
      { x: -0.34, z: 0.05, roll: 0.16 },
      { x: 0.34, z: -0.02, roll: -0.16 },
    ]) {
      const hand = new THREE.Group();
      hand.position.set(handConfig.x, -0.02, handConfig.z);
      hand.rotation.z = handConfig.roll;

      const fist = new THREE.Mesh(fistGeometry, skin);
      fist.position.set(0, 0, -0.18);
      fist.scale.set(1.2, 0.9, 1);
      hand.add(fist);

      const forearm = new THREE.Mesh(armGeometry, skin);
      forearm.rotation.x = Math.PI / 2;
      forearm.position.set(0, -0.12, 0.1);
      hand.add(forearm);

      weaponParts.push(hand);
    }
  } else if (game.weaponId === "knife") {
    const knife = createKnifeModel(1.55);
    knife.position.set(0.1, -0.08, 0.08);
    knife.rotation.set(-0.42, 0.04, 0.08);
    weaponParts.push(knife);
  } else {
    const bodyLength = game.weaponId === "shotgun" ? 0.95 : game.weaponId === "rifle" ? 1.18 : 0.58;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, bodyLength), materials.weaponDark);
    body.position.set(0.1, -0.08, -0.14);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.18), materials.weaponGrip);
    grip.position.set(0.12, -0.27, 0.14);
    grip.rotation.x = -0.38;

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, bodyLength * 0.86, 18), materials.knife);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.1, 0.02, -bodyLength * 0.62);
    weaponParts.push(body, grip, barrel);

    if (game.weaponId === "rifle") {
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.38), materials.weaponGrip);
      stock.position.set(0.1, -0.08, 0.48);
      stock.rotation.x = 0.12;
      weaponParts.push(stock);
    }
  }

  for (const part of weaponParts) {
    part.castShadow = false;
    weaponRig.add(part);
  }
}

function startWave() {
  if (game.phase !== "shop" || game.shopStartCooldownTimer > 0) return;

  if (!game.runActive) {
    game.runActive = true;
    statsService.recordRunStarted(game.wave);
  }

  game.phase = "combat";
  primaryFireHeld = false;
  game.reloadTimer = 0;
  game.reloadWeaponId = null;
  game.combatGraceTimer = 2.35;
  game.waveKills = 0;
  game.waveEarnings = 0;
  clearCombatEntities();
  spawnWave(game.wave);
  hud.shopOverlay.classList.add("hidden");
  hud.gameOverOverlay.classList.add("hidden");
  updateHud();
  showToast(waveIntro(game.wave));
  requestPointerLock();
}

function resetGame() {
  game.phase = "shop";
  game.runActive = false;
  game.wave = 1;
  game.cash = 0;
  game.score = 0;
  game.health = game.maxHealth;
  game.armor = 0;
  game.maxArmor = baseMaxArmor;
  game.weaponId = "fists";
  game.ownedWeapons = new Set<WeaponId>(["fists"]);
  game.upgrades = createEmptyUpgradeRanks();
  game.attackTimer = 0;
  game.shopStartCooldownTimer = 0;
  game.reloadTimer = 0;
  game.reloadDuration = 0;
  game.reloadWeaponId = null;
  for (const id of gunWeaponIds) {
    game.ammo[id] = currentMagazineSize(id);
  }
  resetTouchControls();
  game.totalKills = 0;
  game.waveKills = 0;
  game.waveEarnings = 0;
  releasePointerLock();
  camera.position.set(0, playerHeight, 12);
  playerVerticalVelocity = 0;
  playerGrounded = true;
  yaw = 0;
  pitch = 0;
  applyCameraRotation();
  clearCombatEntities();
  refreshWeaponModel();
  renderShop();
  updateHud();
  hud.gameOverOverlay.classList.add("hidden");
  hud.shopOverlay.classList.remove("hidden");
}

function clearCombatEntities() {
  for (const chicken of game.chickens) {
    scene.remove(chicken.group);
  }
  game.chickens.length = 0;

  for (const projectile of game.projectiles) {
    scene.remove(projectile.mesh);
  }
  game.projectiles.length = 0;

  for (const particle of game.particles) {
    scene.remove(particle.mesh);
  }
  game.particles.length = 0;
}

function spawnWave(wave: number) {
  const count = Math.min(4 + wave * 2, 30);
  for (let i = 0; i < count; i += 1) {
    const gear = chooseChickenGear(wave, i);
    const chicken = createChicken(wave, gear);
    const spawnPosition = findChickenSpawnPosition(i, count, chickenRadius(chicken));
    chicken.group.position.copy(spawnPosition);
    faceChickenAt(chicken, camera.position);
    game.chickens.push(chicken);
    scene.add(chicken.group);
  }
}

function findChickenSpawnPosition(index: number, count: number, radius: number) {
  const playerPosition = camera.position;
  const playerForward = new THREE.Vector3();
  camera.getWorldDirection(playerForward);
  playerForward.y = 0;
  if (playerForward.lengthSq() < 0.0001) playerForward.set(0, 0, -1);
  playerForward.normalize();

  const baseAngle = Math.atan2(playerForward.z, playerForward.x);
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const spread = THREE.MathUtils.degToRad(220);
    const slot = (index + attempt * 0.37) / Math.max(1, count);
    const angle = baseAngle - spread / 2 + slot * spread + (Math.random() - 0.5) * 0.42;
    const distance = 19 + Math.random() * 12;
    const candidate = new THREE.Vector3(
      playerPosition.x + Math.cos(angle) * distance,
      0,
      playerPosition.z + Math.sin(angle) * distance,
    );
    candidate.x = THREE.MathUtils.clamp(candidate.x, -arenaHalfSize + 3, arenaHalfSize - 3);
    candidate.z = THREE.MathUtils.clamp(candidate.z, -arenaHalfSize + 3, arenaHalfSize - 3);

    if (isSpawnPositionClear(candidate, radius, playerForward)) {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 80; attempt += 1) {
    const spread = THREE.MathUtils.degToRad(220);
    const angle = baseAngle - spread / 2 + (attempt / 79) * spread;
    const candidate = new THREE.Vector3(
      playerPosition.x + Math.cos(angle) * 24,
      0,
      playerPosition.z + Math.sin(angle) * 24,
    );
    candidate.x = THREE.MathUtils.clamp(candidate.x, -arenaHalfSize + 3, arenaHalfSize - 3);
    candidate.z = THREE.MathUtils.clamp(candidate.z, -arenaHalfSize + 3, arenaHalfSize - 3);
    if (!circleIntersectsObstacles(candidate, radius + 0.55)) return candidate;
  }

  const fallback = new THREE.Vector3(
    playerPosition.x + playerForward.x * 24,
    0,
    playerPosition.z + playerForward.z * 24,
  );
  fallback.x = THREE.MathUtils.clamp(fallback.x, -arenaHalfSize + 3, arenaHalfSize - 3);
  fallback.z = THREE.MathUtils.clamp(fallback.z, -arenaHalfSize + 3, arenaHalfSize - 3);
  resolvePositionAgainstObstacles(fallback, radius + 0.55);
  return fallback;
}

function isSpawnPositionClear(position: THREE.Vector3, radius: number, playerForward: THREE.Vector3) {
  const fromPlayer = position.clone().sub(camera.position);
  fromPlayer.y = 0;
  const distance = fromPlayer.length();
  if (distance < 16) return false;

  fromPlayer.normalize();
  if (fromPlayer.dot(playerForward) < -0.12) return false;
  if (circleIntersectsObstacles(position, radius + 0.55)) return false;

  for (const chicken of game.chickens) {
    if (!chicken.alive) continue;
    if (chicken.group.position.distanceTo(position) < chickenRadius(chicken) + radius + 1.2) return false;
  }

  return true;
}

function chooseChickenGear(wave: number, index: number): ChickenGear {
  if (wave >= 8 && index % 5 === 0) return "rifle";
  if (wave >= 5 && (index + wave) % 4 === 0) return "pistol";
  if (wave >= 3 && (index + wave) % 3 === 0) return "knife";
  return "peck";
}

function createChicken(wave: number, gear: ChickenGear): Chicken {
  const group = new THREE.Group();
  const scale = 0.82 + Math.min(wave * 0.035, 0.38) + Math.random() * 0.18;
  group.scale.setScalar(scale);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 16), materials.chickenBody);
  body.position.y = 0.78;
  body.scale.set(1, 0.92, 1.24);
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 14), materials.chickenHead);
  head.position.set(0, 1.38, -0.46);
  head.scale.set(0.96, 1.03, 1.02);
  head.castShadow = true;
  group.add(head);

  const beak = createBeakMesh();
  beak.position.set(0, 1.35, -0.72);
  beak.castShadow = true;
  group.add(beak);

  const comb = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.22, 4, 8), materials.comb);
  comb.position.set(0, 1.74, -0.42);
  comb.rotation.x = Math.PI / 2;
  comb.castShadow = true;
  group.add(comb);

  for (const x of [-0.14, 0.14]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), materials.eye);
    eye.position.set(x, 1.42, -0.75);
    group.add(eye);
  }

  for (const x of [-0.54, 0.54]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), materials.chickenWing);
    wing.position.set(x, 0.82, -0.02);
    wing.scale.set(0.42, 0.82, 1.1);
    wing.rotation.z = x > 0 ? -0.42 : 0.42;
    wing.castShadow = true;
    group.add(wing);
  }

  for (const x of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.36, 4, 8), materials.leg);
    leg.position.set(x, 0.22, -0.12);
    leg.castShadow = true;
    group.add(leg);
  }

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.64, 24), materials.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.014;
  group.add(shadow);

  addChickenGearModel(group, gear);

  const health = 36 + wave * 9 + (gear === "rifle" ? 62 : gear === "pistol" ? 38 : gear === "knife" ? 22 : 0);
  const speed = 2.25 + wave * 0.12 + (gear === "knife" ? 0.32 : gear === "pistol" ? -0.08 : 0);
  const damage = gear === "rifle" ? 13 : gear === "pistol" ? 9 : gear === "knife" ? 12 : 5;
  const cashValue = 24 + wave * 9 + (gear === "rifle" ? 62 : gear === "pistol" ? 42 : gear === "knife" ? 22 : 0);

  return {
    id: game.nextChickenId++,
    group,
    body,
    head,
    health,
    maxHealth: health,
    speed,
    damage,
    attackCooldown: gear === "rifle" ? 0.92 : gear === "pistol" ? 1.15 : gear === "knife" ? 0.78 : 1.05,
    attackTimer: 1.15 + Math.random() * 0.85,
    gear,
    cashValue,
    alive: true,
    bobSeed: Math.random() * Math.PI * 2,
    shootTimer: Math.random() * 1.4,
    velocity: new THREE.Vector3(),
  };
}

function createBeakMesh() {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    0, 0, -0.42,
    -0.18, 0.08, 0,
    0.18, 0.08, 0,
    -0.16, -0.07, 0.03,
    0.16, -0.07, 0.03,
  ]);
  const indices = [
    0, 1, 2,
    0, 4, 3,
    0, 3, 1,
    0, 2, 4,
    1, 3, 4,
    1, 4, 2,
  ];
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, materials.beak);
}

function addChickenGearModel(group: THREE.Group, gear: ChickenGear) {
  if (gear === "knife") {
    const knife = createKnifeModel();
    knife.position.set(0.68, 0.9, -0.16);
    knife.rotation.set(0.18, -0.58, -0.44);
    group.add(knife);
  }

  if (gear === "pistol" || gear === "rifle") {
    const bodyLength = gear === "rifle" ? 0.78 : 0.42;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.16, bodyLength), materials.weaponDark);
    gun.position.set(0.56, 1.05, -0.56);
    gun.rotation.set(0.18, -0.22, -0.16);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, bodyLength * 0.9, 12), materials.knife);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.56, 1.06, -0.88);
    group.add(gun, barrel);
  }
}

function createKnifeModel(scale = 1) {
  const knife = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.09 * scale, 0.1 * scale, 0.3 * scale), materials.weaponGrip);
  handle.position.z = 0.12 * scale;

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045 * scale, 0.06 * scale, 0.46 * scale), materials.knife);
  blade.position.z = -0.26 * scale;

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045 * scale, 0.12 * scale, 4), materials.knife);
  tip.position.z = -0.55 * scale;
  tip.rotation.x = -Math.PI / 2;

  knife.add(handle, blade, tip);
  return knife;
}

function tick() {
  const delta = Math.min(clock.getDelta(), 0.033);
  if (currentRoute !== "game") {
    renderer.render(scene, camera);
    return;
  }

  updateTimers(delta);

  if (game.phase === "combat") {
    statsService.recordPlayTime(delta);
    updateTouchLook(delta);
    updatePlayer(delta);
    if (primaryFireHeld && game.weaponId === "rifle") {
      attack();
    }
    updateChickens(delta);
    updateProjectiles(delta);
    checkWaveComplete();
  }

  updateParticles(delta);
  updateWeaponRig(delta);
  renderer.render(scene, camera);
}

function updateTimers(delta: number) {
  game.attackTimer = Math.max(0, game.attackTimer - delta);
  game.damageFlashTimer = Math.max(0, game.damageFlashTimer - delta);
  game.messageTimer = Math.max(0, game.messageTimer - delta);
  game.combatGraceTimer = Math.max(0, game.combatGraceTimer - delta);
  game.playerDamageCooldown = Math.max(0, game.playerDamageCooldown - delta);
  if (game.reloadWeaponId) {
    game.reloadTimer = Math.max(0, game.reloadTimer - delta);
    if (game.reloadTimer <= 0) {
      game.ammo[game.reloadWeaponId] = currentMagazineSize(game.reloadWeaponId);
      game.reloadWeaponId = null;
      game.reloadDuration = 0;
      showToast("Reloaded.");
    }
    updateHud();
  }
  const previousShopCooldown = game.shopStartCooldownTimer;
  game.shopStartCooldownTimer = Math.max(0, game.shopStartCooldownTimer - delta);
  if (game.phase === "shop" && (previousShopCooldown > 0 || game.shopStartCooldownTimer > 0)) {
    updateStartWaveButton();
  }

  hud.damageVignette.classList.toggle("visible", game.damageFlashTimer > 0);
  if (game.messageTimer <= 0) {
    hud.statusToast.classList.remove("visible");
  }
}

function updateTouchLook(delta: number) {
  if (!isTouchControlsEnabled() || touchLookVector.lengthSq() < 0.0001) return;
  updateLook(touchLookVector.x * delta * 820, touchLookVector.y * delta * 720);
}

function tryJump() {
  if (!playerGrounded) return;
  playerVerticalVelocity = jumpVelocity;
  playerGrounded = false;
}

function updatePlayer(delta: number) {
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  right.crossVectors(forward, camera.up).normalize();

  moveIntent.set(0, 0, 0);
  if (keys.has("KeyW")) moveIntent.add(forward);
  if (keys.has("KeyS")) moveIntent.sub(forward);
  if (keys.has("KeyD")) moveIntent.add(right);
  if (keys.has("KeyA")) moveIntent.sub(right);
  if (touchMoveVector.lengthSq() > 0.0001) {
    moveIntent.addScaledVector(forward, -touchMoveVector.y);
    moveIntent.addScaledVector(right, touchMoveVector.x);
  }
  if (moveIntent.lengthSq() > 0) moveIntent.normalize();

  const touchSprint = touchMoveVector.lengthSq() > 0.64;
  const targetSpeed = keys.has("ShiftLeft") || keys.has("ShiftRight") || touchSprint ? currentSprintSpeed() : currentWalkSpeed();
  playerVelocity.lerp(moveIntent.multiplyScalar(targetSpeed), Math.min(1, delta * 12));
  if (keys.has("Space")) tryJump();

  camera.position.addScaledVector(playerVelocity, delta);
  playerVerticalVelocity -= gravity * delta;
  camera.position.y += playerVerticalVelocity * delta;
  if (camera.position.y <= playerHeight) {
    camera.position.y = playerHeight;
    playerVerticalVelocity = 0;
    playerGrounded = true;
  }

  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -arenaHalfSize + playerRadius + 1.2, arenaHalfSize - playerRadius - 1.2);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -arenaHalfSize + playerRadius + 1.2, arenaHalfSize - playerRadius - 1.2);
  resolvePositionAgainstObstacles(camera.position, playerRadius);
  resolvePlayerChickenCollisions();
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -arenaHalfSize + playerRadius + 1.2, arenaHalfSize - playerRadius - 1.2);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -arenaHalfSize + playerRadius + 1.2, arenaHalfSize - playerRadius - 1.2);
  if (playerGrounded) {
    camera.position.y = playerHeight + Math.sin(clock.elapsedTime * 9) * Math.min(playerVelocity.length() / 40, 0.045);
  }
}

function faceChickenAt(chicken: Chicken, target: THREE.Vector3) {
  const dx = target.x - chicken.group.position.x;
  const dz = target.z - chicken.group.position.z;
  if (dx * dx + dz * dz < 0.0001) return;

  chicken.group.rotation.x = 0;
  chicken.group.rotation.y = Math.atan2(-dx, -dz);
}

function chickenRadius(chicken: Chicken) {
  return 0.78 * chicken.group.scale.x;
}

function resolvePositionAgainstObstacles(position: THREE.Vector3, radius: number) {
  for (const collider of obstacleColliders) {
    resolveCircleBox(position, radius, collider);
  }
}

function circleIntersectsObstacles(position: THREE.Vector3, radius: number) {
  return obstacleColliders.some((collider) => circleIntersectsBox(position, radius, collider));
}

function circleIntersectsBox(position: THREE.Vector3, radius: number, collider: BoxCollider) {
  const closestX = THREE.MathUtils.clamp(position.x, collider.x - collider.halfX, collider.x + collider.halfX);
  const closestZ = THREE.MathUtils.clamp(position.z, collider.z - collider.halfZ, collider.z + collider.halfZ);
  const dx = position.x - closestX;
  const dz = position.z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

function raycastObstacleDistance(origin: THREE.Vector3, direction: THREE.Vector3, range: number) {
  let nearest: number | undefined;

  for (const collider of obstacleColliders) {
    const distance = raycastBox2D(origin, direction, collider);
    if (distance === undefined || distance > range) continue;
    if (nearest === undefined || distance < nearest) nearest = distance;
  }

  return nearest;
}

function raycastBox2D(origin: THREE.Vector3, direction: THREE.Vector3, collider: BoxCollider) {
  const minX = collider.x - collider.halfX;
  const maxX = collider.x + collider.halfX;
  const minZ = collider.z - collider.halfZ;
  const maxZ = collider.z + collider.halfZ;
  let tMin = 0;
  let tMax = Number.POSITIVE_INFINITY;

  if (Math.abs(direction.x) < 0.0001) {
    if (origin.x < minX || origin.x > maxX) return undefined;
  } else {
    const tx1 = (minX - origin.x) / direction.x;
    const tx2 = (maxX - origin.x) / direction.x;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  }

  if (Math.abs(direction.z) < 0.0001) {
    if (origin.z < minZ || origin.z > maxZ) return undefined;
  } else {
    const tz1 = (minZ - origin.z) / direction.z;
    const tz2 = (maxZ - origin.z) / direction.z;
    tMin = Math.max(tMin, Math.min(tz1, tz2));
    tMax = Math.min(tMax, Math.max(tz1, tz2));
  }

  if (tMax < tMin || tMax < 0) return undefined;
  return tMin >= 0 ? tMin : tMax;
}

function resolveCircleBox(position: THREE.Vector3, radius: number, collider: BoxCollider) {
  const closestX = THREE.MathUtils.clamp(position.x, collider.x - collider.halfX, collider.x + collider.halfX);
  const closestZ = THREE.MathUtils.clamp(position.z, collider.z - collider.halfZ, collider.z + collider.halfZ);
  let dx = position.x - closestX;
  let dz = position.z - closestZ;
  let distanceSq = dx * dx + dz * dz;

  if (distanceSq >= radius * radius) return;

  if (distanceSq < 0.0001) {
    const left = Math.abs(position.x - (collider.x - collider.halfX));
    const rightSide = Math.abs(collider.x + collider.halfX - position.x);
    const top = Math.abs(position.z - (collider.z - collider.halfZ));
    const bottom = Math.abs(collider.z + collider.halfZ - position.z);
    const smallest = Math.min(left, rightSide, top, bottom);

    if (smallest === left) {
      dx = -1;
      dz = 0;
      distanceSq = 1;
    } else if (smallest === rightSide) {
      dx = 1;
      dz = 0;
      distanceSq = 1;
    } else if (smallest === top) {
      dx = 0;
      dz = -1;
      distanceSq = 1;
    } else {
      dx = 0;
      dz = 1;
      distanceSq = 1;
    }
  }

  const distance = Math.sqrt(distanceSq);
  const push = radius - distance;
  position.x += (dx / distance) * push;
  position.z += (dz / distance) * push;
}

function resolvePlayerChickenCollisions() {
  for (const chicken of game.chickens) {
    if (!chicken.alive) continue;

    const minDistance = playerRadius + chickenRadius(chicken);
    const dx = camera.position.x - chicken.group.position.x;
    const dz = camera.position.z - chicken.group.position.z;
    let distanceSq = dx * dx + dz * dz;
    if (distanceSq >= minDistance * minDistance) continue;

    if (distanceSq < 0.0001) {
      camera.position.x += minDistance;
      continue;
    }

    const distance = Math.sqrt(distanceSq);
    const push = minDistance - distance;
    camera.position.x += (dx / distance) * push;
    camera.position.z += (dz / distance) * push;
  }
}

function updateChickens(delta: number) {
  const playerPosition = camera.position;

  for (const chicken of game.chickens) {
    if (!chicken.alive) continue;

    chicken.attackTimer = Math.max(0, chicken.attackTimer - delta);
    chicken.shootTimer = Math.max(0, chicken.shootTimer - delta);

    tmpVec.copy(playerPosition);
    tmpVec.y = 0;
    tmpVec.sub(chicken.group.position);
    const distance = tmpVec.length();
    const direction = distance > 0.001 ? tmpVec.multiplyScalar(1 / distance) : tmpVec.set(0, 0, 1);
    const desiredDistance = chicken.gear === "pistol" || chicken.gear === "rifle" ? 9.5 : 1.55;
    const shouldAdvance = distance > desiredDistance;
    const shouldRetreat = (chicken.gear === "pistol" || chicken.gear === "rifle") && distance < 5.5;

    if (shouldAdvance) {
      chicken.velocity.lerp(direction.clone().multiplyScalar(chicken.speed), Math.min(1, delta * 5));
    } else if (shouldRetreat) {
      chicken.velocity.lerp(direction.clone().multiplyScalar(-chicken.speed * 0.8), Math.min(1, delta * 4));
    } else {
      const strafe = new THREE.Vector3(-direction.z, 0, direction.x).multiplyScalar(Math.sin(clock.elapsedTime * 1.8 + chicken.id) * 1.2);
      chicken.velocity.lerp(strafe, Math.min(1, delta * 4));
    }

    chicken.group.position.addScaledVector(chicken.velocity, delta);
    chicken.group.position.x = THREE.MathUtils.clamp(chicken.group.position.x, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
    chicken.group.position.z = THREE.MathUtils.clamp(chicken.group.position.z, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
    resolvePositionAgainstObstacles(chicken.group.position, chickenRadius(chicken));
    chicken.group.position.x = THREE.MathUtils.clamp(chicken.group.position.x, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
    chicken.group.position.z = THREE.MathUtils.clamp(chicken.group.position.z, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
    faceChickenAt(chicken, playerPosition);
    chicken.group.rotation.z = Math.sin(clock.elapsedTime * 14 + chicken.bobSeed) * 0.035;
    chicken.body.position.y = 0.78 + Math.sin(clock.elapsedTime * 11 + chicken.bobSeed) * 0.075;
    chicken.head.rotation.x = Math.sin(clock.elapsedTime * 9 + chicken.bobSeed) * 0.1;

    if (game.combatGraceTimer <= 0 && distance < (chicken.gear === "knife" ? 2.1 : 1.55) && chicken.attackTimer <= 0) {
      chicken.attackTimer = chicken.attackCooldown;
      if (damagePlayer(chicken.damage, chicken.gear === "knife" ? "A chicken shanked you." : "Pecked. Financially and physically.")) {
        spawnImpact(playerPosition.clone().add(new THREE.Vector3(0, -0.6, 0)), 4, 0xef476f);
      }
    }

    if ((chicken.gear === "pistol" || chicken.gear === "rifle") && distance < 24 && chicken.shootTimer <= 0) {
      chicken.shootTimer = chicken.gear === "rifle" ? 0.68 : 1.18;
      fireEnemyProjectile(chicken, direction);
    }
  }

  resolveChickenSeparation();
}

function resolveChickenSeparation() {
  for (let i = 0; i < game.chickens.length; i += 1) {
    const a = game.chickens[i];
    if (!a?.alive) continue;

    for (let j = i + 1; j < game.chickens.length; j += 1) {
      const b = game.chickens[j];
      if (!b?.alive) continue;

      const minDistance = chickenRadius(a) + chickenRadius(b);
      let dx = a.group.position.x - b.group.position.x;
      let dz = a.group.position.z - b.group.position.z;
      let distanceSq = dx * dx + dz * dz;
      if (distanceSq >= minDistance * minDistance) continue;

      if (distanceSq < 0.0001) {
        const angle = ((a.id * 12.9898 + b.id * 78.233) % 1) * Math.PI * 2;
        dx = Math.cos(angle);
        dz = Math.sin(angle);
        distanceSq = 1;
      }

      const distance = Math.sqrt(distanceSq);
      const push = (minDistance - distance) * 0.5;
      const nx = dx / distance;
      const nz = dz / distance;
      a.group.position.x += nx * push;
      a.group.position.z += nz * push;
      b.group.position.x -= nx * push;
      b.group.position.z -= nz * push;

      a.velocity.x += nx * 0.25;
      a.velocity.z += nz * 0.25;
      b.velocity.x -= nx * 0.25;
      b.velocity.z -= nz * 0.25;
    }
  }

  for (const chicken of game.chickens) {
    if (!chicken.alive) continue;
    resolvePositionAgainstObstacles(chicken.group.position, chickenRadius(chicken));
    chicken.group.position.x = THREE.MathUtils.clamp(chicken.group.position.x, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
    chicken.group.position.z = THREE.MathUtils.clamp(chicken.group.position.z, -arenaHalfSize + 1.5, arenaHalfSize - 1.5);
  }
}

function fireEnemyProjectile(chicken: Chicken, directionToPlayer: THREE.Vector3) {
  const geometry = new THREE.SphereGeometry(chicken.gear === "rifle" ? 0.075 : 0.095, 12, 10);
  const bullet = new THREE.Mesh(geometry, materials.enemyBullet);
  bullet.position.copy(chicken.group.position).add(new THREE.Vector3(0, 1.1, 0)).add(directionToPlayer.clone().multiplyScalar(0.8));
  bullet.castShadow = false;

  const spread = chicken.gear === "rifle" ? 0.045 : 0.08;
  const velocity = directionToPlayer
    .clone()
    .add(new THREE.Vector3((Math.random() - 0.5) * spread, 0.02 + Math.random() * spread, (Math.random() - 0.5) * spread))
    .normalize()
    .multiplyScalar(chicken.gear === "rifle" ? 24 : 18);

  scene.add(bullet);
  game.projectiles.push({
    mesh: bullet,
    velocity,
    damage: chicken.damage,
    life: 2.2,
    fromEnemy: true,
  });
}

function updateProjectiles(delta: number) {
  const playerPosition = camera.position;

  for (let i = game.projectiles.length - 1; i >= 0; i -= 1) {
    const projectile = game.projectiles[i];
    if (!projectile) continue;

    projectile.life -= delta;
    projectile.mesh.position.addScaledVector(projectile.velocity, delta);

    if (circleIntersectsObstacles(projectile.mesh.position, 0.08)) {
      spawnImpact(projectile.mesh.position, 4, projectile.fromEnemy ? 0xef476f : 0xd8e2ec);
      scene.remove(projectile.mesh);
      game.projectiles.splice(i, 1);
      continue;
    }

    if (projectile.fromEnemy && projectile.mesh.position.distanceTo(playerPosition) < 0.72) {
      if (damagePlayer(projectile.damage, "The coop has entered its ballistic era.")) {
        spawnImpact(projectile.mesh.position, 8, 0xef476f);
      }
      scene.remove(projectile.mesh);
      game.projectiles.splice(i, 1);
      continue;
    }

    if (
      projectile.life <= 0 ||
      Math.abs(projectile.mesh.position.x) > arenaHalfSize + 4 ||
      Math.abs(projectile.mesh.position.z) > arenaHalfSize + 4
    ) {
      scene.remove(projectile.mesh);
      game.projectiles.splice(i, 1);
    }
  }
}

function attack() {
  if (game.attackTimer > 0 || game.phase !== "combat") return;

  const weapon = weapons[game.weaponId];
  if (weapon.kind === "gun") {
    const gunId = game.weaponId as GunWeaponId;
    if (game.reloadWeaponId === gunId) return;
    if (game.ammo[gunId] <= 0) {
      startReload();
      return;
    }
    game.ammo[gunId] -= 1;
  }

  game.attackTimer = weapon.cooldown;
  game.weaponKick = 1;
  statsService.recordAttack();

  if (weapon.kind === "melee") {
    performMeleeAttack(weapon);
  } else {
    performGunAttack(weapon);
    if (isGunWeaponId(game.weaponId) && game.ammo[game.weaponId] <= 0) {
      startReload();
    }
  }
  updateHud();
}

function isGunWeaponId(id: WeaponId): id is GunWeaponId {
  return id === "pistol" || id === "shotgun" || id === "rifle";
}

function startReload() {
  if (game.phase !== "combat" || !isGunWeaponId(game.weaponId)) return false;
  if (game.reloadWeaponId) return false;

  const weapon = weapons[game.weaponId];
  const magazineSize = currentMagazineSize(game.weaponId);
  if (game.ammo[game.weaponId] >= magazineSize) return false;

  game.reloadWeaponId = game.weaponId;
  game.reloadDuration = currentReloadTime(weapon);
  game.reloadTimer = game.reloadDuration;
  showToast(`${weapon.name} reloading.`);
  updateHud();
  return true;
}

function performMeleeAttack(weapon: Weapon) {
  const origin = camera.getWorldPosition(new THREE.Vector3());
  camera.getWorldDirection(forward);

  let bestChicken: Chicken | undefined;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const chicken of game.chickens) {
    if (!chicken.alive) continue;
    const target = chicken.group.position.clone().add(new THREE.Vector3(0, 0.95, 0));
    tmpVec.copy(target).sub(origin);
    const distance = tmpVec.length();
    const angle = forward.angleTo(tmpVec.normalize());

    if (distance <= weapon.range && angle < 0.72 && distance + angle * 3 < bestScore) {
      bestScore = distance + angle * 3;
      bestChicken = chicken;
    }
  }

  if (!bestChicken) {
    showToast(game.weaponId === "fists" ? "You punched the air with conviction." : "Stylish miss. No witnesses survived to review it.");
    return;
  }

  const damage = (weapon.damage + Math.random() * 8) * playerDamageMultiplier();
  hurtChicken(bestChicken, damage, forward.clone().multiplyScalar(4.8));
  spawnImpact(bestChicken.group.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 13, 0xfff3d0);
}

function performGunAttack(weapon: Weapon) {
  const origin = camera.getWorldPosition(new THREE.Vector3());
  camera.getWorldDirection(forward);
  const pellets = weapon.pellets ?? 1;
  let hitAny = false;

  for (let i = 0; i < pellets; i += 1) {
    const spread = weapon.spread ?? 0;
    const shotDirection = forward
      .clone()
      .add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread))
      .normalize();

    raycaster.set(origin, shotDirection);
    raycaster.far = weapon.range;
    const targets = game.chickens
      .filter((chicken) => chicken.alive)
      .flatMap((chicken) => [chicken.head, chicken.body]);
    const hits = raycaster.intersectObjects(targets, false);
    const hit = hits[0];
    const obstacleDistance = raycastObstacleDistance(origin, shotDirection, weapon.range);

    if (obstacleDistance !== undefined && (!hit || obstacleDistance < hit.distance)) {
      hitAny = true;
      spawnTracer(origin, shotDirection, obstacleDistance);
      spawnImpact(origin.clone().add(shotDirection.clone().multiplyScalar(obstacleDistance)), 5, 0xd8e2ec);
    } else if (hit) {
      const chicken = game.chickens.find((candidate) => candidate.body === hit.object || candidate.head === hit.object);
      if (chicken) {
        const isHeadshot = chicken.head === hit.object;
        const damage = (weapon.damage + Math.random() * 5) * playerDamageMultiplier() * (isHeadshot ? 2.25 : 1);
        hitAny = true;
        hurtChicken(chicken, damage, shotDirection.clone().multiplyScalar(3.2));
        if (isHeadshot) {
          showFloatingText("HEADSHOT", hit.point.clone().add(new THREE.Vector3(0, 0.28, 0)), "#f9c74f");
        }
        spawnImpact(hit.point, weapon.id === "shotgun" ? 5 : 9, 0xfff3d0);
      }
    } else {
      spawnTracer(origin, shotDirection, weapon.range);
    }
  }

  if (!hitAny) {
    showToast(game.weaponId === "shotgun" ? "The wall is terrified." : "A clean miss. Morally complicated.");
  }
}

function spawnTracer(origin: THREE.Vector3, direction: THREE.Vector3, range: number) {
  const tracer = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), materials.bullet);
  tracer.position.copy(origin).add(direction.clone().multiplyScalar(1.1));
  scene.add(tracer);
  game.projectiles.push({
    mesh: tracer,
    velocity: direction.clone().multiplyScalar(Math.min(72, range * 1.5)),
    damage: 0,
    life: 0.18,
    fromEnemy: false,
  });
}

function hurtChicken(chicken: Chicken, damage: number, knockback: THREE.Vector3) {
  const damageDealt = Math.min(chicken.health, damage);
  chicken.health -= damage;
  statsService.recordDamage(damageDealt);
  chicken.group.position.add(knockback.multiplyScalar(0.055));
  chicken.body.material = new THREE.MeshStandardMaterial({ color: 0xffc4c4, roughness: 0.62 });
  window.setTimeout(() => {
    if (chicken.alive) chicken.body.material = materials.chickenBody;
  }, 80);

  showFloatingText(`-${Math.ceil(damage)}`, chicken.group.position.clone().add(new THREE.Vector3(0, 1.6, 0)), "#fff8e8");

  if (chicken.health <= 0) {
    killChicken(chicken);
  }
}

function killChicken(chicken: Chicken) {
  chicken.alive = false;
  scene.remove(chicken.group);
  statsService.recordKill(chicken.cashValue);
  game.waveKills += 1;
  game.totalKills += 1;
  game.cash += chicken.cashValue;
  game.waveEarnings += chicken.cashValue;
  game.score += chicken.cashValue * game.wave;

  spawnImpact(chicken.group.position.clone().add(new THREE.Vector3(0, 0.85, 0)), 24, 0xfff3d0);
  showFloatingText(`+${moneyFormat.format(chicken.cashValue)}`, chicken.group.position.clone().add(new THREE.Vector3(0, 1.4, 0)), "#f9c74f");
  updateHud();
}

function spawnImpact(position: THREE.Vector3, count: number, color: number) {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.82,
    emissive: color === 0xef476f ? 0x3a0714 : 0x000000,
    emissiveIntensity: color === 0xef476f ? 0.42 : 0,
  });

  for (let i = 0; i < count; i += 1) {
    const particle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 0.16), material);
    particle.position.copy(position);
    particle.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    const velocity = new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6);
    scene.add(particle);
    game.particles.push({ mesh: particle, velocity, life: 0.7 + Math.random() * 0.35, maxLife: 1 });
  }
}

function updateParticles(delta: number) {
  for (let i = game.particles.length - 1; i >= 0; i -= 1) {
    const particle = game.particles[i];
    if (!particle) continue;

    particle.life -= delta;
    particle.velocity.y -= 9.8 * delta;
    particle.mesh.position.addScaledVector(particle.velocity, delta);
    particle.mesh.rotation.x += delta * 8;
    particle.mesh.rotation.y += delta * 5;

    if (particle.life <= 0 || particle.mesh.position.y < -0.2) {
      scene.remove(particle.mesh);
      game.particles.splice(i, 1);
    }
  }
}

function updateWeaponRig(delta: number) {
  game.weaponKick = THREE.MathUtils.damp(game.weaponKick, 0, 16, delta);
  const swayX = Math.sin(clock.elapsedTime * 2.1) * 0.012;
  const swayY = Math.cos(clock.elapsedTime * 1.7) * 0.01;
  const baseX = game.weaponId === "fists" ? 0 : 0.55;
  const baseZ = game.weaponId === "fists" ? -0.84 : -0.9;
  weaponRig.position.set(baseX + swayX, -0.48 + swayY - game.weaponKick * 0.025, baseZ + game.weaponKick * 0.12);
  weaponRig.rotation.x = -game.weaponKick * 0.18;
  weaponRig.rotation.z = Math.sin(clock.elapsedTime * 1.4) * 0.012;
}

function damagePlayer(amount: number, message: string) {
  if (game.playerDamageCooldown > 0 || game.phase !== "combat") return false;
  game.playerDamageCooldown = 0.42;

  const armorBlock = Math.min(game.armor, amount * 0.65);
  game.armor = Math.max(0, game.armor - armorBlock);
  game.health = Math.max(0, game.health - (amount - armorBlock));
  game.damageFlashTimer = 0.18;
  showToast(message);
  updateHud();

  if (game.health <= 0) {
    game.phase = "gameover";
    if (game.runActive) {
      game.runActive = false;
      statsService.recordRunFinished({ died: true, waveReached: game.wave });
    }
    resetTouchControls();
    releasePointerLock();
    hud.gameOverTitle.textContent = `Flattened on Wave ${numberFormat.format(game.wave)}`;
    hud.gameOverOverlay.classList.remove("hidden");
  }

  return true;
}

function checkWaveComplete() {
  if (game.chickens.some((chicken) => chicken.alive)) return;

  game.phase = "shop";
  resetTouchControls();
  statsService.recordWaveCleared(game.wave);
  game.wave += 1;
  game.health = Math.min(game.maxHealth, game.health + 22);
  game.shopStartCooldownTimer = 1.6;
  releasePointerLock();
  renderShop();
  updateHud();
  hud.shopOverlay.classList.remove("hidden");
}

function renderShop() {
  const previousWave = Math.max(1, game.wave - 1);
  const isFirstShop = game.wave === 1 && game.totalKills === 0;
  hud.shopKicker.textContent = isFirstShop ? "Wave 1" : "Poultry liquidation complete";
  hud.shopTitle.textContent = isFirstShop ? "Cluckback" : `Wave ${numberFormat.format(previousWave)} cleared`;
  hud.waveSummary.innerHTML = isFirstShop
    ? "You are broke, surrounded, and armed with hands. The poultry market opens after the first wave."
    : `${numberFormat.format(game.waveKills)} chickens sold for ${moneyFormat.format(game.waveEarnings)}. Current cash: <strong>${moneyFormat.format(game.cash)}</strong>.`;
  hud.forecast.textContent = nextWaveForecast(game.wave);
  updateStartWaveButton();

  const shopItems = createShopItems();
  hud.shopGrid.innerHTML = "";
  for (const item of shopItems) {
    const isLocked = game.wave < item.unlockWave;
    const isOwned = item.owned?.() ?? false;
    const isActiveWeapon = item.kind === "weapon" && game.weaponId === item.id;
    const canAfford = game.cash >= item.price;
    const card = document.createElement("article");
    card.className = `shop-card${isLocked ? " is-locked" : ""}${isOwned ? " is-owned" : ""}`;
    const priceLabel = item.price === 0 ? "Included" : moneyFormat.format(item.price);
    const statusLabel = isOwned ? item.statusLabel?.() ?? "Full" : item.statusLabel?.() ?? priceLabel;
    card.innerHTML = `
      <header>
        <h2>${item.name}</h2>
        <small>${statusLabel}</small>
      </header>
      <p>${item.description}</p>
    `;

    const button = document.createElement("button");
    button.type = "button";
    if (isLocked) {
      button.textContent = `Unlocks Wave ${numberFormat.format(item.unlockWave)}`;
      button.disabled = true;
    } else if (isActiveWeapon) {
      button.textContent = "Equipped";
      button.disabled = true;
    } else if (isOwned && item.kind === "weapon") {
      button.textContent = "Equip";
      button.addEventListener("click", () => {
        if (equipWeapon(item.id as WeaponId)) {
          renderShop();
          updateHud();
        }
      });
    } else if (isOwned) {
      button.textContent = "Full";
      button.disabled = true;
    } else if (!canAfford) {
      button.textContent = `${priceLabel} Needed`;
      button.disabled = true;
    } else {
      button.textContent = item.buyLabel?.() ?? (item.kind === "weapon" ? "Buy & Equip" : "Buy");
      button.addEventListener("click", () => {
        if (item.buy()) {
          renderShop();
          updateHud();
        }
      });
    }
    card.append(button);
    hud.shopGrid.append(card);
  }
}

function updateStartWaveButton() {
  if (game.shopStartCooldownTimer > 0) {
    hud.startWaveButton.disabled = true;
    hud.startWaveButton.textContent = `Shop opens in ${Math.ceil(game.shopStartCooldownTimer)}`;
    return;
  }

  hud.startWaveButton.disabled = false;
  hud.startWaveButton.textContent = game.wave === 1 ? "Start Wave 1" : `Start Wave ${numberFormat.format(game.wave)}`;
}

function createShopItems(): ShopItem[] {
  const weaponItems: ShopItem[] = (Object.values(weapons).filter((weapon) => weapon.id !== "fists") as Weapon[]).map((weapon) => ({
    id: weapon.id,
    name: weapon.name,
    price: weapon.price,
    kind: "weapon",
    unlockWave: weapon.unlockWave,
    description: weapon.description,
    owned: () => game.ownedWeapons.has(weapon.id),
    buy: () => buyWeapon(weapon.id),
  }));
  const upgradeItems = (Object.values(upgradeDefinitions) as UpgradeDefinition[]).map((upgrade): ShopItem => ({
    id: upgrade.id,
    name: upgrade.name,
    price: upgradePrice(upgrade.id),
    kind: "service",
    unlockWave: upgrade.unlockWave,
    description: upgrade.description,
    statusLabel: () => `Rank ${upgradeRank(upgrade.id)}/${upgrade.maxRank}`,
    buyLabel: () => `Upgrade ${moneyFormat.format(upgradePrice(upgrade.id))}`,
    owned: () => upgradeRank(upgrade.id) >= upgrade.maxRank,
    buy: () => buyUpgrade(upgrade.id),
  }));

  return [
    ...weaponItems,
    ...upgradeItems,
    {
      id: "heal",
      name: "Patch Up",
      price: 80 + game.wave * 18,
      kind: "service",
      unlockWave: 2,
      description: "Restore your health before the next batch gets brave.",
      owned: () => game.health >= game.maxHealth,
      buy: () => {
        const price = 80 + game.wave * 18;
        if (game.cash < price || game.health >= game.maxHealth) return false;
        game.cash -= price;
        game.health = game.maxHealth;
        showToast("Health topped up. The poultry board is disappointed.");
        return true;
      },
    },
    {
      id: "armor",
      name: "Apron Armor",
      price: 130 + game.wave * 26,
      kind: "service",
      unlockWave: 3,
      description: "A reinforced butcher apron for questionable career choices.",
      owned: () => game.armor >= game.maxArmor,
      buy: () => {
        const price = 130 + game.wave * 26;
        if (game.cash < price || game.armor >= game.maxArmor) return false;
        game.cash -= price;
        game.armor = game.maxArmor;
        showToast("Armor stocked. It smells faintly of soup.");
        return true;
      },
    },
  ];
}

function createEmptyUpgradeRanks(): Record<UpgradeId, number> {
  return {
    damageTraining: 0,
    magazineRig: 0,
    combatBoots: 0,
    armorPlating: 0,
  };
}

function upgradeRank(id: UpgradeId) {
  return game.upgrades[id];
}

function upgradePrice(id: UpgradeId) {
  const definition = upgradeDefinitions[id];
  return definition.basePrice + upgradeRank(id) * definition.priceGrowth;
}

function buyUpgrade(id: UpgradeId) {
  const definition = upgradeDefinitions[id];
  const rank = upgradeRank(id);
  if (rank >= definition.maxRank || game.wave < definition.unlockWave) return false;

  const price = upgradePrice(id);
  if (game.cash < price) return false;

  game.cash -= price;
  game.upgrades[id] = rank + 1;
  applyUpgradeEffects(id);
  showToast(`${definition.toast} Rank ${game.upgrades[id]}/${definition.maxRank}.`);
  return true;
}

function applyUpgradeEffects(id: UpgradeId) {
  if (id === "armorPlating") {
    game.maxArmor = currentMaxArmor();
    game.armor = Math.min(game.maxArmor, game.armor + 25);
  }

  if (id === "magazineRig") {
    refillOwnedGunAmmo();
  }
}

function playerDamageMultiplier() {
  return 1 + upgradeRank("damageTraining") * 0.14;
}

function currentMaxArmor() {
  return baseMaxArmor + upgradeRank("armorPlating") * 25;
}

function currentWalkSpeed() {
  return baseWalkSpeed + upgradeRank("combatBoots") * 0.35;
}

function currentSprintSpeed() {
  return baseSprintSpeed + upgradeRank("combatBoots") * 0.48;
}

function currentMagazineSize(id: GunWeaponId) {
  const baseSize = weapons[id].magazineSize ?? 0;
  return baseSize + Math.ceil(baseSize * upgradeRank("magazineRig") * 0.18);
}

function currentReloadTime(weapon: Weapon) {
  return (weapon.reloadTime ?? 1.2) * Math.max(0.62, 1 - upgradeRank("magazineRig") * 0.08);
}

function refillOwnedGunAmmo() {
  for (const id of gunWeaponIds) {
    if (game.ownedWeapons.has(id)) {
      game.ammo[id] = currentMagazineSize(id);
    }
  }
}

function buyWeapon(id: WeaponId) {
  const weapon = weapons[id];
  if (game.cash < weapon.price || game.wave < weapon.unlockWave) return false;
  game.cash -= weapon.price;
  game.ownedWeapons.add(id);
  if (isGunWeaponId(id)) {
    game.ammo[id] = currentMagazineSize(id);
  }
  equipWeapon(id);
  showToast(`${weapon.name} acquired. This will escalate poorly.`);
  return true;
}

function equipWeapon(id: WeaponId) {
  if (!game.ownedWeapons.has(id)) return false;
  game.weaponId = id;
  refreshWeaponModel();
  return true;
}

function nextWaveForecast(wave: number) {
  if (wave === 1) return "Forecast: unarmed chickens, misplaced confidence, no refunds.";
  if (wave === 2) return "Forecast: tougher chickens. Knife sales are suspiciously timely.";
  if (wave === 3) return "Forecast: the chickens have knives now. That seems legally significant.";
  if (wave === 4) return "Forecast: dense flock behavior and one very bad attitude.";
  if (wave === 5) return "Forecast: chickens with pistols. The arms race is no longer a metaphor.";
  if (wave === 6) return "Forecast: bigger flocks, sharper beaks, and terrible muzzle discipline.";
  if (wave === 7) return "Forecast: armored confidence, poultry economics, and loud mistakes.";
  if (wave === 8) return "Forecast: rifle chickens. Somebody taught the coop doctrine.";
  return `Forecast: Wave ${numberFormat.format(wave)} is industrial poultry revenge.`;
}

function waveIntro(wave: number) {
  if (wave === 1) return "Wave 1: fists only. Sell what you survive.";
  if (wave === 3) return "Wave 3: the chickens have knives too.";
  if (wave === 5) return "Wave 5: the chickens have guns. Of course they do.";
  if (wave === 8) return "Wave 8: rifle chickens have entered the spreadsheet.";
  return `Wave ${numberFormat.format(wave)}: hold the line.`;
}

function updateHud() {
  const alive = game.chickens.filter((chicken) => chicken.alive).length;
  hud.waveLabel.textContent = `Wave ${numberFormat.format(game.wave)}`;
  hud.cashText.textContent = moneyFormat.format(game.cash);
  hud.weaponText.textContent = weapons[game.weaponId].name;
  hud.enemyText.textContent = `${numberFormat.format(alive)} chickens`;
  hud.healthText.textContent = `${Math.ceil(game.health)}`;
  hud.armorText.textContent = `${Math.ceil(game.armor)}`;
  hud.healthBar.style.transform = `scaleX(${THREE.MathUtils.clamp(game.health / game.maxHealth, 0, 1)})`;
  hud.armorBar.style.transform = `scaleX(${THREE.MathUtils.clamp(game.armor / game.maxArmor, 0, 1)})`;
  updateAmmoHud();
}

function updateAmmoHud() {
  const weapon = weapons[game.weaponId];
  hud.ammoLabel.textContent = "Ammo";

  if (weapon.kind !== "gun" || !isGunWeaponId(game.weaponId)) {
    hud.ammoText.textContent = "Melee";
    hud.reloadText.textContent = "";
    return;
  }

  const magazineSize = currentMagazineSize(game.weaponId);
  hud.ammoText.textContent = `${game.ammo[game.weaponId]} / ${magazineSize}`;

  if (game.reloadWeaponId === game.weaponId) {
    const progress = game.reloadDuration > 0 ? 1 - game.reloadTimer / game.reloadDuration : 1;
    hud.reloadText.textContent = `Reloading ${Math.round(THREE.MathUtils.clamp(progress, 0, 1) * 100)}%`;
  } else if (game.ammo[game.weaponId] < magazineSize) {
    hud.reloadText.textContent = "Press R";
  } else {
    hud.reloadText.textContent = "";
  }
}

function showToast(message: string) {
  hud.statusToast.textContent = message;
  hud.statusToast.classList.add("visible");
  game.messageTimer = 2.1;
}

function showFloatingText(text: string, worldPosition: THREE.Vector3, color: string) {
  const screenPosition = worldPosition.project(camera);
  const element = document.createElement("div");
  element.className = "floating-text";
  element.textContent = text;
  element.style.color = color;
  element.style.left = `${(screenPosition.x * 0.5 + 0.5) * window.innerWidth}px`;
  element.style.top = `${(-screenPosition.y * 0.5 + 0.5) * window.innerHeight}px`;
  document.body.append(element);
  window.setTimeout(() => element.remove(), 860);
}

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
