import React, { useEffect, useRef, useState } from 'react';
import { SetupLinkPanel } from './SetupLinkPanel';

declare global {
  interface Window { HTNproX?: any; }
}

const EXACT_MODULES: Record<string, { src: string; title: string }> = {
  eq: { src: '/modules/auto-feedback-eq.html', title: 'HTNproX Auto Feedback EQ' },
  dynamics: { src: '/modules/dynamics-pro.html', title: 'HTNproX Dynamics' },
  effects: { src: '/modules/reverb-fx.html', title: 'HTNproX Effects' },
  eq32: { src: '/modules/parametric-eq32.html', title: 'HTNproX EQ32' },
  matrix: { src: '/modules/matrix-routing.html', title: 'HTNproX Matrix' },
  setup: { src: '/modules/setup-v3.html', title: 'HTNproX Setup' },
  driverack: { src: '/modules/driverack-dsp.html', title: 'HTNproX Drive Rack' },
};

export function SoftwareScreen(props: any) {
  const { activeTab, selectedCh, onChangeSelectedCh, faderPanel, setupLink } = props;
  const [setupSubTab, setSetupSubTab] = useState<'link' | 'v3'>('link');
  const eqIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isFaderTab = activeTab === 'FADER';
  const activeIframeKey =
    activeTab === 'AUTO NOTCH / EQ' ? 'eq'
    : activeTab === 'DYNAMIC SUPPRESSOR' ? 'dynamics'
    : activeTab === 'EFFECTS RACK' ? 'effects'
    : activeTab === 'PARAMETRIC EQ' ? 'eq32'
    : activeTab === 'MATRIX ROUTING' ? 'matrix'
    : activeTab === 'SETUP' ? 'setup'
    : activeTab === 'DRIVE RACK' ? 'driverack'
    : null;
  const [mounted, setMounted] = useState<Record<string, boolean>>({ eq: true });
  useEffect(() => {
    if (activeIframeKey) setMounted((p) => (p[activeIframeKey] ? p : { ...p, [activeIframeKey]: true }));
  }, [activeIframeKey]);
  useEffect(() => {
    const getApi = () => {
      try { return (eqIframeRef.current?.contentWindow as any)?.HTNproX; } catch { return undefined; }
    };
    window.HTNproX = {
      selectChannel: (ch: number) => {
        const c = Math.max(1, Math.min(12, Math.round(ch)));
        const api = getApi();
        if (api?.selectChannel) return api.selectChannel(c);
        return c;
      },
      getSelectedChannel: () => getApi()?.getSelectedChannel?.() ?? (selectedCh ?? 1),
      getRingingChannel: () => getApi()?.getRingingChannel?.() ?? null,
      version: 'pro-5pack',
    };
  }, [selectedCh]);
  useEffect(() => {
    if (typeof selectedCh !== 'number') return;
    const c = Math.max(1, Math.min(12, Math.round(selectedCh)));
    try {
      const api = (eqIframeRef.current?.contentWindow as any)?.HTNproX;
      if (api?.getSelectedChannel && api.getSelectedChannel() !== c) api.selectChannel(c);
    } catch {}
  }, [selectedCh]);
  const attachEqListeners = () => {
    const win = eqIframeRef.current?.contentWindow as Window | null;
    if (!win) return;
    try {
      const doc = win.document;
      if (!doc.getElementById('htn-mobile-fix')) {
        const st = doc.createElement('style');
        st.id = 'htn-mobile-fix';
        st.textContent = 'html,body{height:auto!important;min-height:100%!important;overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch!important}body *{flex-shrink:0!important}';
        doc.head.appendChild(st);
      }
    } catch {}
    const handleChannel = (ev: Event) => {
      const detail = (ev as CustomEvent<any>).detail;
      if (!detail) return;
      if (typeof detail.selected === 'number' && detail.selected >= 1 && detail.selected <= 12 && detail.selected !== selectedCh && onChangeSelectedCh) {
        onChangeSelectedCh(detail.selected);
      }
      window.dispatchEvent(new CustomEvent('htnprox:channel', { detail }));
    };
    win.removeEventListener('htnprox:channel', handleChannel);
    win.addEventListener('htnprox:channel', handleChannel);
  };
  return (
    <div className="screen-frame relative rounded-md overflow-hidden border border-[#2d404f]/60 flex flex-col w-full h-full min-h-0 text-slate-100">
      {activeTab === 'SETUP' && setupLink && (
        <div className="shrink-0 flex items-center gap-1.5 px-2 py-1
