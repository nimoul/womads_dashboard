'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, Line, ComposedChart, Legend 
} from 'recharts';
import { 
  ArrowUpRight, ArrowDownRight, Facebook, Search, Activity, DollarSign, ShoppingCart, CreditCard, Target, Terminal, Loader2, Moon, Sun, Heart
} from 'lucide-react';

// --- GROWTH CALCULATOR ---
const calculateGrowth = (data, key) => {
  if (!data || data.length < 2) return 0;
  // Simple Half-Split: Compare 2nd half of data vs 1st half
  const mid = Math.floor(data.length / 2);
  const prev = data.slice(0, mid).reduce((sum, item) => sum + (item[key] || 0), 0);
  const curr = data.slice(mid).reduce((sum, item) => sum + (item[key] || 0), 0);
  
  if (prev === 0) return 0;
  return (((curr - prev) / prev) * 100).toFixed(1);
};

// --- DEBUG PANEL ---
const DebugPanel = ({ debug }) => {
  if (!debug) return null;
  return (
    <div className="mt-12 p-6 bg-gray-950 rounded-xl border border-gray-800 text-left font-mono text-sm overflow-hidden break-all whitespace-pre-wrap shadow-2xl">
      <div className="flex items-center gap-2 mb-6 text-white border-b border-gray-800 pb-2">
        <Terminal className="w-4 h-4 text-green-400" />
        <h3 className="font-bold uppercase tracking-wider">System Diagnostics</h3>
      </div>
      
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 text-gray-400">
        <div>
          <h4 className="text-blue-400 font-bold mb-3 uppercase text-xs tracking-wider">Facebook Integration</h4>
          <ul className="space-y-2">
            <li className="flex justify-between"><span>API Token:</span> <span className={debug.envCheck?.fbToken ? "text-green-400" : "text-red-500"}>{debug.envCheck?.fbToken ? "DETECTED" : "MISSING"}</span></li>
            <li className="flex justify-between"><span>Account ID:</span> <span className={debug.envCheck?.fbAccount ? "text-green-400" : "text-red-500"}>{debug.envCheck?.fbAccount ? "DETECTED" : "MISSING"}</span></li>
            <li className="flex justify-between"><span>Connection:</span> <span className={debug.facebook?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.facebook?.status}</span></li>
            {debug.facebook?.status !== 'Success' && debug.facebook?.status !== 'Not Attempted' && (
               <li className="mt-2 p-3 bg-red-900/10 text-red-400 rounded border border-red-900/20 text-xs">{debug.facebook?.status}</li>
            )}
          </ul>
        </div>

        <div>
          <h4 className="text-orange-400 font-bold mb-3 uppercase text-xs tracking-wider">Google Ads Integration</h4>
          <ul className="space-y-2">
             <li className="flex justify-between"><span>Customer ID:</span> <span className={debug.envCheck?.googleCustId ? "text-green-400" : "text-red-500"}>{debug.envCheck?.googleCustId ? "DETECTED" : "MISSING"}</span></li>
             <li className="flex justify-between"><span>Dev Token:</span> <span className={debug.envCheck?.googleDevToken ? "text-green-400" : "text-red-500"}>{debug.envCheck?.googleDevToken ? "DETECTED" : "MISSING"}</span></li>
             <li className="flex justify-between"><span>OAuth Refresh:</span> <span className={debug.envCheck?.googleRefresh ? "text-green-400" : "text-red-500"}>{debug.envCheck?.googleRefresh ? "DETECTED" : "MISSING"}</span></li>
             <li className="flex justify-between"><span>Token Swap:</span> <span className={debug.google?.tokenSwap === 'Success' ? "text-green-400" : "text-red-500"}>{debug.google?.tokenSwap}</span></li>
             <li className="flex justify-between"><span>API Status:</span> <span className={debug.google?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.google?.status}</span></li>
             {debug.google?.error && (
               <li className="mt-2 p-3 bg-red-900/10 text-red-400 rounded border border-red-900/20 text-xs">{debug.google?.error}</li>
             )}
          </ul>
        </div>
      </div>
    </div>
  );
};

// --- COMPONENTS ---
const MetricCard = ({ title, value, change, isPositive, icon: Icon, subValue }) => (
  <div className="p-6 rounded-3xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-lg transition-all">
    <div className="flex justify-between items-start mb-4">
      <div className="p-2.5 rounded-2xl bg-gray-50 dark:bg-gray-700">
        <Icon className="w-5 h-5 text-gray-900 dark:text-gray-100" />
      </div>
      <div className={`flex items-center space-x-1 text-sm font-medium ${isPositive ? 'text-emerald-600' : 'text-rose-500'}`}>
        <span>{change > 0 ? '+' : ''}{change}%</span>
        {isPositive ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
      </div>
    </div>
    <div>
      <p className="text-sm font-medium text-gray-400 mb-1">{title}</p>
      <h3 className="text-2xl font-bold text-gray-900 dark:text-white">{value}</h3>
      <p className="text-xs text-gray-400 mt-1">{subValue}</p>
    </div>
  </div>
);

const CampaignTable = ({ data }) => {
  const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(val);
  if (!data || data.length === 0) return <div className="p-6 text-gray-400 text-sm">No active campaigns found.</div>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50">
            <th className="py-3 pl-4 text-xs font-bold text-gray-500 uppercase tracking-wide min-w-[200px]">Campaign Name</th>
            <th className="py-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">Amount Spent</th>
            <th className="py-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">CTR</th>
            <th className="py-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">Purchases</th>
            <th className="py-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">ROAS</th>
            <th className="py-3 text-right pr-4 text-xs font-bold text-gray-500 uppercase tracking-wide">Conv. Value</th>
          </tr>
        </thead>
        <tbody className="text-sm text-gray-700 dark:text-gray-300">
          {data.map((row) => (
            <tr key={row.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/50">
              <td className="py-4 pl-4 font-medium flex items-center space-x-2">
                <span className={`w-2 h-2 rounded-full ${row.status === 'Active' ? 'bg-emerald-500' : 'bg-gray-300'}`}></span>
                <span className="truncate max-w-[200px]" title={row.name}>{row.name}</span>
              </td>
              <td className="py-4 text-right tabular-nums">{formatCurrency(row.amountSpent)}</td>
              <td className="py-4 text-right tabular-nums">{row.ctr}%</td>
              <td className="py-4 text-right tabular-nums">{row.purchases}</td>
              <td className="py-4 text-right tabular-nums font-bold text-gray-900 dark:text-white">{row.purchaseRoas}x</td>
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
  const [apiData, setApiData] = useState({ trend: [], campaigns: { facebook: [], google: [] }, debug: null });
  const [loading, setLoading] = useState(true);
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);
  const [showRoas, setShowRoas] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/ads-performance?range=${timeRange}`);
        const data = await response.json();
        setApiData(data);
      } catch (error) { console.error(error); } 
      finally { setLoading(false); }
    };
    fetchData();
  }, [timeRange]);

  const processedData = useMemo(() => {
    if (!apiData.trend) return [];
    return apiData.trend.map(day => {
      let s = 0, r = 0, c = 0, roas = 0;
      if (platformFilter === 'Facebook') { s=day.facebook.spend; r=day.facebook.revenue; c=day.facebook.conversions; roas=day.facebook.roas; }
      else if (platformFilter === 'Google') { s=day.google.spend; r=day.google.revenue; c=day.google.conversions; roas=day.google.roas; }
      else { s=day.spend; r=day.revenue; c=day.conversions; roas=day.roas; }
      return { name: day.name, spend: s, revenue: r, conversions: c, roas };
    });
  }, [apiData, platformFilter]);

  const totals = useMemo(() => {
    const s = processedData.reduce((acc, curr) => acc + curr.spend, 0);
    const r = processedData.reduce((acc, curr) => acc + curr.revenue, 0);
    const c = processedData.reduce((acc, curr) => acc + curr.conversions, 0);
    const roas = s > 0 ? (r / s).toFixed(2) : 0;
    return { 
      spend: s, revenue: r, roas, conversions: c,
      spendGrowth: calculateGrowth(processedData, 'spend'),
      revGrowth: calculateGrowth(processedData, 'revenue'),
      roasGrowth: calculateGrowth(processedData, 'roas'),
      convGrowth: calculateGrowth(processedData, 'conversions')
    };
  }, [processedData]);

  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light');
  const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val);

  return (
    <div className={`${theme} transition-colors duration-500`}>
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-[#0f1115] text-gray-900 dark:text-gray-100 font-sans pb-12">
        <nav className="sticky top-0 z-30 bg-white/80 dark:bg-[#1a1d24]/80 backdrop-blur-xl border-b px-8 py-4 border-gray-200 dark:border-gray-800">
          <div className="flex justify-between items-center">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center"><Activity className="w-5 h-5" /></div>
              <h1 className="text-xl font-bold">Womads Paid Marketing Report</h1>
            </div>
            <div className="flex items-center space-x-4">
               {apiData.source === 'mock' && <span className="text-xs px-2 py-1 bg-yellow-100 text-yellow-800 rounded">Demo Mode</span>}
               <button onClick={toggleTheme} className="p-2 rounded-full bg-white border shadow-sm dark:bg-gray-800 dark:border-gray-700">{theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}</button>
            </div>
          </div>
        </nav>

        <div className="w-full px-8 py-8">
          <div className="flex flex-col xl:flex-row justify-between mb-6 gap-6 items-center">
             <h2 className="text-3xl font-bold min-w-[200px]">Overview</h2>
             <div className="flex gap-4">
                <div className="bg-white dark:bg-gray-800 p-1 rounded-lg border shadow-sm flex">
                   {['All', 'Facebook', 'Google'].map(p => (
                     <button key={p} onClick={() => setPlatformFilter(p)} className={`px-4 py-1.5 text-sm font-medium rounded-md ${platformFilter === p ? 'bg-gray-900 text-white' : 'text-gray-500'}`}>{p}</button>
                   ))}
                </div>
                <div className="bg-white dark:bg-gray-800 p-1 rounded-lg border shadow-sm flex overflow-x-auto">
                   {['7D', '14D', '30D', 'MTD', '90D', 'Lifetime'].map(r => (
                     <button key={r} onClick={() => setTimeRange(r)} className={`px-3 py-1.5 text-xs font-bold rounded-md ${timeRange === r ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>{r}</button>
                   ))}
                </div>
             </div>
          </div>

          {loading ? (
             <div className="h-[600px] flex flex-col items-center justify-center text-gray-400"><Loader2 className="w-10 h-10 animate-spin mb-4" /><p>Fetching Data...</p></div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
                <MetricCard title="Total Spend" value={formatCurrency(totals.spend)} change={totals.spendGrowth} isPositive={totals.spendGrowth < 0} icon={DollarSign} subValue="Ad Spend" />
                <MetricCard title="Total Revenue" value={formatCurrency(totals.revenue)} change={totals.revGrowth} isPositive={totals.revGrowth > 0} icon={CreditCard} subValue="Revenue" />
                <MetricCard title="Global ROAS" value={`${totals.roas}x`} change={totals.roasGrowth} isPositive={totals.roasGrowth > 0} icon={Target} subValue="ROAS" />
                <MetricCard title="Conversions" value={totals.conversions} change={totals.convGrowth} isPositive={totals.convGrowth > 0} icon={ShoppingCart} subValue="Orders" />
              </div>

              <div className="grid grid-cols-1 mb-10">
                <div className="p-6 rounded-3xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-sm">
                   <div className="flex justify-between items-center mb-8">
                      <h3 className="font-bold text-lg">Performance Trends</h3>
                      <div className="flex gap-2">
                        <button onClick={() => setShowRevenue(!showRevenue)} className={`px-3 py-1 text-xs rounded border ${showRevenue ? 'bg-blue-50 text-blue-700 border-blue-200' : 'text-gray-500'}`}>Revenue</button>
                        <button onClick={() => setShowSpend(!showSpend)} className={`px-3 py-1 text-xs rounded border ${showSpend ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'text-gray-500'}`}>Spend</button>
                      </div>
                   </div>
                   <div className="h-[400px]">
                     <ResponsiveContainer width="100%" height="100%">
                       <ComposedChart data={processedData}>
                         <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                         <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#9CA3AF', fontSize: 12}} dy={10} />
                         <YAxis axisLine={false} tickLine={false} tick={{fill: '#9CA3AF', fontSize: 12}} tickFormatter={(val) => `$${val}`} />
                         <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                         <Legend wrapperStyle={{paddingTop: "40px"}} />
                         {showRevenue && <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#3B82F6" fill="url(#colorRevenue)" strokeWidth={3} />}
                         {showSpend && <Area type="monotone" dataKey="spend" name="Spend" stroke="#6366f1" fill="url(#colorSpend)" strokeWidth={2} />}
                         <defs>
                           <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#3B82F6" stopOpacity={0.1}/><stop offset="95%" stopColor="#3B82F6" stopOpacity={0}/></linearGradient>
                           <linearGradient id="colorSpend" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#6366f1" stopOpacity={0.1}/><stop offset="95%" stopColor="#6366f1" stopOpacity={0}/></linearGradient>
                         </defs>
                       </ComposedChart>
                     </ResponsiveContainer>
                   </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                 <div className="p-6 rounded-3xl bg-white dark:bg-gray-800 border shadow-sm">
                    <div className="flex items-center space-x-2 mb-6"><Facebook className="w-5 h-5 text-blue-600" /><h3 className="font-bold">Facebook Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.facebook} />
                 </div>
                 <div className="p-6 rounded-3xl bg-white dark:bg-gray-800 border shadow-sm">
                    <div className="flex items-center space-x-2 mb-6"><Search className="w-5 h-5 text-orange-600" /><h3 className="font-bold">Google Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.google} />
                 </div>
              </div>

              <DebugPanel debug={apiData.debug} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
