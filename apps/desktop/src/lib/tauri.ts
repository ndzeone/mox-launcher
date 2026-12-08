import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  DeviceInfo,
  DownloadTask,
  FavoriteServer,
  InstalledMod,
  Instance,
  JavaInstallation,
  LaunchResult,
  LoaderType,
  LoaderVersionEntry,
  MinecraftVersionEntry,
  ModrinthHit,
  ModrinthInstallPlan,
  MrpackPreview,
  ServerPingResult,
  SystemMemoryInfo,
  VerifyRepairReport,
  WorldBackupInfo,
  WorldInfo,
} from '../types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const desktop = {
  getDeviceInfo: () =>
    isTauriRuntime()
      ? invoke<DeviceInfo>('get_device_info')
      : Promise.resolve({
          deviceId: 'browser-dev-device',
          deviceName: 'Браузер (предпросмотр)',
          platform: 'windows',
          dataDir: '~/Mokh',
        }),

  getSystemMemory: () =>
    isTauriRuntime()
      ? invoke<SystemMemoryInfo>('get_system_memory')
      : Promise.resolve({ totalMb: 16384, availableMb: 10240, recommendedMb: 4096 }),

  getLocalSetting: (key: string) =>
    isTauriRuntime()
      ? invoke<string | null>('get_local_setting', { key })
      : Promise.resolve(localStorage.getItem(`mokh:${key}`)),

  setLocalSetting: (key: string, value: string) =>
    isTauriRuntime()
      ? invoke<void>('set_local_setting', { key, value })
      : Promise.resolve(localStorage.setItem(`mokh:${key}`, value)),

  saveSecret: (key: string, value: string) =>
    isTauriRuntime()
      ? invoke<void>('save_secret', { key, value })
      : Promise.resolve(localStorage.setItem(`mokh_secret:${key}`, value)),

  loadSecret: (key: string) =>
    isTauriRuntime()
      ? invoke<string | null>('load_secret', { key })
      : Promise.resolve(localStorage.getItem(`mokh_secret:${key}`)),

  removeSecret: (key: string) =>
    isTauriRuntime()
      ? invoke<void>('remove_secret', { key })
      : Promise.resolve(localStorage.removeItem(`mokh_secret:${key}`)),

  listInstances: () =>
    isTauriRuntime() ? invoke<Instance[]>('list_instances') : Promise.resolve([]),

  createInstance: (input: {
    id?: string;
    name: string;
    gameVersion: string;
    loader: LoaderType;
    loaderVersion?: string | null;
    selectedAccountId?: string | null;
    ramMb?: number;
  }) => invoke<Instance>('create_instance', { input }),

  updateInstance: (input: {
    id: string;
    name?: string;
    selectedAccountId?: string | null;
    javaPath?: string | null;
    ramMb?: number;
    windowWidth?: number;
    windowHeight?: number;
    jvmArgs?: string;
  }) => invoke<Instance>('update_instance', { input }),

  deleteInstance: (id: string) => invoke<void>('delete_instance', { id }),

  fetchMinecraftVersions: (includeSnapshots: boolean) =>
    invoke<MinecraftVersionEntry[]>('fetch_minecraft_versions', { includeSnapshots }),

  fetchLoaderVersions: (loader: string, gameVersion: string) =>
    invoke<LoaderVersionEntry[]>('fetch_loader_versions', { loader, gameVersion }),

  listJavaInstallations: () =>
    isTauriRuntime()
      ? invoke<JavaInstallation[]>('list_java_installations')
      : Promise.resolve([]),

  getRequiredJavaVersion: (gameVersion: string) =>
    invoke<number>('get_required_java_version', { gameVersion }),

  downloadJavaRuntime: (majorVersion: number) =>
    invoke<JavaInstallation>('download_java_runtime', { majorVersion }),

  probeJavaPath: (path: string) => invoke<JavaInstallation>('probe_java_path', { path }),

  installInstance: (instanceId: string) =>
    invoke<string>('install_instance', { instanceId }),

  cancelDownload: (taskId: string) => invoke<boolean>('cancel_download', { taskId }),

  listDownloadTasks: () =>
    isTauriRuntime()
      ? invoke<DownloadTask[]>('list_download_tasks')
      : Promise.resolve([]),

  verifyAndRepairInstance: (instanceId: string) =>
    invoke<VerifyRepairReport>('verify_and_repair_instance', { instanceId }),

  launchInstance: (
    instanceId: string,
    account: {
      id: string;
      provider: 'microsoft' | 'offline';
      minecraftUsername: string;
      minecraftUuid: string;
    },
    serverAddress?: string | null
  ) =>
    invoke<LaunchResult>('launch_instance', {
      instanceId,
      account,
      serverAddress: serverAddress ?? null,
    }),

  loginMicrosoftAccount: (storageKey: string) =>
    invoke<{
      minecraftUsername: string;
      minecraftUuid: string;
      ownsJavaEdition: boolean;
      externalSubject: string;
    }>('login_microsoft_account', { storageKey }),

  checkMicrosoftLocalAuth: (accountId: string) =>
    isTauriRuntime()
      ? invoke<boolean>('check_microsoft_account_local_auth', { accountId })
      : Promise.resolve(false),

  searchModrinthMods: (query: string, gameVersion: string, loader: string) =>
    invoke<ModrinthHit[]>('search_modrinth_mods', { query, gameVersion, loader }),

  getModrinthInstallPlan: (projectId: string, gameVersion: string, loader: string) =>
    invoke<ModrinthInstallPlan>('get_modrinth_install_plan', {
      projectId,
      gameVersion,
      loader,
    }),

  installModrinthMod: (instanceId: string, projectId: string) =>
    invoke<string[]>('install_modrinth_mod', { instanceId, projectId }),

  listInstalledMods: (instanceId: string) =>
    invoke<InstalledMod[]>('list_installed_mods', { instanceId }),

  previewMrpackFile: (path: string) =>
    invoke<MrpackPreview>('preview_mrpack_file', { path }),

  importMrpackFile: (path: string, customName?: string) =>
    invoke<Instance>('import_mrpack_file', { path, customName: customName ?? null }),

  exportMrpackFile: (instanceId: string, outputPath: string) =>
    invoke<number>('export_mrpack_file', { instanceId, outputPath }),

  listFavoriteServers: () =>
    isTauriRuntime()
      ? invoke<FavoriteServer[]>('list_favorite_servers')
      : Promise.resolve([]),

  saveFavoriteServer: (server: FavoriteServer) =>
    invoke<FavoriteServer>('save_favorite_server', { server }),

  deleteFavoriteServer: (id: string) => invoke<void>('delete_favorite_server', { id }),

  pingServer: (address: string) => invoke<ServerPingResult>('ping_server', { address }),

  listWorlds: (instanceId: string) => invoke<WorldInfo[]>('list_worlds', { instanceId }),

  createWorldBackup: (instanceId: string, worldName: string, reason?: string) =>
    invoke<WorldBackupInfo>('create_world_backup', {
      instanceId,
      worldName,
      reason: reason ?? null,
    }),

  listWorldBackups: (instanceId: string) =>
    invoke<WorldBackupInfo[]>('list_world_backups', { instanceId }),

  restoreWorldBackup: (instanceId: string, backupFilename: string, worldName: string) =>
    invoke<WorldBackupInfo | null>('restore_world_backup', {
      instanceId,
      backupFilename,
      worldName,
    }),

  pickFile: async (title: string, extensions?: string[]): Promise<string | null> => {
    const selected = await open({
      title,
      multiple: false,
      filters: extensions ? [{ name: title, extensions }] : undefined,
    });
    return typeof selected === 'string' ? selected : null;
  },

  pickSaveFile: async (title: string, defaultPath: string, extensions: string[]) => {
    return save({
      title,
      defaultPath,
      filters: [{ name: title, extensions }],
    });
  },

  onDownloadProgress: async (
    handler: (task: DownloadTask) => void
  ): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return () => {};
    return listen<DownloadTask>('download-progress', (e) => handler(e.payload));
  },
};
