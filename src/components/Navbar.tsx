import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Clapperboard,
  Film,
  Home,
  LayoutGrid,
  LogOut,
  Search,
  ShieldCheck,
  Tv,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { ActiveTab } from '../types/media';

interface NavbarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenSearch: () => void;
  watchlistCount: number;
}

const NAV_LINKS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'home', label: 'Início' },
  { id: 'movies', label: 'Filmes' },
  { id: 'series', label: 'Séries' },
  { id: 'categories', label: 'Categorias' },
  { id: 'watchlist', label: 'Minha Lista' },
];

export function Navbar({ activeTab, onSelectTab, onOpenSearch, watchlistCount }: NavbarProps) {
  const { user, isAdmin, loginWithGoogle, logout } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-colors duration-200 ${
          scrolled || activeTab === 'admin'
            ? 'bg-[#09090b]/95 backdrop-blur-md border-b border-zinc-800/80'
            : 'bg-gradient-to-b from-[#09090b]/90 via-[#09090b]/55 to-transparent'
        }`}
      >
        <div className="max-w-[1440px] mx-auto h-16 md:h-[72px] px-4 sm:px-8 lg:px-12 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            onClick={() => onSelectTab('home')}
            className="flex items-center whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e11d2e] rounded"
            aria-label="Lorito's Film's Início"
          >
            <span className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight leading-none">
              <span className="text-[#e11d2e]">Lorito&apos;s</span>{' '}
              <span className="text-white">Film&apos;s</span>
            </span>
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            className="hidden md:flex items-center gap-7 lg:gap-9 text-[13px] font-semibold tracking-wider uppercase"
            aria-label="Navegação principal"
          >
            {NAV_LINKS.map((link) => {
              const active = activeTab === link.id;
              return (
                <button
                  key={link.id}
                  onClick={() => onSelectTab(link.id)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-zinc-300/80 hover:text-white'
                  }`}
                >
                  {link.label}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-0.5 h-[2px] bg-[#e11d2e] rounded-full" />
                  )}
                </button>
              );
            })}
            {isAdmin && (
              <button
                onClick={() => onSelectTab('admin')}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === 'admin'
                    ? 'text-[#d4af37]'
                    : 'text-[#d4af37]/85 hover:text-[#d4af37]'
                }`}
              >
                Admin
                {activeTab === 'admin' && (
                  <span className="absolute left-0 right-0 -bottom-0.5 h-[2px] bg-[#d4af37] rounded-full" />
                )}
              </button>
            )}
          </nav>

          {/* Zone 3: Search icon + Login / Account menu */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={onOpenSearch}
              className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Buscar filmes e séries"
              title="Buscar"
            >
              <Search className="w-5 h-5" />
            </button>

            {!user ? (
              <button
                onClick={() => void loginWithGoogle()}
                className="px-4 sm:px-5 py-2 rounded bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold tracking-wider uppercase whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                Entrar
              </button>
            ) : (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className="flex items-center gap-2 p-1 pr-2 rounded-full bg-zinc-900/90 border border-zinc-800 hover:border-zinc-600 transition-colors cursor-pointer"
                  aria-label="Menu da conta"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Usuário'}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#e11d2e] flex items-center justify-center text-white">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                  <span className="hidden sm:inline text-xs font-semibold text-zinc-100 max-w-[100px] truncate">
                    {user.displayName?.split(' ')[0] || 'Conta'}
                  </span>
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden py-1.5 z-50">
                    <div className="px-4 py-2.5 border-b border-zinc-800">
                      <p className="text-sm font-semibold text-white truncate">
                        {user.displayName || 'Usuário'}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">{user.email}</p>
                    </div>
                    <button
                      onClick={() => {
                        onSelectTab('watchlist');
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm text-zinc-200 hover:bg-zinc-800/80 flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Bookmark className="w-4 h-4 text-[#e11d2e]" />
                        Minha Lista
                      </span>
                      <span className="text-xs font-mono tabular-nums text-zinc-400">
                        {watchlistCount}
                      </span>
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => {
                          onSelectTab('admin');
                          setMenuOpen(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm text-[#d4af37] hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Painel Administrativo
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        void logout();
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm text-zinc-300 hover:bg-zinc-800/80 flex items-center gap-2.5 border-t border-zinc-800 mt-1 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Sair da Conta
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (Android thumb-zone ergonomics, compact <= 10% height) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#09090b]/95 backdrop-blur-md border-t border-zinc-800/90 pb-safe"
        aria-label="Navegação móvel"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {(
            [
              { id: 'home', label: 'Início', icon: Home },
              { id: 'movies', label: 'Filmes', icon: Film },
              { id: 'series', label: 'Séries', icon: Tv },
              { id: 'categories', label: 'Gêneros', icon: LayoutGrid },
              isAdmin
                ? { id: 'admin', label: 'Admin', icon: Clapperboard }
                : { id: 'watchlist', label: 'Lista', icon: Bookmark },
            ] as Array<{ id: ActiveTab; label: string; icon: typeof Home }>
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => onSelectTab(id)}
                className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
                  active
                    ? id === 'admin'
                      ? 'text-[#d4af37]'
                      : 'text-[#e11d2e]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold mt-0.5 leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
