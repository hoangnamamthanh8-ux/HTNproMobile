import React, { useState } from 'react';
import { Download, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../utils/usePWA';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`flex items-center gap-1 rounded border border-cyan-400/60 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 font-bold cursor-pointer transition-colors ${
          compact ? 'px-2 py-0.5 text-[9.5px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <Download className="w-3 h-3" />
        <span>Cài App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center gap-1 rounded border border-slate-600 bg-slate-800/90 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer ${
            compact ? 'px-2 py-0.5 text-[9.5px]' : 'px-2.5 py-1 text-[11px]'
          }`}
        >
          <Download className="w-3 h-3" />
          <span>Cài iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-cyan-500/40 bg-[#0b1824] p-5 shadow-2xl text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-bold text-white">Cài HTNproX lên iPhone / iPad</h3>
              <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                1. Bấm nút <strong>Chia sẻ (Share)</strong> trên thanh công cụ Safari.<br />
                2. Chọn <strong>Thêm vào Màn hình chính (Add to Home Screen)</strong>.<br />
                3. Mở từ màn hình chính để chạy toàn màn hình không thanh địa chỉ.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-cyan-600 hover:bg-cyan-500 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-3 left-3 z-[90] flex items-center gap-1.5 rounded-full bg-amber-600/95 border border-amber-300/60 px-3 py-1 text-[11px] font-bold text-white shadow-xl">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Ngoại tuyến — Đang dùng dữ liệu bộ nhớ đệm</span>
    </div>
  );
};
