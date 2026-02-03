'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, Line, ComposedChart, Legend 
} from 'recharts';
import { 
  ArrowUpRight, ArrowDownRight, Facebook, Search, Activity, DollarSign, ShoppingCart, CreditCard, Target, Calendar, X, Loader2, Moon, Sun, Heart, Terminal
} from 'lucide-react';

// --- Helper: Calculate Growth ---
const calculateGrowth = (data, metricKey) => {
  if (!data || data.length < 2) return 0;
  
  // Split data in half (Current vs Previous period)
  const midPoint = Math.floor(data.length / 2);
  const previousPeriod = data.slice(0, midPoint);
  const currentPeriod = data.slice(midPoint);

  const prevSum = previousPeriod.reduce((acc, curr) => acc + (curr[metricKey] || 0), 0);
  const currSum = currentPeriod.reduce((acc, curr) => acc + (curr[metricKey] || 0), 0);

  if (prevSum === 0) return 0;
  return (((currSum - prevSum) / prevSum) * 100).toFixed(1);
};

// --- Debug Component (Fixed) ---
const DebugPanel = ({ debug }) => {
  if (!debug) return null;
  return (
    <div className="mt-12 p-6 bg-gray-900 rounded-xl border border-gray-800 text-left font-mono text-sm overflow-hidden break-all whitespace-pre-wrap">
      <div className="flex items-center gap-2 mb-4 text-white">
        <Terminal className="w-4 h-4" />
        <h3 className="font-bold uppercase tracking-wider">System Status & Diagnostics</h3>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-gray-400">
        <div>
          <h4 className="text-blue-400 font-bold mb-2">Facebook API Status</h4>
          <ul className="space-y-1">
            <li>Keys Detected: <span className={debug.envCheck?.fbToken ? "text-green-400" : "text-red-500"}>{debug.envCheck?.fbToken ? "YES" : "MISSING TOKEN"}</span></li>
            <li>Ad Account ID: <span className={debug.envCheck?.fbAccount ? "text-green-400" : "text-red-500"}>{debug.envCheck?.fbAccount ? "YES" : "MISSING ID"}</span></li>
            <li>Connection: <span className={debug.facebook?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.facebook?.status}</span></li>
            {debug.facebook?.error && (
              <li className="mt-2 p-3 bg-red-900/20 text-red-300 rounded border border-red-900/50">
                Error: {debug.facebook.error}
              </li>
            )}
          </ul>
        </div>

        <div>
          <h4 className="text-orange-400 font-bold mb-2">Google Ads API Status</h4>
          <ul className="space-y-1">
             <li>Customer ID: <span className={debug.envCheck?.googleCustId ? "text-green-400" : "text-red-500"}>{debug.envCheck?.googleCustId ? "YES" : "MISSING"}</span></li>
             <li>Manager ID: <span className={debug.envCheck?.googleManagerId ? "text-green-400" : "text-gray-500"}>{debug.envCheck?.googleManagerId ? "YES" : "NONE (May cause 404)"}</span></li>
             <li>Dev Token: <span className={debug.envCheck?.googleDevToken ? "text-green-400" : "text-red-500"}>{debug.envCheck?.googleDevToken ? "YES" : "MISSING"}</span></li>
             <li>Token Swap: <span className={debug.google?.tokenSwap === 'Success' ? "text-green-400" : "text-red-500"}>{debug.google?.tokenSwap}</span></li>
             <li>API Call: <span className={debug.google?.apiCall === 'Success' ? "text-green-400" : "text-red-500"}>{debug.google?.apiCall}</span></li>
             {debug.google?.error && (
              <li className="mt-2 p-3 bg-red-900/20 text-red-300 rounded border border-red-900/50">
                Error: {debug.google.error}
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
};

// --- Components ---
const Card = ({ children, className = "" }) => (
  <div className={`
    p-6 rounded-3xl shadow-sm border transition-all duration-300
    bg-white dark:bg-gray-800
    border-gray-100 dark:border-gray-700
    [.cute_&]:border-pink-100 [.cute_&]:shadow-pink-100/50
    ${className}
  `}>
    {children}
  </div>
);

const MetricCard = ({ title, value, change, isPositive, icon: Icon, subValue }) => (
  <Card className="flex flex-col justify-between h-full hover:shadow-lg">
    <div className="flex justify-between items-start mb-4">
      <div className={`
        p-2.5 rounded-2xl transition-colors
        bg-gray-50 dark:bg-gray-700
        [.cute_&]:bg-pink-100
      `}>
        <Icon className="w-5 h-5 text-gray-900 dark:text-gray-100 [.cute_&]:text-pink-600" />
      </div>
      <div className={`flex items-center space-x-1 text-sm font-medium ${isPositive ? 'text-emerald-600 dark:text-emerald-400 [.cute_&]:text-teal-500' : 'text-rose-500 dark:text-rose-400 [.cute_&]:text-rose-400'}`}>
        <span>{change > 0 ? '+' : ''}{change}%</span>
        {isPositive ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
      </div>
    </div>
    <div>
      <p className="text-sm font-medium text-gray-400 dark:text-gray-500 [.cute_&]:text-gray-400 mb-1">{title}</p>
      <h3 className="text-2xl font-bold text-gray-900 dark:text-white [.cute_&]:text-gray-800 tracking-tight">{value}</h3>
      {subValue && <p className="text-xs text-gray-400 dark:text-gray-500 [.cute_&]:text-gray-400 mt-1">{subValue}</p>}
    </div>
  </Card>
);

const CampaignTable = ({ platform, data }) => {
  const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(val);

  if (!data || data.length === 0) return <div className="p-4 text-gray-400 text-sm">No active campaigns found.</div>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700 [.cute_&]:border-pink-100 bg-gray-50/50 dark:bg-gray-800/50">
            <th className="py-3 pl-4 text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide min-w-[200px]">Campaign Name</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Amount spent</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">CTR (link click-through)</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Adds to cart</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Cost per add to cart</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Purchases</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Purchase ROAS</th>
            <th className="py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Cost per result</th>
            <th className="py-3 text-right pr-4 text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Purchase conv. value</th>
          </tr>
        </thead>
        <tbody className="text-sm text-gray-900 dark:text-gray-200 [.cute_&]:text-gray-700">
          {data.map((row) => (
            <tr key={row.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
              <td className="py-4 pl-4 font-medium flex items-center space-x-2">
                <span className={`w-2 h-2 rounded-full ${row.status === 'Active' ? 'bg-emerald-500' : 'bg-gray-300'}`}></span>
                <span className="truncate max-w-[200px]" title={row.name}>{row.name}</span>
              </td>
              <td className="py-4 text-right tabular-nums">{formatCurrency(row.amountSpent)}</td>
              <td className="py-4 text-right tabular-nums">{row.ctr}%</td>
              <td className="py-4 text-right tabular-nums">{row.addToCarts}</td>
              <td className="py-4 text-right tabular-nums">{formatCurrency(row.costPerAddToCart)}</td>
              <td className="py-4 text-right tabular-nums">{row.purchases}</td>
              <td className="py-4 text-right tabular-nums">
                <span className={`px-2 py-0.5 rounded text-xs font-bold ${Number(row.purchaseRoas) >= 2.5 ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-700'}`}>
                  {row.purchaseRoas}
                </span>
              </td>
              <td className="py-4 text-right tabular-nums">{formatCurrency(row.costPerResult)}</td>
              <td className="py-4 text-right pr-4 tabular-nums">{formatCurrency(row.purchaseConversionValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default function Home() {
  const [theme, setTheme] = useState('light');
  const [timeRange, setTimeRange] = useState('7D');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [currentTime, setCurrentTime] = useState('');
  
  // Data State
  const [apiData, setApiData] = useState({ trend: [], campaigns: { facebook: [], google: [] }, debug: null });
  const [loading, setLoading] = useState(true);

  // Custom Date Picker State
  const [showCustomPicker, setShowCustomPicker] = useState(false);

  // Chart Toggles
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);
  const [showRoas, setShowRoas] = useState(false);

  // --- API Fetching ---
  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/ads-performance?range=${timeRange}`);
        const data = await response.json();
        setApiData(data);
      } catch (error) {
        console.error("Failed to fetch dashboard data", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [timeRange]);

  // --- Helpers ---
  const toggleTheme = () => {
    if (theme === 'light') setTheme('dark');
    else if (theme === 'dark') setTheme('cute');
    else setTheme('light');
  };

  const getThemeColors = () => {
    if (theme === 'cute') return { revenue: '#F472B6', spend: '#A78BFA', roas: '#FBBF24', grid: '#FCE7F3', text: '#9CA3AF' };
    if (theme === 'dark') return { revenue: '#3B82F6', spend: '#6366f1', roas: '#F97316', grid: '#374151', text: '#9CA3AF' };
    return { revenue: '#3B82F6', spend: '#6366f1', roas: '#F97316', grid: '#E5E7EB', text: '#6B7280' };
  };
  const themeColors = getThemeColors();

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 60000); 
    return () => clearInterval(interval);
  }, []);

  const processedData = useMemo(() => {
    if (!apiData.trend) return [];
    return apiData.trend.map(day => {
      let spend = 0, revenue = 0, conversions = 0, roas = 0;
      if (platformFilter === 'Facebook') {
        spend = day.facebook.spend; revenue = day.facebook.revenue; conversions = day.facebook.conversions; roas = day.facebook.roas;
      } else if (platformFilter === 'Google') {
        spend = day.google.spend; revenue = day.google.revenue; conversions = day.google.conversions; roas = day.google.roas;
      } else {
        spend = day.spend; revenue = day.revenue; conversions = day.conversions; roas = day.roas;
      }
      return { name: day.name, spend, revenue, conversions, roas };
    });
  }, [apiData, platformFilter]);

  // --- REAL-TIME KPI CALCULATION ---
  const totals = useMemo(() => {
    const totalSpend = processedData.reduce((acc, curr) => acc + curr.spend, 0);
    const totalRevenue = processedData.reduce((acc, curr) => acc + curr.revenue, 0);
    const totalConversions = processedData.reduce((acc, curr) => acc + (curr.conversions || 0), 0);
    const totalRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : 0;
    
    // Calculate Growth %
    const spendGrowth = calculateGrowth(processedData, 'spend');
    const revGrowth = calculateGrowth(processedData, 'revenue');
    const roasGrowth = calculateGrowth(processedData, 'roas');
    const convGrowth = calculateGrowth(processedData, 'conversions');

    return { totalSpend, totalRevenue, totalRoas, totalConversions, spendGrowth, revGrowth, roasGrowth, convGrowth };
  }, [processedData]);

  const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val);
  const timeFilters = ['Today', '7D', '14D', '30D', 'MTD', '90D', 'YTD', '365D', 'Lifetime', 'Custom'];
  const platformOptions = ['All', 'Facebook', 'Google'];

  const handleTimeRangeClick = (range) => {
    setTimeRange(range);
    if (range === 'Custom') setShowCustomPicker(true); else setShowCustomPicker(false);
  };

  return (
    <div className={`${theme === 'dark' ? 'dark' : ''} ${theme === 'cute' ? 'cute' : ''} transition-colors duration-500`}>
      <div className="min-h-screen font-sans pb-12 transition-colors duration-500 bg-[#F5F5F7] text-gray-900 dark:bg-[#0f1115] dark:text-gray-100 [.cute_&]:bg-pink-50/40 [.cute_&]:text-slate-800">
        
        {/* Navbar */}
        <nav className="sticky top-0 z-30 backdrop-blur-xl border-b px-8 py-4 bg-white/80 border-gray-200 dark:bg-[#1a1d24]/80 dark:border-gray-800 [.cute_&]:bg-white/60 [.cute_&]:border-pink-100">
          <div className="w-full flex flex-col md:flex-row justify-between items-center gap-4 md:gap-0">
            <div className="flex items-center space-x-3 w-full md:w-auto">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center shadow-lg bg-gray-900 text-white dark:bg-white dark:text-gray-900 [.cute_&]:bg-pink-400 [.cute_&]:text-white [.cute_&]:shadow-pink-200">
                <Activity className="w-5 h-5" />
              </div>
              <h1 className="text-xl font-bold tracking-tight">Womads Paid Marketing Report</h1>
            </div>
            <div className="flex items-center space-x-4 w-full md:w-auto justify-end">
              {apiData.source === 'mock' && (
                <span className="text-xs px-2 py-1 rounded bg-yellow-100 text-yellow-800 border border-yellow-200">Demo Mode</span>
              )}
              <div className="hidden lg:flex items-center px-4 py-1.5 rounded-full border bg-gray-100 border-gray-200 text-gray-500 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-400">
                <span className="text-xs font-semibold uppercase tracking-wide mr-2">EST Time</span>
                <span className="text-sm font-mono font-medium">{currentTime}</span>
              </div>
              <button onClick={toggleTheme} className="p-2 rounded-full border shadow-sm transition-all bg-white border-gray-200 text-gray-500 hover:text-gray-900 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-400 dark:hover:text-white">
                {theme === 'light' && <Moon className="w-5 h-5" />}
                {theme === 'dark' && <Heart className="w-5 h-5" />}
                {theme === 'cute' && <Sun className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </nav>

        <div className="w-full px-8 py-8">
          {/* Controls */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between mb-6 gap-6">
            <div className="min-w-[250px]">
              <p className="text-gray-500 dark:text-gray-400 [.cute_&]:text-gray-400">
                Showing data for <span className="font-bold text-gray-900 dark:text-white">{platformFilter} Channels</span>
              </p>
            </div>
            
            <div className="flex flex-col md:flex-row items-center gap-4">
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-1 flex">
                {platformOptions.map((p) => (
                  <button key={p} onClick={() => setPlatformFilter(p)} className={`px-4 py-1.5 text-sm font-medium rounded-md transition-all ${platformFilter === p ? 'bg-gray-900 text-white shadow-sm dark:bg-white dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400'}`}>
                    {p}
                  </button>
                ))}
              </div>
              <div className="hidden md:block w-px h-8 bg-gray-200 dark:bg-gray-700 mx-2"></div>
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-1.5 flex whitespace-nowrap overflow-x-auto">
                {timeFilters.map((range) => (
                  <button key={range} onClick={() => handleTimeRangeClick(range)} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all mx-0.5 ${timeRange === range ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700'}`}>
                    {range}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
             <div className="flex flex-col items-center justify-center h-[600px] text-gray-400">
               <Loader2 className="w-10 h-10 animate-spin mb-4" />
               <p>Fetching secure data...</p>
             </div>
          ) : (
            <>
              {/* KPIs (Now Dynamic!) */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <MetricCard title="Total Spend" value={formatCurrency(totals.totalSpend)} change={totals.spendGrowth} isPositive={totals.spendGrowth < 0} icon={DollarSign} subValue="Aggregated Ad Spend" />
                <MetricCard title="Total Revenue" value={formatCurrency(totals.totalRevenue)} change={totals.revGrowth} isPositive={totals.revGrowth > 0} icon={CreditCard} subValue="Tracked Purchase Value" />
                <MetricCard title="Global ROAS" value={`${totals.totalRoas}x`} change={totals.roasGrowth} isPositive={totals.roasGrowth > 0} icon={Target} subValue="Revenue / Spend" />
                <MetricCard title="Total Conversions" value={totals.totalConversions} change={totals.convGrowth} isPositive={totals.convGrowth > 0} icon={ShoppingCart} subValue="Purchase Events" />
              </div>

              {/* Chart */}
              <div className="grid grid-cols-1 mb-10">
                <Card className="min-h-[500px]">
                  <div className="flex justify-between items-center mb-8">
                     <h3 className="font-bold text-lg text-gray-900 dark:text-white">Performance Trends</h3>
                     <div className="flex gap-2">
                       <button onClick={() => setShowRevenue(!showRevenue)} className={`px-3 py-1 text-xs font-semibold rounded border ${showRevenue ? 'bg-blue-50 border-blue-200 text-blue-700' : 'border-gray-200 text-gray-500'}`}>Revenue</button>
                       <button onClick={() => setShowSpend(!showSpend)} className={`px-3 py-1 text-xs font-semibold rounded border ${showSpend ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'border-gray-200 text-gray-500'}`}>Spend</button>
                       <button onClick={() => setShowRoas(!showRoas)} className={`px-3 py-1 text-xs font-semibold rounded border ${showRoas ? 'bg-orange-50 border-orange-200 text-orange-700' : 'border-gray-200 text-gray-500'}`}>ROAS</button>
                     </div>
                  </div>
                  <div className="h-[400px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={processedData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={themeColors.grid} />
                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 12}} dy={10} />
                        <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 12}} tickFormatter={(value) => `$${value}`} />
                        <YAxis yAxisId="right" orientation="right" hide={!showRoas} axisLine={false} tickLine={false} tick={{fill: themeColors.roas, fontSize: 12}} />
                        <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.15)'}} />
                        <Legend wrapperStyle={{paddingTop: "20px"}} />
                        {showRevenue && <Area yAxisId="left" type="monotone" dataKey="revenue" name="Revenue" stroke={themeColors.revenue} strokeWidth={3} fillOpacity={1} fill="url(#colorRevenue)" />}
                        {showSpend && <Area yAxisId="left" type="monotone" dataKey="spend" name="Spend" stroke={themeColors.spend} strokeWidth={2} fillOpacity={1} fill="url(#colorSpend)" />}
                        {showRoas && <Line yAxisId="right" type="monotone" dataKey="roas" name="ROAS" stroke={themeColors.roas} strokeWidth={2} dot={{r: 4, fill: themeColors.roas}} />}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>

              {/* Campaign Tables */}
              <div className="grid grid-cols-1 gap-8">
                <h2 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">Detailed Campaign Reports</h2>
                <Card>
                  <div className="flex items-center space-x-3 mb-6">
                    <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
                      <Facebook className="w-5 h-5" />
                    </div>
                    <h3 className="font-bold text-lg text-gray-900 dark:text-white">Facebook Ads</h3>
                  </div>
                  <CampaignTable platform="facebook" data={apiData.campaigns.facebook} />
                </Card>
                <Card>
                  <div className="flex items-center space-x-3 mb-6">
                    <div className="p-2 rounded-lg bg-orange-50 text-orange-600">
                      <Search className="w-5 h-5" />
                    </div>
                    <h3 className="font-bold text-lg text-gray-900 dark:text-white">Google Ads</h3>
                  </div>
                  <CampaignTable platform="google" data={apiData.campaigns.google} />
                </Card>
              </div>
              
              {/* DEBUG PANEL */}
              <DebugPanel debug={apiData.debug} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
