import { useCallback, useEffect, useMemo, useState } from 'react';
import type { useAPIClient } from '@nocobase/client';
import type { NavKey } from './Sidebar';
import type { PlmTabKey } from '../plm/PlmView';

export const VALID_NAVS: readonly NavKey[] = ['projects', 'flow', 'waist', 'ptree', 'ttree', 'plm'];

export interface InitialRouteState {
  nav: NavKey;
  projTab: 'roadmap' | 'list';
  flowMode: 'l2' | 'l3';
}

export function hasClientAuthToken(client: ReturnType<typeof useAPIClient> | null): boolean {
  try {
    const token = client?.auth?.getToken?.();
    if (typeof token === 'string' && token.trim().length > 0) {
      return true;
    }
  } catch {
    // ignore auth getter errors
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem('NOCOBASE_TOKEN');
      if (typeof stored === 'string' && stored.trim().length > 0) {
        return true;
      }
    }
  } catch {
    // ignore storage access errors
  }
  return false;
}

export function shouldSilentRedirectToSignin(client: ReturnType<typeof useAPIClient> | null): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.search.includes('oidc_complete=1')) return false;
  return !hasClientAuthToken(client);
}

export function buildSigninRedirectUrl(): string {
  if (typeof window === 'undefined') return '/signin?redirect=%2Frd-workbench';
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  return `/signin?redirect=${encodeURIComponent(current || '/rd-workbench')}`;
}

export function readInitialRoute(
  initialNav?: NavKey,
  loc?: { pathname: string; hash: string },
): InitialRouteState {
  if (initialNav && VALID_NAVS.includes(initialNav)) {
    return { nav: initialNav, projTab: 'roadmap', flowMode: 'l2' };
  }
  const locationObj =
    loc ?? (typeof window !== 'undefined' ? window.location : null);
  if (locationObj) {
    const match = /\/rd-workbench\/([a-z0-9_-]+)/i.exec(locationObj.pathname);
    const seg = match?.[1]?.toLowerCase();
    if (seg === 'list') return { nav: 'projects', projTab: 'list', flowMode: 'l2' };
    if (seg === 'flow-l3') return { nav: 'flow', projTab: 'roadmap', flowMode: 'l3' };
    if (seg && VALID_NAVS.includes(seg as NavKey)) {
      return { nav: seg as NavKey, projTab: 'roadmap', flowMode: 'l2' };
    }
    const hash = locationObj.hash;
    if (hash === '#list') return { nav: 'projects', projTab: 'list', flowMode: 'l2' };
    if (hash === '#flow') return { nav: 'flow', projTab: 'roadmap', flowMode: 'l2' };
    if (hash === '#flow-l3') return { nav: 'flow', projTab: 'roadmap', flowMode: 'l3' };
    if (hash === '#waist') return { nav: 'waist', projTab: 'roadmap', flowMode: 'l2' };
    if (hash === '#ptree') return { nav: 'ptree', projTab: 'roadmap', flowMode: 'l2' };
    if (hash === '#ttree') return { nav: 'ttree', projTab: 'roadmap', flowMode: 'l2' };
    if (hash === '#plm') return { nav: 'plm', projTab: 'roadmap', flowMode: 'l2' };
  }
  return { nav: 'projects', projTab: 'roadmap', flowMode: 'l2' };
}

export interface PlmNavTarget {
  tab: PlmTabKey;
  subTab?: string;
  productId: string;
}

export function useWorkbenchRouter(initialNav: NavKey | undefined, closeSheet: (immediate?: boolean) => void) {
  const initialRoute = useMemo(() => readInitialRoute(initialNav), [initialNav]);

  const [nav, setNav] = useState<NavKey>(initialRoute.nav);
  const [projTab, setProjTab] = useState<'roadmap' | 'list'>(initialRoute.projTab);
  const [flowMode, setFlowMode] = useState<'l2' | 'l3'>(initialRoute.flowMode);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [isMobileCompact, setIsMobileCompact] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 520,
  );
  const [plmTarget, setPlmTarget] = useState<PlmNavTarget>({
    tab: 'bom',
    productId: 'DemoDevice-X1',
  });

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    let resizeTimer: number | null = null;
    const onResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        setIsMobileCompact(window.innerWidth <= 520);
      }, 100);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (resizeTimer) window.clearTimeout(resizeTimer);
    };
  }, []);

  const handleToggleSide = useCallback(() => {
    if (window.innerWidth <= 760) {
      setMobileNavOpen((prev) => !prev);
    } else {
      setCollapsed((prev) => !prev);
    }
  }, []);

  const handleSelectNav = useCallback(
    (nextNav: NavKey) => {
      setNav(nextNav);
      setMobileNavOpen(false);
      closeSheet(true);
    },
    [closeSheet],
  );

  const handleBrandHome = useCallback(() => {
    setNav('projects');
    setProjTab('roadmap');
    setMobileNavOpen(false);
    closeSheet(true);
  }, [closeSheet]);

  const handleToggleMobileNav = useCallback(() => {
    setMobileNavOpen((prev) => !prev);
  }, []);

  const handleNavigateToPlm = useCallback(
    ({
      productId: pid,
      tab,
      subTab,
    }: {
      productId?: string;
      tab?: PlmTabKey | string;
      subTab?: string;
    }) => {
      const validTabs: readonly PlmTabKey[] = ['bom', 'ecn', 'cad', 'quality', 'sap'];
      const resolvedTab: PlmTabKey =
        tab && validTabs.includes(tab as PlmTabKey) ? (tab as PlmTabKey) : 'bom';
      setPlmTarget((prev) => ({
        productId: pid || prev.productId || 'DemoDevice-X1',
        tab: resolvedTab,
        subTab,
      }));
      setNav('plm');
      closeSheet(true);
    },
    [closeSheet],
  );

  return {
    nav,
    setNav,
    projTab,
    setProjTab,
    flowMode,
    setFlowMode,
    collapsed,
    mobileNavOpen,
    setMobileNavOpen,
    scrolled,
    isMobileCompact,
    plmTarget,
    handleToggleSide,
    handleSelectNav,
    handleBrandHome,
    handleToggleMobileNav,
    handleNavigateToPlm,
  };
}
