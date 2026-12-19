export interface AvailableUpdateInfo {
  currentVersion: string;
  version: string;
  notes: string;
  date?: string;
  install: (onProgress: (pct: number) => void) => Promise<void>;
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function checkForAppUpdate(): Promise<AvailableUpdateInfo | null> {
  if (!isTauriRuntime()) {
    return null;
  }

  const { check } = await import("@tauri-apps/plugin-updater");
  const { relaunch } = await import("@tauri-apps/plugin-process");
  const { getVersion } = await import("@tauri-apps/api/app");

  const currentVersion = await getVersion();
  const update = await check();
  if (!update) {
    return null;
  }

  return {
    currentVersion,
    version: update.version,
    notes: update.body ?? "Performance improvements and security updates.",
    date: update.date,
    install: async (onProgress: (pct: number) => void) => {
      let totalBytes = 0;
      let downloadedBytes = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? 0;
          downloadedBytes = 0;
          onProgress(5);
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.round((downloadedBytes / totalBytes) * 100));
            onProgress(pct);
          }
        } else if (event.event === "Finished") {
          onProgress(100);
        }
      });
      await relaunch();
    },
  };
}
