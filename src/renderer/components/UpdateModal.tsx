import React, { useEffect, useState } from 'react';
import { X, RefreshCw, Download, CheckCircle2, Sparkles, WifiOff, Play } from 'lucide-react';
import { UpdateCheckResult, UpdateDownloadProgress } from '@shared/types.js';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: UpdateCheckResult | null;
  isChecking: boolean;
  feedUrl: string;
  onUpdateFeedUrl: (url: string) => void;
  onCheckNow: () => void;
  onDismissVersion?: (version: string) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  onClose,
  updateInfo,
  isChecking,
  feedUrl,
  onUpdateFeedUrl,
  onCheckNow,
  onDismissVersion,
}) => {
  const [editingFeed, setEditingFeed] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!window.diffxAPI?.onUpdateDownloadProgress) return;
    const unsub = window.diffxAPI.onUpdateDownloadProgress((prog) => {
      setDownloadProgress(prog);
    });
    return unsub;
  }, []);

  if (!isOpen) return null;

  const isAvailable = Boolean(updateInfo?.updateAvailable);
  const isOffline = updateInfo?.source === 'offline';

  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const handleDownload = async () => {
    const url = updateInfo?.downloadUrl || 'http://10.10.84.22:8097';
    if (window.diffxAPI?.downloadAndInstallUpdate && url.toLowerCase().endsWith('.exe')) {
      setIsDownloading(true);
      setDownloadedFilePath(null);
      setDownloadProgress({ percent: 0, downloadedBytes: 0, totalBytes: 0 });
      setDownloadStatus('Downloading installer from internal server...');
      try {
        const res = await window.diffxAPI.downloadAndInstallUpdate(url);
        if (res.success && res.filePath) {
          setDownloadedFilePath(res.filePath);
          setDownloadStatus(`Download complete! Click "Proceed with Installation" below to install v${updateInfo?.latestVersion}.`);
        } else {
          setDownloadStatus(`Falling back to browser download (${res.error || 'download error'})`);
          await window.diffxAPI?.openExternalUrl?.(url);
        }
      } catch {
        await window.diffxAPI?.openExternalUrl?.(url);
      } finally {
        setIsDownloading(false);
      }
      return;
    }
    if (window.diffxAPI?.openExternalUrl) {
      await window.diffxAPI.openExternalUrl(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleProceedInstall = async () => {
    if (!downloadedFilePath || !window.diffxAPI?.launchDownloadedInstaller) return;
    const res = await window.diffxAPI.launchDownloadedInstaller(downloadedFilePath);
    if (res.success) {
      setDownloadStatus(`Installer launched: ${downloadedFilePath}`);
    } else {
      setDownloadStatus(`Could not launch installer: ${res.error || 'unknown error'}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] select-none">
      <div className="w-full max-w-md bg-white dark:bg-[#141414] border border-neutral-300 dark:border-neutral-800 rounded-lg shadow-2xl overflow-hidden text-xs">
        {/* Title Bar */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#f0f0f0] dark:bg-[#1c1c1c] border-b border-neutral-300 dark:border-neutral-800">
          <div className="flex items-center space-x-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isAvailable ? 'bg-emerald-500 animate-pulse' : isOffline ? 'bg-amber-500' : 'bg-blue-500'
              }`}
            />
            <h3 className="font-bold text-neutral-900 dark:text-neutral-100 text-xs">
              mDiff Software Update Center
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          {isAvailable ? (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start space-x-2.5">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-emerald-900 dark:text-emerald-200">
                  New Update Available: v{updateInfo?.latestVersion}
                  {updateInfo?.buildId ? ` (Build ${updateInfo.buildId})` : ''} — Please download it
                </div>
                <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                  You are currently running <span className="font-mono font-semibold">v{updateInfo?.currentVersion}{updateInfo?.currentBuildId ? ` (Build ${updateInfo.currentBuildId})` : ''}</span>.
                  {updateInfo?.publishedAt && ` Released ${updateInfo.publishedAt}.`}
                </div>
              </div>
            </div>
          ) : isOffline ? (
            <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex items-start space-x-2.5">
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  Internal Update Server Unreachable (Offline Mode)
                </div>
                <div className="text-[11px] text-amber-800 dark:text-amber-300">
                  Running <span className="font-mono font-semibold">v{updateInfo?.currentVersion || '10.5'}</span>. Connect to Mavenir VPN or configure your internal update feed URL below.
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex items-start space-x-2.5">
              <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-blue-900 dark:text-blue-200">
                  mDiff is Up to Date (v{updateInfo?.currentVersion || '10.5'})
                </div>
                <div className="text-[11px] text-blue-800 dark:text-blue-300">
                  You are running the latest verified enterprise release.
                </div>
              </div>
            </div>
          )}

          {updateInfo?.releaseNotes && (
            <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded p-2.5 text-[11px] text-neutral-700 dark:text-neutral-300 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono">
              {updateInfo.releaseNotes}
            </div>
          )}

          {(isDownloading || downloadStatus) && (
            <div className="p-2.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-800 dark:text-blue-200 space-y-1.5">
              <div className="flex items-center justify-between font-medium">
                <span>{downloadStatus}</span>
                {isDownloading && downloadProgress && (
                  <span className="font-mono text-[10px]">
                    {downloadProgress.totalBytes > 0
                      ? `${formatMb(downloadProgress.downloadedBytes)} / ${formatMb(downloadProgress.totalBytes)} (${downloadProgress.percent}%)`
                      : formatMb(downloadProgress.downloadedBytes)}
                  </span>
                )}
              </div>
              {isDownloading && (
                <div className="w-full h-2 bg-blue-200 dark:bg-blue-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${downloadProgress?.percent ?? 0}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Update Feed URL */}
          <div className="pt-1 border-t border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                Internal Update Feed
              </span>
              <button
                onClick={() => setEditingFeed((p) => !p)}
                className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {editingFeed ? 'Done' : 'Configure URL'}
              </button>
            </div>
            {editingFeed ? (
              <input
                type="text"
                value={feedUrl}
                onChange={(e) => onUpdateFeedUrl(e.target.value)}
                placeholder="http://10.10.84.22:8097/version.json"
                className="w-full px-2 py-1 rounded bg-white dark:bg-black border border-neutral-300 dark:border-neutral-700 text-[11px] font-mono text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-blue-500"
              />
            ) : (
              <div className="text-[11px] font-mono text-neutral-500 truncate" title={feedUrl}>
                {feedUrl}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 bg-[#f7f7f7] dark:bg-[#1a1a1a] border-t border-neutral-300 dark:border-neutral-800 flex items-center justify-between">
          <button
            onClick={onCheckNow}
            disabled={isChecking}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-medium transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-500 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? 'Checking...' : 'Check Now'}</span>
          </button>

          <div className="flex items-center space-x-2">
            {isAvailable && onDismissVersion && updateInfo?.latestVersion && !isDownloading && !downloadedFilePath && (
              <button
                onClick={() => onDismissVersion(updateInfo.latestVersion)}
                title="Hide this startup popup (green dot remains in Help menu)"
                className="px-2.5 py-1.5 rounded text-[11px] text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 transition cursor-pointer"
              >
                Don&apos;t show again
              </button>
            )}
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              Close
            </button>
            {isAvailable && downloadedFilePath ? (
              <button
                onClick={handleProceedInstall}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-xs transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Proceed with Installation</span>
              </button>
            ) : isAvailable && (
              <button
                onClick={handleDownload}
                disabled={isDownloading}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-xs transition cursor-pointer disabled:opacity-50"
              >
                <Download className={`w-3.5 h-3.5 ${isDownloading ? 'animate-bounce' : ''}`} />
                <span>
                  {isDownloading
                    ? `Downloading${downloadProgress?.percent ? ` (${downloadProgress.percent}%)` : '...'}`
                    : `Download Update v${updateInfo?.latestVersion}`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
