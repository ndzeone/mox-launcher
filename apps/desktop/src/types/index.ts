export type NavSection = 'home' | 'instances' | 'downloads' | 'settings';

export type LoaderType = 'vanilla' | 'fabric' | 'forge' | 'neoforge';

export interface NdzeUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  isPublic: boolean;
  createdAt?: string;
}

export interface DeviceSession {
  id: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  ipAddress: string | null;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface GameAccount {
  id: string;
  provider: 'microsoft' | 'offline';
  label: string;
  minecraftUsername: string;
  minecraftUuid: string;
  externalSubject?: string | null;
  ownsJavaEdition: boolean;
  /** Local-only flag: true if Microsoft account has token in this device's OS keyring */
  confirmedOnDevice?: boolean;
}

export interface Instance {
  id: string;
  name: string;
  gameVersion: string;
  loader: LoaderType;
  loaderVersion: string | null;
  dirPath: string;
  selectedAccountId: string | null;
  javaPath: string | null;
  ramMb: number;
  windowWidth: number;
  windowHeight: number;
  jvmArgs: string;
  installState: 'not_installed' | 'downloading' | 'ready' | 'error';
  lastPlayedAt: string | null;
  createdAt: string;
}

export interface DownloadTask {
  id: string;
  instanceId: string | null;
  title: string;
  stage: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  error: string | null;
  updatedAt: string;
}

export interface FavoriteServer {
  id: string;
  name: string;
  address: string;
  preferredInstanceId: string | null;
}

export interface ServerPingResult {
  online: boolean;
  latencyMs: number | null;
  playersOnline: number | null;
  playersMax: number | null;
  versionName: string | null;
  motd: string | null;
  error: string | null;
}

export interface MinecraftVersionEntry {
  id: string;
  type: string;
  url: string;
  releaseTime: string;
}

export interface LoaderVersionEntry {
  version: string;
  stable: boolean;
}

export interface JavaInstallation {
  path: string;
  majorVersion: number;
  rawVersion: string;
  source: string;
}

export interface SystemMemoryInfo {
  totalMb: number;
  availableMb: number;
  recommendedMb: number;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  platform: string;
  dataDir: string;
}

export interface LaunchResult {
  exitCode: number;
  logPath: string;
  crashed: boolean;
  probableCause: string | null;
  sanitizedReport: string | null;
}

export interface ModrinthHit {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string | null;
  downloads: number;
  author: string;
}

export interface ModrinthInstallPlan {
  projectId: string;
  versionId: string;
  versionNumber: string;
  filename: string;
  downloadUrl: string;
  sha1: string | null;
  requiredDependencies: {
    projectId: string;
    title: string;
    dependencyType: string;
  }[];
}

export interface InstalledMod {
  filename: string;
  sizeBytes: number;
}

export interface MrpackPreview {
  name: string;
  versionId: string;
  summary: string;
  gameVersion: string;
  loader: LoaderType;
  loaderVersion: string | null;
  filesCount: number;
  overridesCount: number;
  totalDownloadBytes: number;
  filePaths: string[];
}

export interface WorldInfo {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface WorldBackupInfo {
  filename: string;
  worldName: string;
  sizeBytes: number;
  createdAt: string;
  path: string;
}

export interface VerifyRepairReport {
  checkedFiles: number;
  repairedFiles: number;
  preservedUserData: boolean;
  message: string;
}
