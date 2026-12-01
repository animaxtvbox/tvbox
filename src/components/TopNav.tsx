import React, { memo, useEffect, useState } from 'react';
import {
  Bookmark,
  Clapperboard,
  Film,
  Maximize2,
  Minimize2,
  Newspaper,
  Radio,
  Search,
  Tv,
  WifiOff,
} from 'lucide-react';
import { appUrl } from '../lib/storage';
import type { AppSection } from '../types';

interface TopNavProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onOpenSearch: () => void;
}

const ANIMAX_LOGO = appUrl('assets/logos/animax-latino.png?v=3');

const NAV_ITEMS: {
  id: AppSection;
  label: string;
  mobileLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'catalogo', label: 'Catálogo', mobileLabel: 'Animes', Icon: Film },
  { id: 'doramas', label: 'Doramas', mobileLabel: 'Doramas', Icon: Clapperboard },
  { id: 'canales', label: 'Canales TV', mobileLabel: 'TV', Icon: Tv },
  { id: 'radios', label: 'Radios', mobileLabel: 'Radios', Icon: Radio },
  { id: 'noticias', label: 'Noticias', mobileLabel: 'Noticias', Icon: Newspaper },
  { id: 'milista', label: 'Mi Lista', mobileLabel: 'Lista', Icon: Bookmark },
  { id: 'offline', label: 'Offline', mobileLabel: 'Offline', Icon: WifiOff },
];

export const TopNav: React.FC<TopNavProps> = memo(({ activeSection, onSelectSection, onOpenSearch }) => {
  const [isAppFullscreen, setIsAppFullscreen] = useState(false);
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsAppFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockLabel(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleAppFullscreen = async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      }
    } catch {
      // ignore browser/iframe fullscreen denial
    }
  };

  return (
    <>
      {/* 10-Foot TV Box Persistent Left Navigation Rail (lg+) */}
      <aside
        data-tv-rail="true"
        aria-label="Navegación TV Box"
        className="group/rail fixed inset-y-0 left-0 z-40 hidden lg:flex w-[84px] hover:w-[224px] focus-within:w-[224px] flex-col justify-between border-r border-white/10 bg-[#0b0b11]/95 py-6 px-3 backdrop-blur-md transition-[width] duration-200 ease-out overflow-hidden"
      >
        <div className="flex flex-col gap-5">
          <button
            type="button"
            onClick={() => onSelectSection('catalogo')}
            aria-label="Animax — Inicio"
            className="flex h-12 items-center gap-3 rounded-xl px-2.5 text-left transition-colors hover:bg-white/5 cursor-pointer shrink-0"
          >
            <img
              src={ANIMAX_LOGO}
              alt="Animax"
              className="h-7 w-10 shrink-0 object-contain"
            />
            <span className="font-display text-base font-bold tracking-tight text-white opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100 whitespace-nowrap">
              Animax TV
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Buscador"
            className="flex min-h-[46px] items-center gap-3.5 rounded-xl bg-rose-600/90 px-3.5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500 cursor-pointer shrink-0"
          >
            <Search className="h-5 w-5 shrink-0" />
            <span className="opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100 whitespace-nowrap">
              Buscador
            </span>
          </button>

          <nav className="flex flex-col gap-1.5" aria-label="Secciones principales">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectSection(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[46px] items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer shrink-0 ${
                    active
                      ? 'bg-white/12 text-white ring-1 ring-rose-500/50'
                      : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
                  }`}
                >
                  <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-rose-500' : ''}`} />
                  <span className="opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100 whitespace-nowrap">
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-2 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={toggleAppFullscreen}
            title={isAppFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa TV'}
            aria-label={isAppFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa TV'}
            className="flex min-h-[44px] items-center gap-3.5 rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
          >
            {isAppFullscreen ? (
              <Minimize2 className="h-5 w-5 shrink-0 text-rose-400" />
            ) : (
              <Maximize2 className="h-5 w-5 shrink-0" />
            )}
            <span className="opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100 whitespace-nowrap">
              {isAppFullscreen ? 'Salir TV Full' : 'Pantalla TV'}
            </span>
          </button>

          <div className="flex items-center justify-center group-hover/rail:justify-between group-focus-within/rail:justify-between px-3 py-1 text-xs text-zinc-400">
            <span className="font-mono-num text-zinc-300">{clockLabel}</span>
            <span className="hidden opacity-0 transition-opacity duration-150 group-hover/rail:inline group-hover/rail:opacity-100 group-focus-within/rail:inline group-focus-within/rail:opacity-100 text-[11px] text-zinc-500 whitespace-nowrap">
              D-Pad Listo
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile & Tablet Top Header (< lg) */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#09090d]/92 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-3 py-2.5 sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={() => onSelectSection('catalogo')}
            aria-label="Animax — Inicio"
            className="flex items-center shrink-0 cursor-pointer"
          >
            <img
              src={ANIMAX_LOGO}
              alt="Animax"
              className="h-7 w-auto object-contain sm:h-8"
            />
          </button>

          <nav className="hidden md:flex items-center gap-5" aria-label="Navegación principal">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-rose-600" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleAppFullscreen}
              title={isAppFullscreen ? 'Salir de pantalla completa' : 'Ver app en pantalla completa'}
              aria-label={isAppFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAppFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isAppFullscreen ? 'Salir' : 'Pantalla completa'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSearch}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Buscador</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar — Thumb-zone navigation (< md) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid h-15 grid-cols-7 items-center border-t border-white/10 bg-[#09090d]/95 backdrop-blur-md md:hidden"
        aria-label="Navegación móvil"
      >
        {NAV_ITEMS.map(({ id, mobileLabel, Icon }) => {
          const active = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectSection(id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-0.5 transition-colors ${
                active ? 'text-rose-500' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-[17px] w-[17px]" />
              <span className="text-[9.5px] font-medium tracking-tight whitespace-nowrap">
                {mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
});
