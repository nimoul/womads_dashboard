'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, Line, ComposedChart, Legend 
} from 'recharts';
import { 
  ArrowUpRight, ArrowDownRight, Facebook, Search, Activity, DollarSign, ShoppingCart, CreditCard, Target, Terminal, Loader2, Moon, Sun, Heart, Download
} from 'lucide-react';

// --- HELPERS ---
const calculateGrowth = (data, key) => {
  if (!data || data.length < 2) return 0;
  const mid = Math.floor(data.length / 2);
  const prev = data.slice(0, mid).reduce((sum, item) => sum + (item[key] || 0), 0);
  const curr = data.slice(mid).reduce((sum, item) => sum + (item[key] || 0), 0);
  if (prev === 0) return curr > 0 ? 100 : 0;
  return (((curr - prev) / prev) * 100).toFixed(1);
};

// Robust ROAS Growth Calculator (Avoids summing ratios)
const calculateRoasGrowth = (data) => {
  if (!data || data.length < 2) return 0;
  const mid = Math.floor(data.length / 2);
  
  const prevSpend = data.slice(0, mid).reduce((sum, item) => sum + item.spend, 0);
  const prevRev = data.slice(0, mid).reduce((sum, item) => sum + item.revenue, 0);
  const currSpend = data.slice(mid).reduce((sum, item) => sum + item.spend, 0);
  const currRev = data.slice(mid).reduce((sum, item) => sum + item.revenue, 0);

  const prevRoas = prevSpend > 0 ? prevRev / prevSpend : 0;
  const currRoas = currSpend > 0 ? currRev / currSpend : 0;

  if (prevRoas === 0) return currRoas > 0 ? 100 : 0;
  return (((currRoas - prevRoas) / prevRoas) * 100).toFixed(1);
};

const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val);

const getTimeLabel = (range) => {
  if(range === 'Today') return "Today";
  if(range === '7D') return "Last 7 Days";
  if(range === '14D') return "Last 14 Days";
  if(range === '30D') return "Last 30 Days";
  if(range === 'MTD') return "Month to Date";
  if(range === 'YTD') return "Year to Date";
  return range;
}

const getCompareLabel = (range) => {
  if(range === 'Today') return "vs yesterday";
  return `vs previous ${range.toLowerCase()} period`;
}

// --- COMPONENTS ---
const MetricCard = ({ title, value, change, isPositive, icon: Icon, subValue, timeLabel, compareLabel, theme }) => (
  <div className={`p-6 rounded-3xl shadow-sm hover:shadow-lg transition-all border
    ${theme === 'cute' 
      ? 'bg-white border-pink-100 shadow-pink-100/50' 
      : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'
    }
  `}>
    <div className="flex justify-between items-start mb-4">
      <div className={`p-2.5 rounded-2xl ${theme === 'cute' ? 'bg-pink-100 text-pink-600' : 'bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100'}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div className={`flex items-center space-x-1 text-sm font-medium ${isPositive ? (theme === 'cute' ? 'text-teal-500' : 'text-emerald-600') : (theme === 'cute' ? 'text-rose-400' : 'text-rose-500')}`}>
        <span>{change > 0 ? '+' : ''}{change}%</span>
        {isPositive ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
      </div>
    </div>
    <div>
      <div className="flex justify-between items-end">
         <p className={`text-sm font-medium mb-1 ${theme === 'cute' ? 'text-gray-400' : 'text-gray-400'}`}>{title}</p>
         <span className="text-[10px] text-gray-400 uppercase tracking-wide bg-gray-50 dark:bg-gray-700 px-2 py-0.5 rounded">{timeLabel}</span>
      </div>
      <h3 className={`text-2xl font-bold ${theme === 'cute' ? 'text-gray-800' : 'text-gray-900 dark:text-white'}`}>{value}</h3>
      <p className={`text-xs mt-1 ${theme === 'cute' ? 'text-gray-400' : 'text-gray-400'}`}>
        {compareLabel}
      </p>
    </div>
  </div>
);

const CampaignTable = ({ data, theme }) => {
  if (!data || data.length === 0) return <div className="p-6 text-gray-400 text-sm">No active campaigns found.</div>;
  const fmt = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(v);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse min-w-[1000px]">
        <thead>
          <tr className={`border-b text-xs uppercase tracking-wide
            ${theme === 'cute' ? 'border-pink-100 bg-pink-50/30 text-gray-500' : 'border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 text-gray-500'}
          `}>
            <th className="py-3 pl-4 font-bold min-w-[200px]">Campaign</th>
            <th className="py-3 text-right font-bold">Spend</th>
            <th className="py-3 text-right font-bold">CTR</th>
            <th className="py-3 text-right font-bold">Add to Cart</th>
            <th className="py-3 text-right font-bold">Cost/ATC</th>
            <th className="py-3 text-right font-bold">Purchases</th>
            <th className="py-3 text-right font-bold">Cost/Res</th>
            <th className="py-3 text-right font-bold">ROAS</th>
            <th className="py-3 text-right pr-4 font-bold">Value</th>
          </tr>
        </thead>
        <tbody className={`text-sm ${theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300'}`}>
          {data.map((row) => (
            <tr key={row.id} className={`border-b transition-colors
               ${theme === 'cute' ? 'border-pink-50 hover:bg-pink-50/30' : 'border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/50'}
            `}>
              <td className="py-4 pl-4 font-medium"><div className="truncate max-w-[200px]" title={row.name}>{row.name}</div></td>
              <td className="py-4 text-right tabular-nums">{fmt(row.amountSpent)}</td>
              <td className="py-4 text-right tabular-nums">{row.ctr}%</td>
              <td className="py-4 text-right tabular-nums">{row.addToCarts}</td>
              <td className="py-4 text-right tabular-nums">{fmt(row.costPerAddToCart)}</td>
              <td className="py-4 text-right tabular-nums">{row.purchases}</td>
              <td className="py-4 text-right tabular-nums">{fmt(row.costPerResult)}</td>
              <td className={`py-4 text-right tabular-nums font-bold ${theme === 'cute' ? 'text-gray-800' : 'text-gray-900 dark:text-white'}`}>{row.purchaseRoas}x</td>
              <td className="py-4 text-right pr-4 tabular-nums">{fmt(row.purchaseConversionValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default function Home() {
  const [theme, setTheme] = useState('light'); // 'light' | 'dark' | 'cute'
  const [timeRange, setTimeRange] = useState('7D');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [apiData, setApiData] = useState({ trend: [], campaigns: { facebook: [], google: [] }, debug: null });
  const [loading, setLoading] = useState(true);
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);
  const [currentTime, setCurrentTime] = useState('');

  // Clock
  useEffect(() => {
    const t = () => setCurrentTime(new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }));
    t(); const i = setInterval(t, 60000); return () => clearInterval(i);
  }, []);

  // API Call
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
    
    // Fixed Growth Logic
    const sG = calculateGrowth(processedData, 'spend');
    const rG = calculateGrowth(processedData, 'revenue');
    const cG = calculateGrowth(processedData, 'conversions');
    const roasG = calculateRoasGrowth(processedData); // Separate helper for ROAS

    return { 
      spend: s, revenue: r, roas, conversions: c,
      spendGrowth: sG, revGrowth: rG, roasGrowth: roasG, convGrowth: cG
    };
  }, [processedData]);

  const toggleTheme = () => {
    if (theme === 'light') setTheme('dark');
    else if (theme === 'dark') setTheme('cute');
    else setTheme('light');
  };

  const getThemeColors = () => {
    if (theme === 'cute') return { revenue: '#F472B6', spend: '#A78BFA', grid: '#FCE7F3', text: '#9CA3AF' };
    if (theme === 'dark') return { revenue: '#3B82F6', spend: '#6366f1', grid: '#374151', text: '#9CA3AF' };
    return { revenue: '#3B82F6', spend: '#6366f1', grid: '#E5E7EB', text: '#6B7280' };
  };
  const themeColors = getThemeColors();
  
  const handleDownloadDebug = () => {
    if (!apiData.debug) return;
    const blob = new Blob([JSON.stringify(apiData.debug, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'womads-debug-log.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className={`${theme} transition-colors duration-500`}>
      <div className={`min-h-screen font-sans pb-12 
        ${theme === 'cute' ? 'bg-pink-50/30 text-slate-800' : 'bg-[#F5F5F7] dark:bg-[#0f1115] text-gray-900 dark:text-gray-100'}
      `}>
        <nav className={`sticky top-0 z-30 backdrop-blur-xl border-b px-8 py-4 
           ${theme === 'cute' ? 'bg-white/60 border-pink-100' : 'bg-white/80 dark:bg-[#1a1d24]/80 border-gray-200 dark:border-gray-800'}
        `}>
          <div className="flex justify-between items-center">
            <div className="flex items-center space-x-3">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center 
                 ${theme === 'cute' ? 'bg-pink-400 text-white shadow-pink-200' : 'bg-gray-900 text-white'}
              `}><Activity className="w-5 h-5" /></div>
              <h1 className="text-xl font-bold">Womads Paid Marketing Report</h1>
            </div>
            <div className="flex items-center space-x-4">
               {apiData.source === 'mock' && <span className="text-xs px-2 py-1 bg-yellow-100 text-yellow-800 rounded">Demo Mode</span>}
               <div className={`hidden lg:flex items-center px-4 py-1.5 rounded-full border
                  ${theme === 'cute' ? 'bg-white border-pink-100 text-pink-400' : 'bg-gray-100 border-gray-200 text-gray-500 dark:bg-gray-800 dark:border-gray-700'}
               `}><span className="text-xs font-bold mr-2">EST</span><span className="text-sm font-mono">{currentTime}</span></div>
               <button onClick={toggleTheme} className={`p-2 rounded-full border shadow-sm 
                  ${theme === 'cute' ? 'bg-white border-pink-200 text-pink-400 hover:text-pink-600' : 'bg-white border-gray-200 dark:bg-gray-800 dark:border-gray-700'}
               `}>
                 {theme === 'light' && <Moon className="w-5 h-5" />}
                 {theme === 'dark' && <Heart className="w-5 h-5" />}
                 {theme === 'cute' && <Sun className="w-5 h-5" />}
               </button>
            </div>
          </div>
        </nav>

        <div className="w-full px-8 py-8">
          <div className="flex flex-col xl:flex-row justify-between mb-6 gap-6 items-center">
             <div className="min-w-[200px]">
                <h2 className="text-3xl font-bold">Overview</h2>
                <p className={`text-sm mt-1 ${theme === 'cute' ? 'text-gray-400' : 'text-gray-500'}`}>Data for {platformFilter} Channels</p>
             </div>
             <div className="flex gap-4 items-center">
                <div className={`p-1 rounded-lg border shadow-sm flex
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                   {['All', 'Facebook', 'Google'].map(p => (
                     <button key={p} onClick={() => setPlatformFilter(p)} className={`px-4 py-1.5 text-sm font-medium rounded-md 
                        ${platformFilter === p 
                           ? (theme === 'cute' ? 'bg-pink-400 text-white' : 'bg-gray-900 text-white') 
                           : 'text-gray-500'}
                     `}>{p}</button>
                   ))}
                </div>
                <div className={`p-1 rounded-lg border shadow-sm flex overflow-x-auto max-w-[600px]
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                   {['Today', '7D', '14D', '30D', 'MTD', '90D', 'YTD', '365D', 'Lifetime', 'Custom'].map(r => (
                     <button key={r} onClick={() => setTimeRange(r)} className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap 
                        ${timeRange === r 
                           ? (theme === 'cute' ? 'bg-pink-400 text-white' : 'bg-blue-600 text-white') 
                           : 'text-gray-500'}
                     `}>{r}</button>
                   ))}
                </div>
             </div>
          </div>

          {loading ? (
             <div className="h-[600px] flex flex-col items-center justify-center text-gray-400"><Loader2 className="w-10 h-10 animate-spin mb-4" /><p>Fetching Data...</p></div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
                <MetricCard title="Total Spend" value={formatCurrency(totals.spend)} change={totals.spendGrowth} isPositive={true} icon={DollarSign} subValue="Ad Spend" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Total Revenue" value={formatCurrency(totals.revenue)} change={totals.revGrowth} isPositive={totals.revGrowth > 0} icon={CreditCard} subValue="Revenue" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Global ROAS" value={`${totals.roas}x`} change={totals.roasGrowth} isPositive={totals.roasGrowth > 0} icon={Target} subValue="ROAS" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Purchases" value={totals.conversions} change={totals.convGrowth} isPositive={totals.convGrowth > 0} icon={ShoppingCart} subValue="Orders" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
              </div>

              <div className="grid grid-cols-1 mb-10">
                <div className={`p-6 rounded-3xl border shadow-sm min-h-[500px]
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'}
                `}>
                   <div className="flex justify-between items-center mb-8">
                      <h3 className="font-bold text-lg">Performance Trends</h3>
                      <div className="flex gap-2">
                        <button onClick={() => setShowRevenue(!showRevenue)} className={`px-3 py-1 text-xs rounded border ${showRevenue ? (theme === 'cute' ? 'bg-pink-50 text-pink-700 border-pink-200' : 'bg-blue-50 text-blue-700 border-blue-200') : 'text-gray-500'}`}>Revenue</button>
                        <button onClick={() => setShowSpend(!showSpend)} className={`px-3 py-1 text-xs rounded border ${showSpend ? (theme === 'cute' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200') : 'text-gray-500'}`}>Spend</button>
                      </div>
                   </div>
                   <div className="h-[400px]">
                     <ResponsiveContainer width="100%" height="100%">
                       <ComposedChart data={processedData}>
                         <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={themeColors.grid} />
                         <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 12}} dy={10} />
                         <YAxis axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 12}} tickFormatter={(val) => `$${val}`} />
                         <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                         <Legend wrapperStyle={{paddingTop: "40px"}} />
                         {showRevenue && <Area type="monotone" dataKey="revenue" name="Revenue" stroke={themeColors.revenue} fill={themeColors.revenue} fillOpacity={0.1} strokeWidth={3} />}
                         {showSpend && <Area type="monotone" dataKey="spend" name="Spend" stroke={themeColors.spend} fill={themeColors.spend} fillOpacity={0.1} strokeWidth={2} />}
                       </ComposedChart>
                     </ResponsiveContainer>
                   </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-8">
                 <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Facebook className={`w-5 h-5 ${theme === 'cute' ? 'text-blue-500' : 'text-blue-600'}`} /><h3 className="font-bold">Facebook Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.facebook} theme={theme} />
                 </div>
                 <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Search className={`w-5 h-5 ${theme === 'cute' ? 'text-orange-500' : 'text-orange-600'}`} /><h3 className="font-bold">Google Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.google} theme={theme} />
                 </div>
              </div>

              <div className="mt-12 p-6 bg-gray-950 rounded-xl text-left border border-gray-800">
                 <div className="flex justify-between items-center mb-4">
                    <h3 className="text-white font-mono text-sm uppercase"><Terminal className="inline w-4 h-4 mr-2" />System Status</h3>
                    <button onClick={handleDownloadDebug} className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded"><Download className="w-3 h-3" /> Download Logs</button>
                 </div>
                 <div className="grid grid-cols-2 gap-4 text-xs font-mono text-gray-400">
                    <div>
                       <p>FB Status: <span className={apiData.debug?.facebook.status === 'Success' ? 'text-green-400' : 'text-red-500'}>{apiData.debug?.facebook.status}</span></p>
                    </div>
                    <div>
                       <p>Google Status: <span className={apiData.debug?.google.status === 'Success' ? 'text-green-400' : 'text-red-500'}>{apiData.debug?.google.status}</span></p>
                       {apiData.debug?.google.logs?.length > 0 && <p className="mt-1 text-gray-600 truncate">{apiData.debug.google.logs[apiData.debug.google.logs.length-1]}</p>}
                    </div>
                 </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
