import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRightLeft,
  Award,
  BarChart3,
  Boxes,
  Calculator,
  CalendarCheck,
  CreditCard,
  DatabaseBackup,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Receipt,
  Ruler,
  Settings as SettingsIcon,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import type { AuthUser, LanguageCode, ModuleKey } from './types';
import { apiRequest, setAuthToken } from './utils/apiClient';
import { getModuleLabel, t } from './i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { DashboardModule } from './components/DashboardModule';
import { PosModule } from './components/PosModule';
import { SalesModule } from './components/SalesModule';
import { CatalogModule } from './components/CatalogModule';
import { InventoryModule } from './components/InventoryModule';
import { ProcurementModule } from './components/ProcurementModule';
import { FinanceAndOpsModule } from './components/FinanceAndOpsModule';
import { StaffAndLoyaltyModule } from './components/StaffAndLoyaltyModule';
import { ReportsModule } from './components/ReportsModule';
import { AdminAndSettingsModule } from './components/AdminAndSettingsModule';

interface NavItem {
  key: ModuleKey;
  permModule: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  labelBn: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Core Operations',
    labelBn: 'মূল কার্যক্রম',
    items: [
      { key: 'dashboard', permModule: 'dashboard', icon: LayoutDashboard },
      { key: 'pos', permModule: 'pos', icon: ShoppingCart },
      { key: 'sales', permModule: 'sales', icon: Receipt },
    ],
  },
  {
    label: 'Catalog & Inventory',
    labelBn: 'পণ্য ও ইনভেন্টরি',
    items: [
      { key: 'products', permModule: 'products', icon: Package },
      { key: 'categories', permModule: 'categories', icon: FolderTree },
      { key: 'units', permModule: 'units', icon: Ruler },
      { key: 'inventory', permModule: 'inventory', icon: Boxes },
      { key: 'stock', permModule: 'inventory', icon: Warehouse },
      { key: 'stock_transfers', permModule: 'stock_transfers', icon: ArrowRightLeft },
    ],
  },
  {
    label: 'Purchases & Parties',
    labelBn: 'ক্রয় ও পার্টি',
    items: [
      { key: 'purchases', permModule: 'purchases', icon: ShoppingBag },
      { key: 'suppliers', permModule: 'suppliers', icon: Truck },
      { key: 'customers', permModule: 'customers', icon: Users },
    ],
  },
  {
    label: 'Finance & Operations',
    labelBn: 'আর্থিক ও লেনদেন',
    items: [
      { key: 'transactions', permModule: 'transactions', icon: Calculator },
      { key: 'payments', permModule: 'payments', icon: CreditCard },
      { key: 'expenses', permModule: 'expenses', icon: Wallet },
      { key: 'damages', permModule: 'damages', icon: AlertTriangle },
    ],
  },
  {
    label: 'Staff & Engagement',
    labelBn: 'কর্মী ও গ্রাহক সেবা',
    items: [
      { key: 'staff', permModule: 'staff', icon: UserCheck },
      { key: 'attendance', permModule: 'attendance', icon: CalendarCheck },
      { key: 'sms', permModule: 'sms', icon: MessageSquare },
      { key: 'rewards', permModule: 'rewards', icon: Award },
    ],
  },
  {
    label: 'Insights & Administration',
    labelBn: 'রিপোর্ট ও প্রশাসন',
    items: [
      { key: 'reports', permModule: 'reports', icon: BarChart3 },
      { key: 'users', permModule: 'users', icon: ShieldCheck },
      { key: 'settings', permModule: 'settings', icon: SettingsIcon },
      { key: 'backup', permModule: 'backup', icon: DatabaseBackup },
    ],
  },
];

function hasPermission(user: AuthUser | null, permModule: string, action = 'view'): boolean {
  if (!user) return false;
  if (user.roleName === 'Super Admin') return true;
  return user.permissions.includes(`${permModule}:${action}`);
}

interface SidebarNavProps {
  businessName: string;
  businessLogo?: string;
  lang: LanguageCode;
  activeModule: ModuleKey;
  visibleGroups: NavGroup[];
  user: AuthUser;
  onNavigate: (mod: ModuleKey) => void;
  onCloseMobile: () => void;
}

function SidebarNav({
  businessName,
  businessLogo,
  lang,
  activeModule,
  visibleGroups,
  user,
  onNavigate,
  onCloseMobile,
}: SidebarNavProps) {
  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-200 select-none">
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {businessLogo ? (
            <img
              src={businessLogo}
              alt={businessName}
              className="w-8 h-8 rounded-lg object-cover bg-white shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shrink-0">
              <Store className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">Alpha POS</div>
            <div className="text-[11px] text-slate-400 truncate">{businessName}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Primary modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {visibleGroups.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {lang === 'bn' ? group.labelBn : group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeModule === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onNavigate(item.key)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                      isActive
                        ? 'bg-emerald-600 text-white font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{getModuleLabel(item.key, lang)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-800 text-xs text-slate-400 shrink-0">
        <div className="flex items-center gap-2 px-1">
          <Archive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{user.fullName}</span>
        </div>
        <div className="px-6 text-[11px] text-slate-500 truncate">{user.roleName}</div>
      </div>
    </div>
  );
}

function AlphaPosShell() {
  const [bootLoading, setBootLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<{
    needsSetup: boolean;
    businessName: string;
    currencySymbol: string;
    language: LanguageCode;
  }>({
    needsSetup: false,
    businessName: 'Alpha Retail & Distribution',
    currencySymbol: '৳',
    language: 'en',
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({
    business_name: 'Alpha Retail & Distribution',
    currency_symbol: '৳',
    currency_code: 'BDT',
    date_format: 'DD/MM/YYYY',
    language: 'en',
    default_tax_rate: '5',
  });
  const [lang, setLang] = useState<LanguageCode>('en');
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiRequest<{ settings: Record<string, string> }>('/api/settings');
      if (res.settings) {
        setSettings(res.settings);
        if (res.settings.language === 'bn' || res.settings.language === 'en') {
          setLang(res.settings.language);
        }
      }
    } catch {
      // Ignore if role lacks settings read access; defaults remain active
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await apiRequest<{
          needsSetup: boolean;
          businessName: string;
          currencySymbol: string;
          language: LanguageCode;
        }>('/api/auth/status');
        if (!active) return;
        setAuthStatus(status);
        setSettings((prev) => ({
          ...prev,
          business_name: status.businessName || prev.business_name,
          currency_symbol: status.currencySymbol || prev.currency_symbol,
          language: status.language || prev.language,
        }));
        if (status.language === 'bn' || status.language === 'en') {
          setLang(status.language);
        }
      } catch {
        // Keep defaults
      } finally {
        if (active) setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => hasPermission(user, item.permModule, 'view')),
    })).filter((group) => group.items.length > 0);
  }, [user]);

  const handleAuthenticated = async (authedUser: AuthUser) => {
    setUser(authedUser);
    setAuthStatus((prev) => ({ ...prev, needsSetup: false }));
    await loadSettings();

    // Pick first accessible module if dashboard isn't granted
    const firstAllowed = NAV_GROUPS.flatMap((g) => g.items).find((item) =>
      authedUser.roleName === 'Super Admin' || authedUser.permissions.includes(`${item.permModule}:view`),
    );
    if (firstAllowed) {
      setActiveModule(
        authedUser.roleName === 'Super Admin' || authedUser.permissions.includes('dashboard:view')
          ? 'dashboard'
          : firstAllowed.key,
      );
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setMobileMenuOpen(false);
  };

  const handleLanguageChange = async (nextLang: LanguageCode) => {
    setLang(nextLang);
    setSettings((prev) => ({ ...prev, language: nextLang }));
    if (hasPermission(user, 'settings', 'configure')) {
      try {
        await apiRequest('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ settings: { language: nextLang } }),
        });
      } catch {
        // Non-blocking UI fallback
      }
    }
  };

  const navigateTo = (mod: ModuleKey) => {
    setActiveModule(mod);
    setMobileMenuOpen(false);
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 text-sm font-medium text-slate-700">
          Initializing Alpha POS Terminal...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        needsSetup={authStatus.needsSetup}
        businessName={settings.business_name || authStatus.businessName}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const businessName = settings.business_name || authStatus.businessName || 'Alpha Retail & Distribution';
  const currencySymbol = settings.currency_symbol || '৳';
  const canOpenPos = hasPermission(user, 'pos', 'view');

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardModule lang={lang} currencySymbol={currencySymbol} onNavigate={navigateTo} />;
      case 'pos':
        return <PosModule lang={lang} settings={settings} onSaleCompleted={() => {}} />;
      case 'sales':
        return <SalesModule settings={settings} onNavigate={navigateTo} />;
      case 'products':
      case 'categories':
      case 'units':
        return <CatalogModule activeTabInitial={activeModule} settings={settings} />;
      case 'inventory':
      case 'stock':
      case 'stock_transfers':
        return (
          <InventoryModule
            activeTabInitial={activeModule === 'stock_transfers' ? 'transfers' : activeModule}
            settings={settings}
          />
        );
      case 'purchases':
      case 'suppliers':
      case 'customers':
        return <ProcurementModule activeTabInitial={activeModule} settings={settings} />;
      case 'transactions':
      case 'payments':
      case 'expenses':
      case 'damages':
        return <FinanceAndOpsModule activeTabInitial={activeModule} settings={settings} />;
      case 'staff':
      case 'attendance':
      case 'sms':
      case 'rewards':
        return (
          <StaffAndLoyaltyModule
            activeTabInitial={activeModule}
            settings={settings}
            onSettingsUpdated={loadSettings}
          />
        );
      case 'reports':
        return <ReportsModule settings={settings} />;
      case 'users':
      case 'settings':
      case 'backup':
        return (
          <AdminAndSettingsModule
            activeTabInitial={activeModule}
            settings={settings}
            onSettingsUpdated={loadSettings}
          />
        );
      default:
        return <DashboardModule lang={lang} currencySymbol={currencySymbol} onNavigate={navigateTo} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 border-r border-slate-800 sticky top-0 h-screen">
        <SidebarNav
          businessName={businessName}
          businessLogo={settings.business_logo}
          lang={lang}
          activeModule={activeModule}
          visibleGroups={visibleGroups}
          user={user}
          onNavigate={navigateTo}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Close overlay"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/60"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">
            <SidebarNav
              businessName={businessName}
              businessLogo={settings.business_logo}
              lang={lang}
              activeModule={activeModule}
              visibleGroups={visibleGroups}
              user={user}
              onNavigate={navigateTo}
              onCloseMobile={() => setMobileMenuOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single-row 3-zone header */}
        <header className="no-print h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          {/* Left zone: Menu trigger + Page title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {getModuleLabel(activeModule, lang)}
              </h1>
            </div>
          </div>

          {/* Center zone: Language Switcher */}
          <div className="hidden sm:flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => void handleLanguageChange('en')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void handleLanguageChange('bn')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
          </div>

          {/* Right zone: Primary CTA + Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleLanguageChange(lang === 'en' ? 'bn' : 'en')}
              aria-label="Toggle language"
              className="sm:hidden px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700 whitespace-nowrap shrink-0"
            >
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>

            {canOpenPos && activeModule !== 'pos' && (
              <button
                type="button"
                onClick={() => navigateTo('pos')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>{t('openPos', lang)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              aria-label={t('signOut', lang)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t('signOut', lang)}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {renderModule()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AlphaPosShell />
    </ErrorBoundary>
  );
}
