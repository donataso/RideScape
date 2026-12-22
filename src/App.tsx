// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Bike, Bluetooth, Heart, History, Menu, Route as RouteIcon, Settings, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useFullscreen } from '@/app/fullscreen';
import { listenNavigation, pushHash, useBackClose } from '@/app/history';
import { useApp, useResolvedTheme } from '@/app/hooks';
import { store } from '@/app/store';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { ActivitiesScreen } from '@/screens/activities';
import { DevicesScreen } from '@/screens/devices';
import { RideScreen } from '@/screens/ride';
import { RoutesScreen } from '@/screens/routes';
import { SettingsScreen } from '@/screens/settings';

type Tab = 'ride' | 'routes' | 'activities' | 'devices' | 'settings';

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'ride', label: 'Ride', icon: Bike },
  { id: 'routes', label: 'Routes', icon: RouteIcon },
  { id: 'activities', label: 'Activities', icon: History },
  { id: 'devices', label: 'Devices', icon: Bluetooth },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function SupportLinks({ className }: { className?: string }) {
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener" className="text-foreground underline-offset-4 hover:underline">
      {label}
    </a>
  );
  return (
    <div className={cn('flex flex-col gap-1 text-xs text-muted-foreground', className)}>
      <div>By {link('https://github.com/donataso', 'Donatas Olsevičius')}</div>
      <div>
        <span aria-hidden="true" className="text-red-500">
          ♥
        </span>{' '}
        Support: {link('http://paypal.me/donataso', 'PayPal')} · {link('https://github.com/sponsors/donataso', 'GitHub')}
      </div>
    </div>
  );
}

function SupportButton() {
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  aria-label="Support the project"
                  className="mt-auto flex justify-center rounded-lg py-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground short:py-1.5"
                />
              }
            />
          }
        >
          <Heart className="size-5 short:size-4.5" />
        </TooltipTrigger>
        <TooltipContent side="right">Support the project</TooltipContent>
      </Tooltip>
      <PopoverContent side="right" align="end" className="w-auto">
        <SupportLinks />
      </PopoverContent>
    </Popover>
  );
}

const DETAIL_TABS: Tab[] = ['ride', 'routes', 'activities', 'devices'];

interface Location {
  tab: Tab;
  /** Detail page of a route, activity or device. */
  id?: string;
}

const hashOf = ({ tab, id }: Location) => `#/${tab}${id ? `/${encodeURIComponent(id)}` : ''}`;
function locationOf(hash: string): Location {
  const [, name, id] = hash.split('/');
  const tab = TABS.find((t) => t.id === name)?.id ?? 'ride';
  return { tab, id: id && DETAIL_TABS.includes(tab) ? decodeURIComponent(id) : undefined };
}

export function App() {
  const app = useApp();
  const theme = useResolvedTheme(app.theme);
  const [loc, setLoc] = useState<Location>(() => locationOf(location.hash));
  const { tab } = loc;
  /** A detail page opened in the app has its list as the previous history entry. */
  const detailPushed = useRef(false);
  const [drawer, setDrawer] = useState(false);
  const immersive = tab === 'ride' && app.activityActive;
  const fullscreen = useFullscreen();
  const navHidden = immersive && fullscreen;
  const blockBack = useRef(false);
  blockBack.current = immersive;
  useBackClose(drawer, () => setDrawer(false));

  useEffect(() => {
    pushHash(hashOf(locationOf(location.hash)), true);
    return listenNavigation((hash) => {
      if (blockBack.current) {
history.pushState(null, '', hashOf({ tab: 'ride' }));
} else {
setLoc(locationOf(hash));
}
    });
  }, []);

  const go = (next: Location, replace = false) => {
    setLoc(next);
    pushHash(hashOf(next), replace);
  };
  const navigate = (id: Tab) => go({ tab: id });
  const openDetail = (id: string) => {
    detailPushed.current = true;
    go({ tab, id });
  };
  const closeDetail = () => {
    if (detailPushed.current) {
history.back();
} else {
go({ tab }, true);
}
  };

  useEffect(() => {
    if (!app.savedActivity) {
return;
}
    store.clearSavedActivity();
    detailPushed.current = true;
    go({ tab: 'activities', id: app.savedActivity.id });
  }, [app.savedActivity]);

  useEffect(() => {
    store.start();
    return store.errors.on((message) => toast.error(message));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const color = getComputedStyle(document.body).backgroundColor;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }, [theme]);

  const select = (id: Tab) => {
    navigate(id);
    setDrawer(false);
  };
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="flex h-dvh flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:flex-row">
      <nav className={cn(navHidden ? 'hidden' : 'hidden md:flex', 'w-20 shrink-0 flex-col items-stretch gap-1 border-r bg-sidebar/70 px-2 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur short:w-14 short:gap-0.5 short:px-1.5 short:pt-[max(env(safe-area-inset-top),0.5rem)] short:pb-[max(env(safe-area-inset-bottom),0.5rem)]')}>
        <a
          href="https://github.com/donataso/RideScape"
          target="_blank"
          rel="noopener"
          aria-label="RideScape on GitHub"
          title="RideScape on GitHub"
          className="mb-3 flex justify-center text-primary short:hidden"
        >
          <Bike className="size-7" />
        </a>
        {TABS.map((t) => (
          <Tooltip key={t.id}>
            <TooltipTrigger
              render={
                <button
                  aria-label={t.label}
                  onClick={() => select(t.id)}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground short:py-1.5',
                    tab === t.id && 'bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent',
                  )}
                />
              }
            >
              <t.icon className="size-5 short:size-4.5" />
              <span className="short:hidden">{t.label}</span>
            </TooltipTrigger>
            <TooltipContent side="right">{t.label}</TooltipContent>
          </Tooltip>
        ))}
        <SupportButton />
      </nav>
      {!immersive && (
        <header className="flex shrink-0 items-center gap-2 border-b px-2 pt-[env(safe-area-inset-top)] md:hidden">
          <Button variant="ghost" size="icon-lg" aria-label="Menu" onClick={() => setDrawer(true)}>
            <Menu />
          </Button>
          <h1 className="py-3 font-semibold">{current.label}</h1>
        </header>
      )}
      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
        {tab === 'ride' && <RideScreen
            floatingMenu={immersive && !navHidden}
            onOpenNav={() => setDrawer(true)}
            onNavigate={(target) => (target === 'explore' ? openDetail(target) : navigate(target))}
            detailId={loc.id}
            onBack={closeDetail}
          />}
        {tab === 'routes' && <RoutesScreen detailId={loc.id} onOpen={openDetail} onBack={closeDetail} onSelected={() => navigate('ride')} />}
        {tab === 'activities' && <ActivitiesScreen detailId={loc.id} onOpen={openDetail} onBack={closeDetail} />}
        {tab === 'devices' && <DevicesScreen detailId={loc.id} onOpen={openDetail} onBack={closeDetail} />}
        {tab === 'settings' && <SettingsScreen />}
      </main>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" className="w-64 pt-[env(safe-area-inset-top)]">
          <SheetHeader>
            <SheetTitle>
              <a
                href="https://github.com/donataso/RideScape"
                target="_blank"
                rel="noopener"
                title="RideScape on GitHub"
                className="flex items-center gap-2"
              >
                <Bike className="size-5 text-primary" /> RideScape
              </a>
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-1 px-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => select(t.id)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
                  tab === t.id && 'bg-accent text-accent-foreground hover:bg-accent',
                )}
              >
                <t.icon className="size-5" />
                {t.label}
              </button>
            ))}
          </div>
          <SupportLinks className="mt-auto border-t p-4 pb-[max(env(safe-area-inset-bottom),1rem)]" />
        </SheetContent>
      </Sheet>
      <Toaster theme={theme} position="top-center" richColors closeButton />
    </div>
  );
}
