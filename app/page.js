'use client';

// ==========================================
// 🔧 DEBUG TOGGLE
// Set to 'true' to show Campaign IDs and the Revenue Inspector Tool
const ENABLE_DEBUG_MODE = false;
// ==========================================

import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, Line, ComposedChart, Legend
} from 'recharts';
import { 
  ArrowUpRight, ArrowDownRight, Facebook, Search, Activity, DollarSign, ShoppingCart, CreditCard, Target, Terminal, Loader2, Moon, Sun, ChevronDown, ChevronUp, BarChart2, TrendingUp, Calendar, X, Heart, LogOut, Pin, Mail, FileJson, Bug, Play, Layers, Filter
} from 'lucide-react';

// --- HELPERS ---
const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val);
const formatNumber = (val) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(val);
const safeDiv = (n, d) => (d && d !== 0 ? n / d : 0);

// Fix for "Failed to parse URL" in Blob/Preview environments
const getApiUrl = (path) => {
  if (typeof window === 'undefined') return path;
  try {
    return new URL(path, window.location.origin).toString();
  } catch (e) {
    return path;
  }
};

// --- COMPONENTS ---

const DateRangeChip = ({ start, end, theme }) => {
  if (!start || !end) return null;
  const f = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono border whitespace-nowrap
        ${theme === 'cute' ? 'bg-pink-50 border-pink-200 text-pink-600' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-500'}
    `}>
      <Calendar className="w-3 h-3" />
      <span>{f(start)} - {f(end)}</span>
    </div>
  );
};

const CustomDatePicker = ({ isOpen, onClose, onApply }) => {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-gray-900 p-6 rounded-2xl shadow-2xl w-full max-w-sm border border-gray-200 dark:border-gray-800">
        <div className="flex justify-between items-center mb-4"><h3 className="font-bold text-lg dark:text-white">Select Custom Range</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-500" /></button></div>
        <div className="space-y-4">
          <div><label className="block text-xs font-bold text-gray-500 uppercase mb-1">Start Date</label><input type="date" value={start} onChange={e => setStart(e.target.value)} className="w-full p-2 border rounded dark:bg-gray-800 dark:border-gray-700 dark:text-white" /></div>
          <div><label className="block text-xs font-bold text-gray-500 uppercase mb-1">End Date</label><input type="date" value={end} onChange={e => setEnd(e.target.value)} className="w-full p-2 border rounded dark:bg-gray-800 dark:border-gray-700 dark:text-white" /></div>
          <button onClick={() => onApply(start, end)} disabled={!start || !end} className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded disabled:opacity-50">Apply Range</button>
        </div>
      </div>
    </div>
  );
};

const LoginScreen = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    // --- BYPASS TRIGGER ---
    // If fields are empty, we attempt a bypass login.
    // This only works if the backend also has BYPASS_AUTH = true.
    if (!username && !password) {
        setTimeout(() => {
            onLogin('bypass_token_active');
            setLoading(false);
        }, 500); // Fake delay for UX
        return;
    }
    // ----------------------

    try {
      const res = await fetch(getApiUrl('/api/login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (data.success) onLogin(data.token);
      else setError(data.message || 'Invalid credentials');
    } catch (err) { setError('Connection failed'); } 
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FDF2F8] font-sans p-4">
      <div className="bg-white/70 backdrop-blur-2xl p-8 rounded-[2rem] border border-white/60 shadow-xl w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <img src="/Womads-Logo.png" alt="Logo" className="h-10 w-auto mb-4" />
          <p className="text-slate-500 text-sm font-medium">Restricted Access</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input type="text" value={username} onChange={e=>setUsername(e.target.value)} className="w-full p-4 rounded-xl border border-pink-100 bg-white/50 outline-none focus:ring-2 focus:ring-pink-200" placeholder="Username" />
          <input type="password" value={password} onChange={e=>setPassword(e.target.value)} className="w-full p-4 rounded-xl border border-pink-100 bg-white/50 outline-none focus:ring-2 focus:ring-pink-200" placeholder="Password" />
          {error && <p className="text-red-500 text-xs text-center font-bold">{error}</p>}
          <button type="submit" disabled={loading} className="w-full bg-pink-500 text-white py-4 rounded-xl font-bold hover:bg-pink-600 transition-colors flex justify-center">
            {loading ? <Loader2 className="animate-spin" /> : 'Enter'}
          </button>
        </form>
      </div>
    </div>
  );
};

const OverviewRow = ({ label, icon: Icon, data, theme, isBlended, showSpend }) => {
    if (!data) return null;
    const { spend, revenue, purchases, atc, roas } = data;
    const cpa = safeDiv(spend, purchases);
    const costPerAtc = safeDiv(spend, atc);
    
    // Theme helpers
    const bgClass = theme === 'cute' ? (isBlended ? 'bg-pink-500 text-white' : 'bg-white hover:bg-pink-50') : (isBlended ? 'bg-blue-600 text-white' : 'bg-white dark:bg-gray-800 dark:hover:bg-gray-700');
    const borderClass = theme === 'cute' ? 'border-pink-100' : 'border-gray-100 dark:border-gray-700';
    const textClass = isBlended ? 'text-white' : (theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300');
    const labelClass = isBlended ? 'text-white' : (theme === 'cute' ? 'text-gray-900' : 'text-gray-900 dark:text-white');
    const subTextClass = isBlended ? 'text-white/70' : 'text-gray-400';

    return (
        <div className={`grid grid-cols-2 md:grid-cols-7 gap-4 p-4 rounded-xl border items-center transition-all shadow-sm mb-3 ${bgClass} ${borderClass}`}>
            <div className="col-span-2 md:col-span-1 flex items-center gap-3">
                <div className={`p-2 rounded-lg ${isBlended ? 'bg-white/20' : (theme === 'cute' ? 'bg-pink-100 text-pink-500' : 'bg-gray-100 dark:bg-gray-700')}`}>
                    <Icon className="w-5 h-5" />
                </div>
                <span className={`font-bold text-sm ${labelClass}`}>{label}</span>
            </div>

            {/* Spend (Hidden for Emails) */}
            <div className="flex flex-col">
                <span className={`text-[10px] uppercase font-bold ${subTextClass}`}>Spend</span>
                <span className={`font-mono font-medium ${textClass}`}>
                    {showSpend ? formatCurrency(spend || 0) : '-'}
                </span>
            </div>

            {/* Revenue */}
            <div className="flex flex-col">
                <span className={`text-[10px] uppercase font-bold ${subTextClass}`}>Revenue</span>
                <span className={`font-mono font-bold ${textClass}`}>{formatCurrency(revenue || 0)}</span>
            </div>

            {/* ROAS */}
            <div className="flex flex-col">
                <span className={`text-[10px] uppercase font-bold ${subTextClass}`}>ROAS</span>
                <span className={`font-mono font-medium ${textClass}`}>
                    {showSpend ? `${roas}x` : '-'}
                </span>
            </div>

            {/* Purchases & CPA */}
            <div className="flex flex-col">
                <span className={`text-[10px] uppercase font-bold ${subTextClass}`}>Purchases / CPA</span>
                <div className="flex items-baseline gap-1">
                    <span className={`font-mono font-medium ${textClass}`}>{purchases || 0}</span>
                    {showSpend && <span className={`text-[10px] ${subTextClass}`}>({formatCurrency(cpa)})</span>}
                </div>
            </div>

            {/* ATC & Cost/ATC */}
            <div className="flex flex-col">
                <span className={`text-[10px] uppercase font-bold ${subTextClass}`}>ATC / Cost</span>
                {showSpend ? (
                    <div className="flex items-baseline gap-1">
                        <span className={`font-mono font-medium ${textClass}`}>{atc || 0}</span>
                        <span className={`text-[10px] ${subTextClass}`}>({formatCurrency(costPerAtc)})</span>
                    </div>
                ) : <span className={`font-mono ${textClass}`}>-</span>}
            </div>
        </div>
    );
};

const CampaignTable = ({ data, theme, isKlaviyo, isFlow }) => {
  if (!data || data.length === 0) return <div className="p-6 text-gray-400 text-sm text-center italic">No items found for this period.</div>;
  const fmt = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(v);
  const formatDate = (d) => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '-';

  // Filter out items with 0 revenue/purchases if Klaviyo
  const filteredData = isKlaviyo 
     ? data.filter(row => row.purchaseConversionValue > 0 || row.purchases > 0)
     : data;

  if (filteredData.length === 0) return <div className="p-6 text-gray-400 text-sm text-center italic">No items with revenue found.</div>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse min-w-[900px]">
        <thead>
          <tr className={`border-b text-xs uppercase tracking-wide
            ${theme === 'cute' ? 'border-pink-100 bg-pink-50/30 text-gray-500' : 'border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 text-gray-500'}
          `}>
            <th className="py-3 pl-4 font-bold w-[35%]">{isFlow ? 'Flow Name' : 'Campaign Name'}</th>
            {isKlaviyo ? (
                <>
                  <th className="py-3 text-right font-bold">Status</th>
                  <th className="py-3 text-right font-bold">{isFlow ? 'Updated' : 'Sent'}</th>
                  <th className="py-3 text-right font-bold">Orders</th>
                  <th className="py-3 text-right pr-4 font-bold">Revenue</th>
                </>
            ) : (
                <>
                  <th className="py-3 text-right font-bold">Spend</th>
                  <th className="py-3 text-right font-bold">CTR</th>
                  <th className="py-3 text-right font-bold">ATC</th>
                  <th className="py-3 text-right font-bold">Cost/ATC</th>
                  <th className="py-3 text-right font-bold">Purchases</th>
                  <th className="py-3 text-right font-bold">Cost/Res</th>
                  <th className="py-3 text-right font-bold">ROAS</th>
                  <th className="py-3 text-right pr-4 font-bold">Value</th>
                </>
            )}
          </tr>
        </thead>
        <tbody className={`text-sm ${theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300'}`}>
          {filteredData.map((row) => (
            <tr key={row.id} className={`border-b transition-colors
               ${theme === 'cute' ? 'border-pink-50 hover:bg-pink-50/30' : 'border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/50'}
            `}>
              <td className="py-4 pl-4 font-medium break-words">
                  {row.name}
              </td>
              {isKlaviyo ? (
                  <>
                    <td className="py-4 text-right tabular-nums text-xs">
                        <span className={`px-2 py-1 rounded-full text-[10px] uppercase font-bold ${
                            (row.status === 'Live' || row.status === 'Sent') ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                        }`}>{row.status}</span>
                    </td>
                    <td className="py-4 text-right tabular-nums text-xs">{formatDate(row.sendDate || row.updated)}</td>
                    <td className="py-4 text-right tabular-nums">{row.purchases}</td>
                    <td className="py-4 text-right pr-4 tabular-nums font-bold text-emerald-600">{fmt(row.purchaseConversionValue)}</td>
                  </>
              ) : (
                  <>
                    <td className="py-4 text-right tabular-nums">{fmt(row.amountSpent)}</td>
                    <td className="py-4 text-right tabular-nums">{row.ctr}%</td>
                    <td className="py-4 text-right tabular-nums">{row.addToCarts || 0}</td>
                    <td className="py-4 text-right tabular-nums">{fmt(row.costPerAddToCart)}</td>
                    <td className="py-4 text-right tabular-nums">{row.purchases}</td>
                    <td className="py-4 text-right tabular-nums">{fmt(row.costPerResult)}</td>
                    <td className={`py-4 text-right tabular-nums font-bold ${theme === 'cute' ? 'text-gray-800' : 'text-gray-900 dark:text-white'}`}>{row.purchaseRoas}x</td>
                    <td className="py-4 text-right pr-4 tabular-nums">{fmt(row.purchaseConversionValue)}</td>
                  </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const CustomChartTooltip = ({ active, payload, label, theme }) => {
  if (!active || !payload) return null;
  const format = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 }).format(val);
  
  return (
    <div className={`p-4 rounded-xl border shadow-xl ${theme === 'dark' ? 'bg-gray-900 border-gray-800 text-white' : 'bg-white border-gray-100'}`}>
      <p className="mb-2 font-semibold text-sm">{label}</p>
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center gap-2 text-xs mb-1">
          <span className="w-2 h-2 rounded-full" style={{backgroundColor: entry.color}}></span>
          <span className="capitalize">{entry.name}:</span>
          <span className="font-mono font-bold">
            {entry.name === 'ROAS' ? `${entry.value}x` : entry.name === 'Purchases' ? entry.value : format(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
};

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authToken, setAuthToken] = useState('');
  
  const [theme, setTheme] = useState('cute');
  const [timeRange, setTimeRange] = useState('7D');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Platform Toggles
  const [toggles, setToggles] = useState({
    facebook: true,
    google: true,
    pinterest: true,
    klaviyo: true
  });

  const [chartType, setChartType] = useState('bar'); 
  const [apiData, setApiData] = useState({ 
      trend: [], 
      campaigns: { facebook: [], google: [], pinterest: [], klaviyoCampaigns: [], klaviyoFlows: [], klaviyoDiagnostics: {} }, 
      debug: null, 
      dateRange: {} 
  });
  const [loading, setLoading] = useState(false);
  
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);
  const [currentTime, setCurrentTime] = useState('');

  // Mount & Recover
  useEffect(() => {
    setMounted(true);
    const storedToken = localStorage.getItem('dashboard_token');
    if (storedToken) { setAuthToken(storedToken); setIsAuthenticated(true); }
    const storedTheme = localStorage.getItem('dashboard_theme');
    if (storedTheme) setTheme(storedTheme);
  }, []);

  // Clock
  useEffect(() => {
    const t = () => setCurrentTime(new Date().toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }));
    t(); const i = setInterval(t, 60000); return () => clearInterval(i);
  }, []);

  // API Call
  useEffect(() => {
    if (!isAuthenticated) return;
    const fetchData = async () => {
      setLoading(true);
      try {
        let url = `/api/ads-performance?range=${timeRange}`;
        if (timeRange === 'Custom' && customStart && customEnd) url += `&start=${customStart}&end=${customEnd}`;
        
        // Use getApiUrl wrapper
        const response = await fetch(getApiUrl(url), { headers: { 'Authorization': `Bearer ${authToken}` } });
        
        if (response.status === 401) { setIsAuthenticated(false); localStorage.removeItem('dashboard_token'); return; }
        const data = await response.json();
        setApiData(data);
      } catch (error) { console.error(error); } 
      finally { setLoading(false); }
    };
    fetchData();
  }, [timeRange, isAuthenticated, authToken, customStart, customEnd]);

  const handleCustomDateApply = (start, end) => { setCustomStart(start); setCustomEnd(end); setTimeRange('Custom'); setShowDatePicker(false); };
  
  // AGGREGATION LOGIC
  const aggregatedStats = useMemo(() => {
      // 1. Initialize Objects
      const stats = {
          blended: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          facebook: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          google: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          pinterest: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          klaviyoTotal: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          klaviyoFlows: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 },
          klaviyoCampaigns: { spend: 0, revenue: 0, purchases: 0, atc: 0, roas: 0 }
      };

      // 2. Helper to Sum
      const sumList = (list, target, isAd) => {
          list.forEach(item => {
              target.spend += item.amountSpent || 0;
              target.revenue += item.purchaseConversionValue || 0;
              target.purchases += item.purchases || 0;
              target.atc += item.addToCarts || 0;
          });
      };

      // 3. Sum Platforms
      if (apiData.campaigns.facebook) sumList(apiData.campaigns.facebook, stats.facebook, true);
      if (apiData.campaigns.google) sumList(apiData.campaigns.google, stats.google, true);
      if (apiData.campaigns.pinterest) sumList(apiData.campaigns.pinterest, stats.pinterest, true);
      
      // 4. Sum Klaviyo (Split)
      if (apiData.campaigns.klaviyoFlows) sumList(apiData.campaigns.klaviyoFlows, stats.klaviyoFlows, false);
      if (apiData.campaigns.klaviyoCampaigns) sumList(apiData.campaigns.klaviyoCampaigns, stats.klaviyoCampaigns, false);
      
      // 5. Klaviyo Total
      stats.klaviyoTotal.revenue = stats.klaviyoFlows.revenue + stats.klaviyoCampaigns.revenue;
      stats.klaviyoTotal.purchases = stats.klaviyoFlows.purchases + stats.klaviyoCampaigns.purchases;

      // 6. Calculate ROAS for platforms
      ['facebook', 'google', 'pinterest'].forEach(k => {
          stats[k].roas = safeDiv(stats[k].revenue, stats[k].spend).toFixed(2);
      });

      // 7. Calculate Blended based on toggles
      if (toggles.facebook) {
          stats.blended.spend += stats.facebook.spend;
          stats.blended.revenue += stats.facebook.revenue;
          stats.blended.purchases += stats.facebook.purchases;
          stats.blended.atc += stats.facebook.atc;
      }
      if (toggles.google) {
          stats.blended.spend += stats.google.spend;
          stats.blended.revenue += stats.google.revenue;
          stats.blended.purchases += stats.google.purchases;
          stats.blended.atc += stats.google.atc;
      }
      if (toggles.pinterest) {
          stats.blended.spend += stats.pinterest.spend;
          stats.blended.revenue += stats.pinterest.revenue;
          stats.blended.purchases += stats.pinterest.purchases;
          stats.blended.atc += stats.pinterest.atc;
      }
      if (toggles.klaviyo) {
          stats.blended.revenue += stats.klaviyoTotal.revenue;
          stats.blended.purchases += stats.klaviyoTotal.purchases;
          // No spend for Klaviyo
      }
      stats.blended.roas = safeDiv(stats.blended.revenue, stats.blended.spend).toFixed(2);

      return stats;
  }, [apiData, toggles]);

  // CHART DATA PREP
  const processedChartData = useMemo(() => {
    if (!apiData.trend) return [];
    return apiData.trend.map(day => {
      let s = 0, r = 0;
      if (toggles.facebook) { s += day.facebook.spend; r += day.facebook.revenue; }
      if (toggles.google) { s += day.google.spend; r += day.google.revenue; }
      if (toggles.pinterest) { s += day.pinterest.spend; r += day.pinterest.revenue; }
      if (toggles.klaviyo) { r += day.klaviyo.revenue; }
      return { 
          name: day.name, 
          spend: s, 
          revenue: r,
          roas: safeDiv(r, s).toFixed(2)
      };
    });
  }, [apiData, toggles]);

  const toggleTheme = () => { const newTheme = theme === 'light' ? 'dark' : (theme === 'dark' ? 'cute' : 'light'); setTheme(newTheme); localStorage.setItem('dashboard_theme', newTheme); };
  
  if (!mounted) return null;
  if (!isAuthenticated) return <LoginScreen onLogin={(token) => { setAuthToken(token); setIsAuthenticated(true); localStorage.setItem('dashboard_token', token); }} />;

  const themeColors = {
      revenue: theme === 'cute' ? '#F472B6' : '#3B82F6',
      spend: theme === 'cute' ? '#A78BFA' : '#6366f1',
      grid: theme === 'cute' ? '#FCE7F3' : (theme === 'dark' ? '#374151' : '#E5E7EB'),
      text: theme === 'cute' ? '#9CA3AF' : '#6B7280'
  };

  return (
    <div className={`${theme} transition-colors duration-500`}>
      <CustomDatePicker isOpen={showDatePicker} onClose={()=>setShowDatePicker(false)} onApply={handleCustomDateApply} />
      <div className={`min-h-screen font-sans pb-12 
        ${theme === 'cute' ? 'bg-pink-50/30 text-slate-800' : 'bg-[#F5F5F7] dark:bg-[#0f1115] text-gray-900 dark:text-gray-100'}
      `}>
        {/* NAV */}
        <nav className={`sticky top-0 z-30 backdrop-blur-xl border-b px-4 md:px-8 py-4 
           ${theme === 'cute' ? 'bg-white/60 border-pink-100' : 'bg-white/80 dark:bg-[#1a1d24]/80 border-gray-200 dark:border-gray-800'}
        `}>
          <div className="flex justify-between items-center">
            <div className="flex items-center space-x-3">
              <img src="/Womads-Logo.png" alt="Logo" className="h-8 md:h-10 w-auto object-contain" />
            </div>
            <div className="flex items-center space-x-2 md:space-x-4">
               <div className="hidden md:flex">
                   <DateRangeChip start={apiData.dateRange?.start} end={apiData.dateRange?.end} theme={theme} />
               </div>
               <div className={`hidden lg:flex items-center px-4 py-1.5 rounded-full border
                  ${theme === 'cute' ? 'bg-white border-pink-100 text-pink-400' : 'bg-gray-100 border-gray-200 text-gray-500 dark:bg-gray-800 dark:border-gray-700'}
               `}><span className="text-xs font-bold mr-2">PT</span><span className="text-sm font-mono">{currentTime}</span></div>
               <button onClick={toggleTheme} className={`p-2 rounded-full border shadow-sm 
                  ${theme === 'cute' ? 'bg-white border-pink-200 text-pink-400' : 'bg-white border-gray-200 dark:bg-gray-800 dark:border-gray-700'}
               `}>{theme === 'light' ? <Moon className="w-5 h-5"/> : (theme === 'dark' ? <Heart className="w-5 h-5"/> : <Sun className="w-5 h-5"/>)}</button>
               <button onClick={() => {setIsAuthenticated(false); localStorage.removeItem('dashboard_token');}} className="p-2 rounded-full border shadow-sm hover:bg-red-50"><LogOut className="w-5 h-5 text-gray-500" /></button>
            </div>
          </div>
          {/* Mobile Date Range */}
          <div className="flex md:hidden mt-4 justify-between items-center">
              <DateRangeChip start={apiData.dateRange?.start} end={apiData.dateRange?.end} theme={theme} />
              <span className="text-xs font-mono text-gray-400">{currentTime}</span>
          </div>
        </nav>

        <div className="w-full px-4 md:px-8 py-6">
          {/* CONTROLS */}
          <div className="flex flex-col xl:flex-row justify-between mb-6 gap-4 xl:items-center">
             <div>
                <h2 className="text-2xl md:text-3xl font-bold">Performance Breakdown</h2>
                <p className={`text-sm mt-1 ${theme === 'cute' ? 'text-gray-400' : 'text-gray-500'}`}>Real-time cross-channel analytics</p>
             </div>
             
             <div className="flex flex-col md:flex-row gap-4">
                {/* Platform Toggles */}
                <div className={`p-1.5 rounded-xl border shadow-sm flex flex-wrap gap-2
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                    <span className="flex items-center px-2 text-xs font-bold uppercase text-gray-400"><Filter className="w-3 h-3 mr-1"/> View:</span>
                    {['facebook', 'google', 'pinterest', 'klaviyo'].map(p => (
                        <button key={p} 
                            onClick={() => setToggles(prev => ({...prev, [p]: !prev[p]}))}
                            className={`px-3 py-1.5 text-xs font-bold rounded-lg capitalize transition-all border
                                ${toggles[p] 
                                    ? (theme === 'cute' ? 'bg-pink-100 text-pink-600 border-pink-200' : 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900 dark:text-blue-100 dark:border-blue-800') 
                                    : 'bg-transparent text-gray-400 border-transparent hover:bg-gray-50 dark:hover:bg-gray-700'}
                            `}
                        >
                            {p}
                        </button>
                    ))}
                </div>

                {/* Date Range */}
                <div className={`p-1 rounded-lg border shadow-sm flex overflow-x-auto max-w-full md:max-w-[500px] scrollbar-hide
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                   {['Today', 'Yesterday', '7D', '30D', 'MTD', 'Lifetime', 'Custom'].map(r => (
                     <button key={r} onClick={() => r === 'Custom' ? setShowDatePicker(true) : setTimeRange(r)} className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap 
                        ${timeRange === r 
                           ? (theme === 'cute' ? 'bg-pink-400 text-white' : 'bg-gray-900 text-white dark:bg-gray-700') 
                           : 'text-gray-500'}
                     `}>{r}</button>
                   ))}
                </div>
             </div>
          </div>

          {loading ? (
             <div className="h-[400px] flex flex-col items-center justify-center text-gray-400"><Loader2 className="w-10 h-10 animate-spin mb-4" /><p>Crunching numbers...</p></div>
          ) : (
            <>
              {/* OVERVIEW ROWS */}
              <div className="mb-10 animate-in fade-in duration-500">
                  {/* Blended (Always Show) */}
                  <OverviewRow label="Blended Total" icon={Layers} data={aggregatedStats.blended} theme={theme} isBlended={true} showSpend={true} />
                  
                  {/* Platforms */}
                  {toggles.facebook && <OverviewRow label="Facebook Ads" icon={Facebook} data={aggregatedStats.facebook} theme={theme} showSpend={true} />}
                  {toggles.google && <OverviewRow label="Google Ads" icon={Search} data={aggregatedStats.google} theme={theme} showSpend={true} />}
                  {toggles.pinterest && <OverviewRow label="Pinterest Ads" icon={Pin} data={aggregatedStats.pinterest} theme={theme} showSpend={true} />}
                  
                  {/* Klaviyo Breakdowns */}
                  {toggles.klaviyo && (
                      <div className="pl-0 md:pl-4 border-l-0 md:border-l-4 border-gray-200 dark:border-gray-800 mt-2 space-y-2">
                         <OverviewRow label="Total Emails" icon={Mail} data={aggregatedStats.klaviyoTotal} theme={theme} showSpend={false} />
                         <OverviewRow label="Email Flows" icon={Activity} data={aggregatedStats.klaviyoFlows} theme={theme} showSpend={false} />
                         <OverviewRow label="Email Campaigns" icon={Mail} data={aggregatedStats.klaviyoCampaigns} theme={theme} showSpend={false} />
                      </div>
                  )}
              </div>

              {/* CHART */}
              <div className={`p-6 rounded-3xl border shadow-sm mb-10 h-[450px]
                 ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'}
              `}>
                  <div className="flex justify-between items-center mb-4">
                     <h3 className="font-bold">Trend Analysis</h3>
                     <div className="flex gap-2">
                        <button onClick={() => setShowRevenue(!showRevenue)} className={`text-xs px-2 py-1 rounded ${showRevenue ? 'bg-blue-100 text-blue-600' : 'text-gray-400'}`}>Revenue</button>
                        <button onClick={() => setShowSpend(!showSpend)} className={`text-xs px-2 py-1 rounded ${showSpend ? 'bg-indigo-100 text-indigo-600' : 'text-gray-400'}`}>Spend</button>
                     </div>
                  </div>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={processedChartData} margin={{top: 10, right: 30, left: 0, bottom: 0}}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={themeColors.grid} />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 10}} dy={10} />
                      <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 10}} tickFormatter={(val) => `$${formatNumber(val)}`} />
                      <Tooltip content={(props) => <CustomChartTooltip {...props} theme={theme} />} />
                      <Legend wrapperStyle={{paddingTop: "20px"}} />
                      {showRevenue && <Area yAxisId="left" type="monotone" dataKey="revenue" name="Revenue" stroke={themeColors.revenue} fill={themeColors.revenue} fillOpacity={0.1} strokeWidth={3} />}
                      {showSpend && <Bar yAxisId="left" dataKey="spend" name="Spend" fill={themeColors.spend} radius={[4, 4, 0, 0]} barSize={20} />}
                    </ComposedChart>
                  </ResponsiveContainer>
              </div>

              {/* DETAILED TABLES */}
              <div className="space-y-8">
                  {toggles.facebook && (
                    <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                        <div className="flex items-center space-x-2 mb-6"><Facebook className="w-5 h-5 text-blue-600" /><h3 className="font-bold">Facebook Campaigns</h3></div>
                        <CampaignTable data={apiData.campaigns.facebook} theme={theme} />
                    </div>
                  )}
                  
                  {toggles.google && (
                    <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                        <div className="flex items-center space-x-2 mb-6"><Search className="w-5 h-5 text-orange-500" /><h3 className="font-bold">Google Campaigns</h3></div>
                        <CampaignTable data={apiData.campaigns.google} theme={theme} />
                    </div>
                  )}

                  {toggles.klaviyo && (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                        <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                            <div className="flex items-center space-x-2 mb-6"><Mail className="w-5 h-5 text-teal-600" /><h3 className="font-bold">Email Campaigns</h3></div>
                            <CampaignTable data={apiData.campaigns.klaviyoCampaigns} theme={theme} isKlaviyo={true} />
                        </div>
                        <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                            <div className="flex items-center space-x-2 mb-6"><Activity className="w-5 h-5 text-teal-600" /><h3 className="font-bold">Email Flows</h3></div>
                            <CampaignTable data={apiData.campaigns.klaviyoFlows} theme={theme} isKlaviyo={true} isFlow={true} />
                        </div>
                    </div>
                  )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
