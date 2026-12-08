import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { AuthModal } from './components/AuthModal';
import { AvatarCropModal } from './components/AvatarCropModal';
import { CrashReportModal } from './components/CrashReportModal';
import { CreateInstanceModal } from './components/CreateInstanceModal';
import { ImportMrpackModal } from './components/ImportMrpackModal';
import { Sidebar } from './components/Sidebar';
import { NdzeApiClient, type AuthTokens } from './lib/api';
import { desktop } from './lib/tauri';
import { DownloadsPage } from './pages/DownloadsPage';
import { HomePage } from './pages/HomePage';
import { InstancesPage } from './pages/InstancesPage';
import { SettingsPage } from './pages/SettingsPage';
import type {
  DeviceInfo,
  DeviceSession,
  DownloadTask,
  FavoriteServer,
  GameAccount,
  Instance,
  JavaInstallation,
  LaunchResult,
  LoaderType,
  NavSection,
  NdzeUser,
  ServerPingResult,
  SystemMemoryInfo,
} from './types';

const NDZE_TOKENS_SECRET_KEY = 'ndze_id_tokens';

function deterministicOfflineUuid(nickname: string): string {
  // Fallback client-side display UUID if offline without server;
  // server always computes canonical MD5 UUIDv3 OfflinePlayer:<name>.
  let hash = 0;
  for (let i = 0; i < nickname.length; i++) {
    hash = (hash * 31 + nickname.charCodeAt(i)) >>> 0;
  }
  const hex = hash.toString(16).padStart(8, '0');
  return `${hex}-0000-3000-8000-${hex.padEnd(12, '0').slice(0, 12)}`;
}

export const App: React.FC = () => {
  const [nav, setNav] = useState<NavSection>('home');
  const [apiUrl, setApiUrl] = useState<string>(
    (import.meta.env.VITE_NDZE_API_URL as string | undefined) || 'http://48.102.207.125'
  );
  const apiRef = useRef<NdzeApiClient>(new NdzeApiClient(apiUrl));

  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [memoryInfo, setMemoryInfo] = useState<SystemMemoryInfo>({
    totalMb: 8192,
    availableMb: 4096,
    recommendedMb: 3072,
  });
  const [user, setUser] = useState<NdzeUser | null>(null);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [accounts, setAccounts] = useState<GameAccount[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [downloadTasks, setDownloadTasks] = useState<DownloadTask[]>([]);
  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);
  const [favoriteServers, setFavoriteServers] = useState<FavoriteServer[]>([]);
  const [serverPings, setServerPings] = useState<Record<string, ServerPingResult>>({});
  const [launching, setLaunching] = useState(false);

  // Modals
  const [showAuth, setShowAuth] = useState(false);
  const [showAvatarCrop, setShowAvatarCrop] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showCreateInstance, setShowCreateInstance] = useState(false);
  const [showImportMrpack, setShowImportMrpack] = useState(false);
  const [crashReport, setCrashReport] = useState<LaunchResult | null>(null);

  // Toast
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);
  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const persistTokens = useCallback(async (tokens: AuthTokens | null) => {
    if (tokens) {
      await desktop.saveSecret(NDZE_TOKENS_SECRET_KEY, JSON.stringify(tokens)).catch(() => {});
    } else {
      await desktop.removeSecret(NDZE_TOKENS_SECRET_KEY).catch(() => {});
    }
  }, []);

  const hydrateAccountsLocalStatus = useCallback(async (rawAccounts: GameAccount[]) => {
    const checked = await Promise.all(
      rawAccounts.map(async (acc) => {
        if (acc.provider === 'offline') {
          return { ...acc, confirmedOnDevice: true };
        }
        const ok = await desktop.checkMicrosoftLocalAuth(acc.id).catch(() => false);
        return { ...acc, confirmedOnDevice: ok };
      })
    );
    setAccounts(checked);
    return checked;
  }, []);

  const pullFromNdzeCloud = useCallback(async () => {
    const api = apiRef.current;
    if (!api.tokens) return;
    const [me, sess, remoteAccounts, sync] = await Promise.all([
      api.getMe(),
      api.getSessions(),
      api.getGameAccounts(),
      api.getSync(),
    ]);
    setUser(me);
    setSessions(sess);
    await hydrateAccountsLocalStatus(remoteAccounts);

    // Reconcile synced instances on this device without overwriting local paths or install state
    const localInstances = await desktop.listInstances();
    const localById = new Map(localInstances.map((i) => [i.id, i]));
    for (const remote of sync.instances) {
      if (!localById.has(remote.id)) {
        await desktop
          .createInstance({
            id: remote.id,
            name: remote.name,
            gameVersion: remote.gameVersion,
            loader: remote.loader,
            loaderVersion: remote.loaderVersion,
            selectedAccountId: remote.selectedAccountId,
            ramMb: remote.ramMb,
          })
          .catch(() => {});
      }
    }
    const updatedInstances = await desktop.listInstances();
    setInstances(updatedInstances);
    if (updatedInstances.length > 0 && !selectedInstanceId) {
      setSelectedInstanceId(updatedInstances[0].id);
    }

    // Reconcile favorite servers
    for (const srv of sync.favoriteServers) {
      await desktop.saveFavoriteServer(srv).catch(() => {});
    }
    setFavoriteServers(await desktop.listFavoriteServers());
  }, [hydrateAccountsLocalStatus, selectedInstanceId]);

  const pushToNdzeCloud = useCallback(
    async (nextInstances?: Instance[], nextServers?: FavoriteServer[]) => {
      const api = apiRef.current;
      if (!api.tokens) return;
      const insts = nextInstances ?? instances;
      const srvs = nextServers ?? favoriteServers;
      await api
        .putSync({
          instances: insts.map((i) => ({
            id: i.id,
            name: i.name,
            gameVersion: i.gameVersion,
            loader: i.loader,
            loaderVersion: i.loaderVersion,
            selectedAccountId: i.selectedAccountId,
            ramMb: i.ramMb,
            windowWidth: i.windowWidth,
            windowHeight: i.windowHeight,
            lastPlayedAt: i.lastPlayedAt,
          })),
          favoriteServers: srvs,
          preferences: {},
        })
        .catch(() => {});
    },
    [instances, favoriteServers]
  );

  // Initial boot
  useEffect(() => {
    apiRef.current.onTokensUpdated = (t) => {
      void persistTokens(t);
    };

    let unlisten: (() => void) | null = null;
    (async () => {
      const savedUrl = await desktop.getLocalSetting('ndze_api_url').catch(() => null);
      if (savedUrl) {
        setApiUrl(savedUrl);
        apiRef.current.baseUrl = savedUrl.replace(/\/$/, '');
      }

      const [dev, mem, javas, insts, tasks, srvs] = await Promise.all([
        desktop.getDeviceInfo(),
        desktop.getSystemMemory(),
        desktop.listJavaInstallations(),
        desktop.listInstances(),
        desktop.listDownloadTasks(),
        desktop.listFavoriteServers(),
      ]);

      setDeviceInfo(dev);
      setMemoryInfo(mem);
      setJavaList(javas);
      setInstances(insts);
      if (insts.length > 0) setSelectedInstanceId(insts[0].id);
      setDownloadTasks(tasks);
      setFavoriteServers(srvs);

      // Restore NDZE ID session from OS keyring if available
      const rawTokens = await desktop.loadSecret(NDZE_TOKENS_SECRET_KEY).catch(() => null);
      if (rawTokens) {
        try {
          apiRef.current.tokens = JSON.parse(rawTokens) as AuthTokens;
          await pullFromNdzeCloud();
        } catch {
          apiRef.current.tokens = null;
        }
      } else {
        // Load offline-only local accounts if user hasn't signed in to NDZE ID yet
        const localAccRaw = await desktop.getLocalSetting('local_accounts').catch(() => null);
        if (localAccRaw) {
          try {
            setAccounts(JSON.parse(localAccRaw));
          } catch {}
        }
      }

      unlisten = await desktop.onDownloadProgress((task) => {
        setDownloadTasks((prev) => {
          const rest = prev.filter((t) => t.id !== task.id);
          return [task, ...rest];
        });
        if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
          desktop.listInstances().then(setInstances).catch(() => {});
        }
      });
    })();

    return () => {
      unlisten?.();
    };
  }, []);

  const handleChangeApiUrl = (url: string) => {
    setApiUrl(url);
    apiRef.current.baseUrl = url.replace(/\/$/, '');
    void desktop.setLocalSetting('ndze_api_url', url);
  };

  const handleLogin = async (email: string, password: string) => {
    const dev = deviceInfo ?? (await desktop.getDeviceInfo());
    await apiRef.current.login({
      email,
      password,
      deviceId: dev.deviceId,
      deviceName: dev.deviceName,
      platform: dev.platform,
    });
    await pullFromNdzeCloud();
    notify('Вы вошли в NDZE ID. Профиль и аккаунты синхронизированы.');
  };

  const handleRegister = async (
    email: string,
    password: string,
    username: string,
    displayName: string
  ) => {
    const dev = deviceInfo ?? (await desktop.getDeviceInfo());
    await apiRef.current.register({
      email,
      password,
      username,
      displayName,
      deviceId: dev.deviceId,
      deviceName: dev.deviceName,
      platform: dev.platform,
    });
    await pullFromNdzeCloud();
    notify('Учётная запись NDZE ID создана.');
  };

  const handleLogout = async () => {
    await apiRef.current.logout().catch(() => {});
    setUser(null);
    setSessions([]);
    setAccounts([]);
    notify('Вы вышли из NDZE ID.');
  };

  const handleAddOfflineAccount = async (label: string, nickname: string) => {
    if (user && apiRef.current.tokens) {
      const created = await apiRef.current.createGameAccount({
        provider: 'offline',
        label,
        minecraftUsername: nickname,
      });
      setAccounts((prev) => [...prev, { ...created, confirmedOnDevice: true }]);
    } else {
      const localAcc: GameAccount = {
        id: `local-${Date.now()}`,
        provider: 'offline',
        label,
        minecraftUsername: nickname,
        minecraftUuid: deterministicOfflineUuid(nickname),
        ownsJavaEdition: false,
        confirmedOnDevice: true,
      };
      const next = [...accounts, localAcc];
      setAccounts(next);
      await desktop.setLocalSetting('local_accounts', JSON.stringify(next));
    }
    notify(`Локальный профиль «${nickname}» добавлен.`);
  };

  const handleAddMicrosoftAccount = async (payload: {
    label: string;
    minecraftUsername: string;
    minecraftUuid: string;
    externalSubject: string;
    ownsJavaEdition: boolean;
    tempStorageKey: string;
  }) => {
    let created: GameAccount;
    if (user && apiRef.current.tokens) {
      created = await apiRef.current.createGameAccount({
        provider: 'microsoft',
        label: payload.label,
        minecraftUsername: payload.minecraftUsername,
        minecraftUuid: payload.minecraftUuid,
        externalSubject: payload.externalSubject,
        ownsJavaEdition: payload.ownsJavaEdition,
      });
    } else {
      created = {
        id: `ms-${Date.now()}`,
        provider: 'microsoft',
        label: payload.label,
        minecraftUsername: payload.minecraftUsername,
        minecraftUuid: payload.minecraftUuid,
        externalSubject: payload.externalSubject,
        ownsJavaEdition: payload.ownsJavaEdition,
      };
    }

    // Move keyring token from tempStorageKey -> created.id
    const raw = await desktop.loadSecret(`ms_account_tokens:${payload.tempStorageKey}`);
    if (raw) {
      await desktop.saveSecret(`ms_account_tokens:${created.id}`, raw);
      await desktop.removeSecret(`ms_account_tokens:${payload.tempStorageKey}`);
    }

    const next = [...accounts, { ...created, confirmedOnDevice: true }];
    setAccounts(next);
    if (!user) {
      await desktop.setLocalSetting('local_accounts', JSON.stringify(next));
    }
    notify(`Аккаунт Microsoft «${payload.minecraftUsername}» привязан.`);
  };

  const handleConfirmMicrosoftAccount = async (acc: GameAccount) => {
    try {
      await desktop.loginMicrosoftAccount(acc.id);
      setAccounts((prev) =>
        prev.map((a) => (a.id === acc.id ? { ...a, confirmedOnDevice: true } : a))
      );
      notify(`Аккаунт «${acc.label}» подтверждён на этом устройстве.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteGameAccount = async (id: string) => {
    if (user && apiRef.current.tokens) {
      await apiRef.current.deleteGameAccount(id);
    }
    await desktop.removeSecret(`ms_account_tokens:${id}`).catch(() => {});
    const next = accounts.filter((a) => a.id !== id);
    setAccounts(next);
    if (!user) {
      await desktop.setLocalSetting('local_accounts', JSON.stringify(next));
    }
    notify('Игровой аккаунт удалён.');
  };

  const handleCreateInstance = async (input: {
    name: string;
    gameVersion: string;
    loader: LoaderType;
    loaderVersion: string | null;
    selectedAccountId: string | null;
    ramMb: number;
  }) => {
    const created = await desktop.createInstance(input);
    const next = [created, ...instances];
    setInstances(next);
    setSelectedInstanceId(created.id);
    await pushToNdzeCloud(next);
    notify(`Сборка «${created.name}» создана.`);
  };

  const handleUpdateInstance = async (patch: {
    id: string;
    name?: string;
    selectedAccountId?: string | null;
    javaPath?: string | null;
    ramMb?: number;
    windowWidth?: number;
    windowHeight?: number;
    jvmArgs?: string;
  }) => {
    const updated = await desktop.updateInstance(patch);
    const next = instances.map((i) => (i.id === updated.id ? updated : i));
    setInstances(next);
    await pushToNdzeCloud(next);
  };

  const handleDeleteInstance = async (id: string) => {
    await desktop.deleteInstance(id);
    const next = instances.filter((i) => i.id !== id);
    setInstances(next);
    setSelectedInstanceId(next[0]?.id ?? null);
    await pushToNdzeCloud(next);
    notify('Сборка удалена.');
  };

  const handleInstallInstance = async (instanceId: string) => {
    try {
      await desktop.installInstance(instanceId);
      const updated = await desktop.listInstances();
      setInstances(updated);
      notify('Файлы игры загружены и проверены. Можно играть!');
    } catch (err) {
      notify(String(err), true);
    }
  };

  const handlePlayInstance = async (instanceId: string, serverAddress?: string) => {
    const inst = instances.find((i) => i.id === instanceId);
    if (!inst) return;
    const acc =
      accounts.find((a) => a.id === inst.selectedAccountId) ?? accounts[0] ?? null;
    if (!acc) {
      setShowAccountModal(true);
      notify('Сначала добавьте игровой аккаунт.', true);
      return;
    }
    if (acc.provider === 'microsoft' && !acc.confirmedOnDevice) {
      notify('Подтвердите этот Microsoft-аккаунт на текущем устройстве.', true);
      return;
    }

    setLaunching(true);
    try {
      const result = await desktop.launchInstance(
        inst.id,
        {
          id: acc.id,
          provider: acc.provider,
          minecraftUsername: acc.minecraftUsername,
          minecraftUuid: acc.minecraftUuid,
        },
        serverAddress
      );
      if (result.crashed) {
        setCrashReport(result);
      } else {
        notify('Сессия Minecraft завершена.');
      }
      setInstances(await desktop.listInstances());
    } catch (err) {
      notify(String(err), true);
    } finally {
      setLaunching(false);
    }
  };

  const activeDownload = useMemo(
    () => downloadTasks.find((t) => t.status === 'running') ?? null,
    [downloadTasks]
  );

  const activeDownloadsCount = useMemo(
    () => downloadTasks.filter((t) => t.status === 'running').length,
    [downloadTasks]
  );

  const handlePingServer = async (srv: FavoriteServer) => {
    const res = await desktop.pingServer(srv.address);
    setServerPings((prev) => ({ ...prev, [srv.id]: res }));
  };

  const handleAddFavoriteServer = async (name: string, address: string) => {
    const srv: FavoriteServer = {
      id: `srv-${Date.now()}`,
      name,
      address,
      preferredInstanceId: selectedInstanceId,
    };
    await desktop.saveFavoriteServer(srv);
    const next = await desktop.listFavoriteServers();
    setFavoriteServers(next);
    await pushToNdzeCloud(undefined, next);
    void handlePingServer(srv);
  };

  const handleDeleteFavoriteServer = async (id: string) => {
    await desktop.deleteFavoriteServer(id);
    const next = await desktop.listFavoriteServers();
    setFavoriteServers(next);
    await pushToNdzeCloud(undefined, next);
  };

  return (
    <div className="app-shell">
      <Sidebar
        active={nav}
        onSelect={setNav}
        user={user}
        activeDownloadsCount={activeDownloadsCount}
        onProfileClick={() => (user ? setNav('settings') : setShowAuth(true))}
      />

      <main className="main-content">
        {nav === 'home' && (
          <HomePage
            instances={instances}
            selectedInstanceId={selectedInstanceId}
            onSelectInstance={setSelectedInstanceId}
            accounts={accounts}
            activeDownload={activeDownload}
            launching={launching}
            favoriteServers={favoriteServers}
            serverPings={serverPings}
            onCreateFirst={() => setShowCreateInstance(true)}
            onSelectAccountForInstance={(instId, accId) =>
              void handleUpdateInstance({ id: instId, selectedAccountId: accId })
            }
            onConfirmMicrosoftAccount={(acc) => void handleConfirmMicrosoftAccount(acc)}
            onInstallInstance={(id) => void handleInstallInstance(id)}
            onCancelDownload={(taskId) => void desktop.cancelDownload(taskId)}
            onPlayInstance={(id, addr) => void handlePlayInstance(id, addr)}
            onPingServer={(srv) => void handlePingServer(srv)}
            onOpenAccountModal={() => setShowAccountModal(true)}
          />
        )}

        {nav === 'instances' && (
          <InstancesPage
            instances={instances}
            selectedInstanceId={selectedInstanceId}
            onSelectInstance={setSelectedInstanceId}
            memoryInfo={memoryInfo}
            javaList={javaList}
            onOpenCreate={() => setShowCreateInstance(true)}
            onOpenImport={() => setShowImportMrpack(true)}
            onUpdateInstance={handleUpdateInstance}
            onDeleteInstance={handleDeleteInstance}
            onInstallInstance={(id) => void handleInstallInstance(id)}
            onPlayInstance={(id) => void handlePlayInstance(id)}
            notify={notify}
          />
        )}

        {nav === 'downloads' && (
          <DownloadsPage
            tasks={downloadTasks}
            onCancel={(id) => void desktop.cancelDownload(id)}
            onRetryInstance={(instId) => void handleInstallInstance(instId)}
          />
        )}

        {nav === 'settings' && (
          <SettingsPage
            user={user}
            sessions={sessions}
            accounts={accounts}
            javaList={javaList}
            deviceInfo={deviceInfo}
            favoriteServers={favoriteServers}
            serverPings={serverPings}
            apiUrl={apiUrl}
            onChangeApiUrl={handleChangeApiUrl}
            onOpenAuth={() => setShowAuth(true)}
            onOpenAvatarCrop={() => setShowAvatarCrop(true)}
            onOpenAddAccount={() => setShowAccountModal(true)}
            onUpdateProfile={async (patch) => {
              const updated = await apiRef.current.updateProfile(patch);
              setUser(updated);
            }}
            onLogout={handleLogout}
            onSyncNow={async () => {
              await pushToNdzeCloud();
              await pullFromNdzeCloud();
              notify('Синхронизация завершена.');
            }}
            onRevokeSession={async (id) => {
              await apiRef.current.revokeSession(id);
              const sess = await apiRef.current.getSessions();
              setSessions(sess);
              notify('Сессия устройства завершена.');
            }}
            onDeleteGameAccount={handleDeleteGameAccount}
            onConfirmMicrosoftAccount={handleConfirmMicrosoftAccount}
            onRefreshJava={async () => {
              setJavaList(await desktop.listJavaInstallations());
            }}
            onAddFavoriteServer={handleAddFavoriteServer}
            onDeleteFavoriteServer={handleDeleteFavoriteServer}
            onPingServer={handlePingServer}
            notify={notify}
          />
        )}
      </main>

      {showAuth && (
        <AuthModal
          apiUrl={apiUrl}
          onChangeApiUrl={handleChangeApiUrl}
          onLogin={handleLogin}
          onRegister={handleRegister}
          onClose={() => setShowAuth(false)}
        />
      )}

      {showAvatarCrop && (
        <AvatarCropModal
          onClose={() => setShowAvatarCrop(false)}
          onSave={async (blob) => {
            const res = await apiRef.current.uploadAvatar(blob, 'avatar.png');
            setUser((prev) => (prev ? { ...prev, avatarUrl: res.avatarUrl } : prev));
            notify('Аватар обновлён.');
          }}
        />
      )}

      {showAccountModal && (
        <AccountModal
          onAddOffline={handleAddOfflineAccount}
          onAddMicrosoft={handleAddMicrosoftAccount}
          onClose={() => setShowAccountModal(false)}
        />
      )}

      {showCreateInstance && (
        <CreateInstanceModal
          accounts={accounts}
          recommendedRamMb={memoryInfo.recommendedMb}
          onCreate={handleCreateInstance}
          onClose={() => setShowCreateInstance(false)}
        />
      )}

      {showImportMrpack && (
        <ImportMrpackModal
          onImported={async (inst) => {
            const next = await desktop.listInstances();
            setInstances(next);
            setSelectedInstanceId(inst.id);
            await pushToNdzeCloud(next);
            notify(`Сборка «${inst.name}» импортирована из .mrpack.`);
          }}
          onClose={() => setShowImportMrpack(false)}
        />
      )}

      {crashReport && (
        <CrashReportModal
          report={crashReport}
          onClose={() => setCrashReport(null)}
        />
      )}

      {toast && (
        <div
          className={`toast ${toast.isError ? 'error' : ''}`}
          role="status"
          aria-live="polite"
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
};
