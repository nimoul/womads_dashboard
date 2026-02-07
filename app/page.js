'use client';

// ==========================================
// 🔧 DEBUG TOGGLE
// Set to 'true' to show JSON download, Campaign IDs and Inspector
// Set to 'false' to hide them for a cleaner UI
const ENABLE_DEBUG_MODE = false;
// ==========================================

import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, Line, ComposedChart, Legend, Rectangle, PieChart, Pie, Cell
} from 'recharts';
import { 
  ArrowUpRight, ArrowDownRight, Facebook, Search, Activity, DollarSign, ShoppingCart, CreditCard, Target, Terminal, Loader2, Moon, Sun, Download, ChevronDown, ChevronUp, Lock, BarChart2, TrendingUp, Calendar, X, Heart, LogOut, Pin, Mail, FileJson, Bug, Play, ToggleLeft, ToggleRight, CheckSquare, Square, ArrowUpDown, ShoppingBag, MousePointer, ChevronLeft, ChevronRight, User, Eye, Package, AlertCircle, CheckCircle2, HelpCircle, BrainCircuit, Leaf, RefreshCw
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

const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val);
const formatNumber = (val) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(val);

const getTimeLabel = (range) => {
  if(range === 'Today') return "TODAY";
  if(range === 'Yesterday') return "YESTERDAY";
  return range.toUpperCase();
}

const getCompareLabel = (range) => {
  if(range === 'Today') return "vs yesterday";
  if(range === 'Yesterday') return "vs day before";
  return `vs prev ${range.toLowerCase()}`;
}

// --- HELPER: FILL DATE RANGE (FIXED FOR TIMEZONE GAP) ---
const fillDataWithDateRange = (dataMap, startDate, endDate, defaultObj) => {
    if (!startDate || !endDate) return Object.values(dataMap);

    const filledData = [];
    // Append T12:00:00 to avoid timezone rolling the date back
    let current = new Date(startDate + 'T12:00:00'); 
    const end = new Date(endDate + 'T12:00:00');

    while (current <= end) {
        const dateStr = current.toISOString().split('T')[0];
        
        if (dataMap[dateStr]) {
            // FIX: Re-generate the name property to ensure it uses the T12:00:00 logic
            // even if the existing object had a bad name
            filledData.push({
                ...dataMap[dateStr],
                name: new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric'})
            });
        } else {
            // Create empty entry for missing day
            filledData.push({
                ...defaultObj,
                dateObj: dateStr,
                // FIX: Append T12:00:00 so new Date() doesn't treat it as UTC midnight and roll back
                name: new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric'}),
            });
        }
        current.setDate(current.getDate() + 1);
    }
    return filledData;
};


// --- ATTRIBUTION PROGRESS BAR LOGIC ---
const AttributionRealityCheck = ({ shopifyOrders, platformTotals, theme }) => {
    // 1. Calculate Reality (Matched Attribution)
    const matchedStats = useMemo(() => {
        const stats = {
            facebook: 0,
            google: 0,
            pinterest: 0,
            klaviyo: 0,
            organic: 0,
            direct: 0
        };

        if (shopifyOrders) {
            shopifyOrders.forEach(o => {
                const channel = o.attribution_channel || 'Direct';
                const lower = channel.toLowerCase();
                if (lower.includes('facebook')) stats.facebook++;
                else if (lower.includes('google')) stats.google++;
                else if (lower.includes('pinterest')) stats.pinterest++;
                else if (lower.includes('email') || lower.includes('klaviyo')) stats.klaviyo++;
                else if (lower.includes('organic') || lower.includes('referral')) stats.organic++;
                else stats.organic++; // Direct falls into Organic bucket for simplicity in visual balance
            });
        }
        return stats;
    }, [shopifyOrders]);

    // 2. Platform Claims
    const claims = {
        facebook: platformTotals?.facebook?.orders || 0,
        google: platformTotals?.google?.orders || 0,
        pinterest: platformTotals?.pinterest?.orders || 0,
        klaviyo: (platformTotals?.klaviyoCampaigns?.orders || 0) + (platformTotals?.klaviyoFlows?.orders || 0),
        organic: 0 // Organic doesn't "claim" orders via API
    };

    const getDiscrepancy = (platformKey) => {
        const matched = matchedStats[platformKey];
        const claimed = claims[platformKey];
        
        // Special Case for Organic
        if (platformKey === 'organic') {
            return { diff: 0, percent: 0, status: 'Bonus' };
        }

        if (claimed === 0) return { diff: 0, label: 'No Data' };
        const diff = claimed - matched;
        return { 
            diff, 
            percent: Math.round((diff / claimed) * 100),
            status: diff > 0 ? 'Over-reporting' : 'Under-reporting'
        };
    };

    const fbDisc = getDiscrepancy('facebook');
    const googleDisc = getDiscrepancy('google');
    const pinDisc = getDiscrepancy('pinterest');
    const emailDisc = getDiscrepancy('klaviyo');
    const organicDisc = getDiscrepancy('organic');

    const PlatformRow = ({ name, icon: Icon, colorClass, bgClass, matched, claimed, discrepancy, isOrganic }) => {
        // Logic for Progress Bar
        const fillPercent = claimed > 0 ? Math.min((matched / claimed) * 100, 100) : 0;
        const progressColor = matched >= claimed ? 'bg-emerald-500' : 'bg-blue-500';

        return (
            <div className={`flex flex-col md:flex-row items-start md:items-center justify-between p-3 rounded-xl mb-2 border ${theme === 'cute' ? 'bg-white border-pink-50' : 'bg-gray-900/50 border-gray-800'}`}>
                <div className="flex items-center gap-3 mb-2 md:mb-0 w-full md:w-1/4">
                    <div className={`p-1.5 rounded-lg ${bgClass}`}>
                        <Icon className={`w-4 h-4 ${colorClass}`} />
                    </div>
                    <div>
                        <h4 className="font-bold text-xs">{name}</h4>
                    </div>
                </div>

                {/* Reality vs Claim Bar */}
                <div className="flex-1 w-full md:px-4 mb-2 md:mb-0">
                    <div className="flex justify-between text-[10px] mb-1 uppercase tracking-wider font-bold">
                        <span className={matched >= claimed ? "text-emerald-500" : "text-blue-500"}>Matched: {matched}</span>
                        <span className="text-gray-400">{isOrganic ? 'Free Traffic' : `Claimed: ${claimed}`}</span>
                    </div>
                    <div className="h-2 w-full bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden relative">
                        {/* Claimed Base (Gray) - Not strictly needed if we just show empty space, but helps visualize "total claimed" capacity */}
                        {!isOrganic && <div className="absolute top-0 left-0 h-full bg-transparent w-full"></div>}
                        
                        {/* Matched Reality (Color) */}
                        <div 
                            className={`absolute top-0 left-0 h-full ${isOrganic ? 'bg-emerald-500' : progressColor} transition-all duration-1000 rounded-full`} 
                            style={{ width: isOrganic ? '100%' : `${fillPercent}%` }}
                        ></div>
                    </div>
                </div>

                {/* Verdict */}
                <div className="w-full md:w-1/4 text-right">
                    {isOrganic ? (
                         <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold bg-gray-100 text-gray-600 border-gray-200">
                            <Leaf className="w-3 h-3" />
                            Organic
                        </div>
                    ) : claimed > 0 ? (
                        <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                            discrepancy.diff > 0 
                            ? 'bg-amber-50 text-amber-600 border-amber-200' 
                            : discrepancy.diff < 0 
                                ? 'bg-blue-50 text-blue-600 border-blue-200' 
                                : 'bg-emerald-50 text-emerald-600 border-emerald-200'
                        }`}>
                            {discrepancy.diff > 0 ? <AlertCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {discrepancy.diff > 0 ? `+${discrepancy.percent}% Over` : discrepancy.diff < 0 ? `${discrepancy.percent}% Under` : '100% Match'}
                        </div>
                    ) : (
                        <span className="text-[10px] text-gray-400">No Ads Data</span>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className={`w-full p-6 rounded-3xl border shadow-lg mb-8 relative overflow-hidden
            ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-black border-gray-800 text-white'}
        `}>
            {/* Header */}
            <div className="relative z-10 flex items-center gap-3 mb-6">
                <div className={`p-3 rounded-2xl ${theme === 'cute' ? 'bg-pink-100 text-pink-600' : 'bg-purple-900/30 text-purple-400'}`}>
                    <BrainCircuit className="w-6 h-6" />
                </div>
                <div>
                    <h2 className="text-xl font-bold">Attribution Reality Check</h2>
                    <p className={`text-sm ${theme === 'cute' ? 'text-gray-500' : 'text-gray-400'}`}>Comparing verified Shopify orders against Ad Platform claims.</p>
                </div>
            </div>

            {/* Main Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 relative z-10">
                {/* Left: The Reality Pie */}
                <div className="col-span-1 flex flex-col items-center justify-center p-6 bg-gray-50 dark:bg-gray-900/50 rounded-2xl border border-gray-100 dark:border-gray-800">
                    <div className="text-center mb-4">
                        <div className="text-3xl font-black">{shopifyOrders?.length || 0}</div>
                        <div className="text-xs font-bold uppercase tracking-widest text-gray-400">Total Verified Orders</div>
                    </div>
                    <div className="w-full h-[180px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={[
                                        { name: 'Facebook', value: matchedStats.facebook, fill: '#1877F2' },
                                        { name: 'Google', value: matchedStats.google, fill: '#34A853' },
                                        { name: 'Email', value: matchedStats.klaviyo, fill: '#4B5563' },
                                        { name: 'Pinterest', value: matchedStats.pinterest, fill: '#E60023' },
                                        { name: 'Organic', value: matchedStats.organic, fill: '#94a3b8' },
                                    ]}
                                    cx="50%" cy="50%" innerRadius={50} outerRadius={70} paddingAngle={2} dataKey="value" stroke="none"
                                />
                                <Tooltip />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 mt-2">
                        <span className="flex items-center gap-1 text-[10px]"><span className="w-2 h-2 rounded-full bg-[#1877F2]"></span> FB</span>
                        <span className="flex items-center gap-1 text-[10px]"><span className="w-2 h-2 rounded-full bg-[#34A853]"></span> Google</span>
                        <span className="flex items-center gap-1 text-[10px]"><span className="w-2 h-2 rounded-full bg-[#4B5563]"></span> Email</span>
                        <span className="flex items-center gap-1 text-[10px]"><span className="w-2 h-2 rounded-full bg-[#94a3b8]"></span> Organic</span>
                    </div>
                </div>

                {/* Right: The Breakdown List */}
                <div className="col-span-1 lg:col-span-2">
                    <PlatformRow 
                        name="Facebook Ads" 
                        icon={Facebook} 
                        colorClass="text-blue-500" 
                        bgClass="bg-blue-500/10" 
                        matched={matchedStats.facebook} 
                        claimed={claims.facebook} 
                        discrepancy={fbDisc} 
                    />
                    <PlatformRow 
                        name="Google Ads" 
                        icon={Search} 
                        colorClass="text-green-500" 
                        bgClass="bg-green-500/10" 
                        matched={matchedStats.google} 
                        claimed={claims.google} 
                        discrepancy={googleDisc} 
                    />
                    <PlatformRow 
                        name="Klaviyo Email" 
                        icon={Mail} 
                        colorClass="text-gray-500" 
                        bgClass="bg-gray-500/10" 
                        matched={matchedStats.klaviyo} 
                        claimed={claims.klaviyo} 
                        discrepancy={emailDisc} 
                    />
                    <PlatformRow 
                        name="Pinterest" 
                        icon={Pin} 
                        colorClass="text-red-500" 
                        bgClass="bg-red-500/10" 
                        matched={matchedStats.pinterest} 
                        claimed={claims.pinterest} 
                        discrepancy={pinDisc} 
                    />
                    <PlatformRow 
                        name="Organic / Direct" 
                        icon={Leaf} 
                        colorClass="text-emerald-600" 
                        bgClass="bg-emerald-500/10" 
                        matched={matchedStats.organic} 
                        claimed={0} 
                        discrepancy={organicDisc}
                        isOrganic={true}
                    />
                </div>
            </div>
        </div>
    );
};


// --- UPDATED ORDERS TABLE (ALWAYS VISIBLE) ---
const ShopifyOrdersTable = ({ orders, theme }) => {
    const [isListExpanded, setIsListExpanded] = useState(false);
    const [openRowId, setOpenRowId] = useState(null);
    
    // 🔥 FIX: Removed the "return div" if empty. Now it processes empty arrays too.
    const safeOrders = orders || [];

    const sortedOrders = [...safeOrders].sort((a, b) => new Date(b.date) - new Date(a.date));
    const visibleOrders = isListExpanded ? sortedOrders : sortedOrders.slice(0, 5);
    const hiddenCount = sortedOrders.length - 5;

    const toggleRow = (id) => {
        if (openRowId === id) setOpenRowId(null);
        else setOpenRowId(id);
    };

    const handleDownloadJson = () => {
        if(safeOrders.length === 0) return;
        const dataToExport = sortedOrders.map(o => ({
            Order: o.order_number,
            Date: o.date,
            Customer: o.customer,
            Total: o.total_price,
            Attribution: {
                Channel: o.attribution_channel,
                Signals: o.all_signals,
                Referrer: o.referrer_domain
            },
            Conversion_Data: {
                UTM_Source: o.utm_source || 'N/A',
                UTM_Medium: o.utm_medium || 'N/A',
                UTM_Campaign: o.utm_campaign || 'N/A',
                Landing_Page: o.landing_site || 'N/A',
                Referring_Site: o.referring_site || 'Direct/Unknown'
            }
        }));

        const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `shopify_attribution_export_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    // --- LINEAR ATTRIBUTION RENDERER ---
    const renderAttributionLinear = (order) => {
        const primary = order.attribution_channel;
        const signals = order.all_signals || [];
        
        let colorClass = 'text-gray-600';
        let Icon = MousePointer;

        if (primary === 'Facebook Ads') { colorClass = 'text-blue-600'; Icon = Facebook; }
        else if (primary === 'Google Ads') { colorClass = 'text-orange-600'; Icon = Search; }
        else if (primary === 'Email (Klaviyo)') { colorClass = 'text-gray-500'; Icon = Mail; }
        else if (primary === 'Pinterest Ads') { colorClass = 'text-red-600'; Icon = Pin; }
        else if (primary.includes('Organic') || primary.includes('Referral')) { colorClass = 'text-green-600'; Icon = User; }

        const isMulti = signals.length > 1;

        return (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar whitespace-nowrap">
                {/* PRIMARY SIGNAL */}
                <div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${colorClass}`}>
                    <Icon className="w-3 h-3" />
                    <span>{primary}</span>
                    <span className="opacity-60 bg-white/50 px-1 rounded">
                        {isMulti ? '75%' : '100%'}
                    </span>
                </div>

                {/* DIVIDER */}
                {isMulti && <div className="h-3 w-px bg-gray-300 dark:bg-gray-600 mx-1"></div>}

                {/* SECONDARY SIGNALS (Linear) */}
                {isMulti && signals.filter(s => s !== primary).map((sig, idx) => (
                    <div key={idx} className="flex items-center gap-1 text-[9px] text-gray-400 font-medium">
                        <span>{sig}</span>
                        <span className="opacity-50">25%</span>
                    </div>
                ))}

                {/* REFERRER (If unique) */}
                {order.referrer_domain && order.referrer_domain !== 'Direct' && !primary.includes('Referral') && (
                    <>
                        <div className="h-3 w-px bg-gray-300 dark:bg-gray-600 mx-1"></div>
                        <div className="text-[9px] text-gray-400 flex items-center gap-1">
                            <ArrowUpRight className="w-2.5 h-2.5" /> {order.referrer_domain}
                        </div>
                    </>
                )}
            </div>
        );
    };

    return (
        <div>
            {/* Download Button Area - Only if DEBUG is ON */}
            {ENABLE_DEBUG_MODE && safeOrders.length > 0 && (
                <div className="flex justify-end mb-4">
                    <button 
                        onClick={handleDownloadJson}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all border shadow-sm
                            ${theme === 'cute' 
                                ? 'bg-white border-pink-200 text-pink-500 hover:bg-pink-50 hover:text-pink-600' 
                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700'}
                        `}
                    >
                        <Download className="w-3 h-3" /> Download Raw Data
                    </button>
                </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700">
                <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                        <tr className={`border-b text-xs uppercase tracking-wide
                            ${theme === 'cute' ? 'border-pink-100 bg-pink-50/30 text-gray-500' : 'border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 text-gray-500'}
                        `}>
                            <th className="py-2 pl-4 font-bold w-[25%]">Order #</th>
                            <th className="py-2 text-left font-bold w-[25%]">Date</th>
                            <th className="py-2 text-left font-bold w-[25%]">Customer</th>
                            <th className="py-2 pr-4 text-right font-bold w-[25%]">Value</th>
                        </tr>
                    </thead>
                    <tbody className={`text-sm ${theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300'}`}>
                        {/* 🔥 FIX: Handle Empty State Inside Body */}
                        {visibleOrders.length === 0 ? (
                             <tr>
                                <td colSpan={4} className="py-8 text-center text-gray-400 text-xs italic">
                                    No recent orders found.
                                </td>
                             </tr>
                        ) : (
                            visibleOrders.map((order) => (
                                <React.Fragment key={order.id}>
                                    {/* MAIN ORDER ROW */}
                                    <tr 
                                        onClick={() => toggleRow(order.id)}
                                        className={`cursor-pointer group
                                            ${theme === 'cute' ? 'hover:bg-pink-50/10' : 'hover:bg-gray-50 dark:hover:bg-gray-800'}
                                        `}
                                    >
                                        <td className="py-3 pl-4 font-bold font-mono text-emerald-600">
                                            <div className="flex items-center gap-2">
                                                {openRowId === order.id ? <ChevronUp className="w-3 h-3 text-gray-400" /> : <ChevronDown className="w-3 h-3 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />}
                                                {order.order_number}
                                            </div>
                                        </td>
                                        <td className="py-3 text-xs">
                                            <div className="font-semibold">{new Date(order.date).toLocaleDateString()}</div>
                                            <div className="text-gray-400 scale-90 origin-left">{new Date(order.date).toLocaleTimeString()}</div>
                                        </td>
                                        <td className="py-3 text-xs font-medium">
                                            {order.customer}
                                        </td>
                                        <td className="py-3 pr-4 text-right font-bold tabular-nums">
                                            {formatCurrency(order.total_price)}
                                        </td>
                                    </tr>

                                    {/* ATTRIBUTION ROW (Visual Footer for Order) */}
                                    <tr className="border-b border-gray-100 dark:border-gray-800">
                                        <td colSpan={4} className={`px-4 py-1.5 pb-2 ${theme === 'cute' ? 'bg-pink-50/30' : 'bg-gray-50/50 dark:bg-gray-900/50'}`}>
                                            {renderAttributionLinear(order)}
                                        </td>
                                    </tr>

                                    {/* RAW JSON ROW (Debug) */}
                                    {openRowId === order.id && ENABLE_DEBUG_MODE && (
                                        <tr>
                                            <td colSpan={4} className={`p-4 ${theme === 'cute' ? 'bg-pink-50/20' : 'bg-gray-50/50 dark:bg-gray-900/50'}`}>
                                                <div className="text-xs font-mono p-3 rounded-lg border bg-white dark:bg-gray-950 dark:border-gray-800 overflow-x-auto">
                                                    <div className="flex items-center gap-2 mb-2 text-gray-400 uppercase tracking-widest text-[10px] font-bold">
                                                        <FileJson className="w-3 h-3" /> Raw Data
                                                    </div>
                                                    <pre className="text-[10px] text-blue-600 dark:text-blue-400">
                                                        {JSON.stringify({
                                                            attribution: { channel: order.attribution_channel, signals: order.all_signals, tier: order.attribution_tier },
                                                            landing: order.landing_site,
                                                            referrer: order.referring_site,
                                                            utm: { source: order.utm_source, medium: order.utm_medium, campaign: order.utm_campaign }
                                                        }, null, 2)}
                                                    </pre>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
            
            {sortedOrders.length > 5 && (
                <div className="p-4 flex justify-center border-t border-gray-100 dark:border-gray-700">
                    <button 
                        onClick={() => setIsListExpanded(!isListExpanded)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider transition-all
                            ${theme === 'cute' 
                                ? 'bg-pink-50 text-pink-600 hover:bg-pink-100' 
                                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}
                        `}
                    >
                        {isListExpanded ? (
                            <>Show Less <ChevronUp className="w-4 h-4" /></>
                        ) : (
                            <>Show {hiddenCount} More Orders <ChevronDown className="w-4 h-4" /></>
                        )}
                    </button>
                </div>
            )}
        </div>
    );
};




const ApiInspector = ({ title, request, response, theme, isError }) => {
  const [isOpen, setIsOpen] = useState(false);
  // Hide if debug mode is off
  if (!ENABLE_DEBUG_MODE || !response) return null;

  return (
    <div className={`mt-2 rounded-lg border overflow-hidden transition-all ${
        isError 
        ? 'border-red-200 bg-red-50' 
        : (theme === 'cute' ? 'border-pink-200 bg-white' : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800')
    }`}>
        <button onClick={() => setIsOpen(!isOpen)} className="w-full flex justify-between items-center p-3 text-xs font-bold uppercase tracking-wider text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors">
            <div className="flex items-center gap-2">
                {isError ? <X className="w-4 h-4 text-red-500" /> : <FileJson className="w-4 h-4 text-blue-500" />}
                <span>{title}</span>
            </div>
            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        
        {isOpen && (
            <div className="p-4 border-t border-gray-200 dark:border-gray-700 space-y-4">
                {/* 1. Request Payload */}
                {request && (
                    <div>
                        <h5 className="text-[10px] font-bold uppercase mb-1 text-gray-500">Request Data</h5>
                        <pre className="p-2 text-[10px] font-mono bg-white dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-700 overflow-auto max-h-40 whitespace-pre-wrap">
                            {typeof request === 'string' ? request : JSON.stringify(request, null, 2)}
                        </pre>
                    </div>
                )}
                
                {/* 2. Raw Response */}
                <div>
                    <h5 className="text-[10px] font-bold uppercase mb-1 text-gray-500">Response Data</h5>
                    <pre className={`p-2 text-[10px] font-mono rounded border overflow-auto max-h-64 ${
                        isError ? 'bg-red-100 text-red-800 border-red-200' : 'bg-white dark:bg-gray-950 border-gray-200 dark:border-gray-700'
                    }`}>
                        {typeof response === 'string' ? response : JSON.stringify(response, null, 2)}
                    </pre>
                </div>
            </div>
        )}
    </div>
  );
};

const KlaviyoDebugTool = ({ theme, authToken }) => {
    // Hide component completely if toggle is off
    if (!ENABLE_DEBUG_MODE) return null;

    const [campId, setCampId] = useState('');
    const [loading, setLoading] = useState(false);
    const [traceData, setTraceData] = useState(null);
    const [error, setError] = useState('');

    const handleDebug = async () => {
        if (!campId) return;
        setLoading(true);
        setTraceData(null);
        setError('');
        
        try {
            const res = await fetch(`/api/ads-performance?debug_campaign_id=${campId}`, {
                headers: { 'Authorization': `Bearer ${authToken}` }
            });
            const data = await res.json();
            if (data.error) setError(data.error);
            if (data.debugTrace) setTraceData(data.debugTrace);
        } catch (err) {
            setError('Failed to fetch debug info');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={`mt-8 p-6 rounded-3xl border shadow-sm w-full ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
            <div className="flex items-center gap-2 mb-4">
                <Bug className={`w-5 h-5 ${theme === 'cute' ? 'text-purple-500' : 'text-purple-400'}`} />
                <h3 className="font-bold">Klaviyo Revenue Inspector</h3>
            </div>
            <p className="text-xs text-gray-500 mb-4">Enter a specific Campaign ID to trace exactly how the system finds its revenue. This runs a live query against the Klaviyo Reporting API.</p>
            
            <div className="flex gap-3 mb-6">
                <input 
                    type="text" 
                    value={campId}
                    onChange={(e) => setCampId(e.target.value)}
                    placeholder="Enter Campaign ID (e.g., 01GR...)" 
                    className={`flex-1 px-4 py-2 rounded-xl border text-sm font-mono outline-none focus:ring-2 
                        ${theme === 'cute' ? 'bg-pink-50 border-pink-200 focus:ring-pink-300' : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700 focus:ring-blue-500'}
                    `}
                />
                <button 
                    onClick={handleDebug} 
                    disabled={loading || !campId}
                    className={`px-6 py-2 rounded-xl font-bold text-sm flex items-center gap-2 transition-transform active:scale-95 disabled:opacity-50
                        ${theme === 'cute' ? 'bg-purple-500 text-white shadow-purple-200 shadow-lg' : 'bg-blue-600 text-white'}
                    `}
                >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                    Get Trace
                </button>
            </div>

            {error && (
                <div className="p-4 mb-4 bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl font-medium">
                    Error: {error}
                </div>
            )}

            {traceData && (
                <div className="space-y-4 animate-in fade-in slide-in-from-top-4 duration-500">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 border-b pb-2">Execution Trace</h4>
                    {traceData.map((step, idx) => (
                        <div key={idx} className="relative pl-6 pb-2 border-l-2 border-gray-200 dark:border-gray-700 last:border-0">
                            <span className={`absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 flex items-center justify-center text-[8px] font-bold bg-white dark:bg-gray-800
                                ${step.status === 'error' ? 'border-red-500 text-red-500' : (theme === 'cute' ? 'border-purple-400 text-purple-400' : 'border-blue-500 text-blue-500')}
                            `}>{idx + 1}</span>
                            
                            <div className="mb-1">
                                <h5 className={`font-bold text-sm ${step.status === 'error' ? 'text-red-500' : ''}`}>{step.name}</h5>
                                <p className="text-[10px] text-gray-400">{step.description}</p>
                            </div>

                            <ApiInspector 
                                title={`${step.method} ${step.endpoint}`} 
                                request={step.requestPayload} 
                                response={step.responsePayload} 
                                theme={theme}
                                isError={step.status === 'error'}
                            />

                            {step.extractedData && (
                                <div className={`mt-2 p-3 rounded-lg text-xs font-mono border
                                    ${theme === 'cute' ? 'bg-purple-50/50 border-purple-100 text-purple-800' : 'bg-green-50/10 border-green-900/20 text-green-400'}
                                `}>
                                    <strong>RESULT:</strong> {JSON.stringify(step.extractedData, null, 2)}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

// UPDATED DEBUG PANEL TO SHOW SHOPIFY
const DebugPanel = ({ debug }) => {
  const [isOpen, setIsOpen] = useState(false);
  // Hide if debug mode is off
  if (!ENABLE_DEBUG_MODE || !debug) return null;

  return (
    <div className="mt-12 bg-gray-950 rounded-xl border border-gray-800 text-left font-mono text-sm shadow-2xl overflow-hidden mb-12">
      <button onClick={() => setIsOpen(!isOpen)} className="w-full flex justify-between items-center p-4 text-white bg-gray-900 hover:bg-gray-800 transition-colors">
        <div className="flex items-center gap-2"><Terminal className="w-4 h-4 text-green-400" /><h3 className="font-bold uppercase tracking-wider">System Diagnostics</h3></div>
        <div className="flex items-center gap-2 text-xs text-gray-500"><span>{isOpen ? 'Hide' : 'Show'} Status</span>{isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</div>
      </button>
      {isOpen && (
        <div className="p-6 border-t border-gray-800 break-all whitespace-pre-wrap">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 text-gray-400">
            
            {/* SHOPIFY DEBUG COLUMN */}
            <div className="bg-gray-900/50 p-4 rounded border border-green-900/30">
                <h4 className="text-emerald-400 font-bold mb-3 uppercase text-xs border-b border-gray-700 pb-2">Shopify</h4>
                <p>Status: <span className={debug.shopify?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.shopify?.status}</span></p>
                
                {debug.shopify?.requestUrl && (
                    <div className="mt-3">
                        <span className="text-[10px] uppercase text-gray-500">Target URL</span>
                        <div className="text-[10px] bg-black p-1 rounded text-gray-300 mt-1 truncate hover:whitespace-normal hover:overflow-visible hover:relative hover:z-10">{debug.shopify.requestUrl}</div>
                    </div>
                )}

                {debug.shopify?.responseBody && (
                    <div className="mt-3">
                        <span className="text-[10px] uppercase text-red-500">Error Body</span>
                        <div className="text-[10px] bg-red-950/30 p-1 rounded text-red-300 mt-1 overflow-auto max-h-20">
                            {debug.shopify.responseBody}
                        </div>
                    </div>
                )}
                 {debug.shopify?.errorDetails && (
                    <div className="mt-3">
                        <span className="text-[10px] uppercase text-red-500">JS Error</span>
                        <div className="text-[10px] text-red-400">{debug.shopify.errorDetails}</div>
                    </div>
                )}
            </div>

            {/* EXISTING COLUMNS */}
            <div><h4 className="text-blue-400 font-bold mb-3 uppercase text-xs">Facebook</h4><p>Status: <span className={debug.facebook?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.facebook?.status}</span></p></div>
            <div><h4 className="text-orange-400 font-bold mb-3 uppercase text-xs">Google</h4><p>Status: <span className={debug.google?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.google?.status}</span></p></div>
            <div><h4 className="text-red-500 font-bold mb-3 uppercase text-xs">Pinterest</h4><p>Status: <span className={debug.pinterest?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.pinterest?.status}</span></p></div>
            <div>
              <h4 className="text-cyan-400 font-bold mb-3 uppercase text-xs">Klaviyo</h4>
              <p>Status: <span className={debug.klaviyo?.status === 'Success' ? "text-green-400" : "text-red-500"}>{debug.klaviyo?.status}</span></p>
              {debug.klaviyo?.logs?.length > 0 && (
                <div className="mt-2 text-gray-600 text-[10px] max-h-20 overflow-y-auto border-t border-gray-800 pt-1">
                  {debug.klaviyo.logs.map((l, i) => <div key={i}>{l}</div>)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const DateRangeChip = ({ start, end, theme }) => {
  if (!start || !end) return null;
  const f = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono border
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
    setError('');
      
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      
      if (data.success) {
        onLogin(data.token);
      } else {
        setError(data.message || 'Invalid credentials');
      }
    } catch (err) {
      setError('Connection failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FDF2F8] relative overflow-hidden font-sans">
      <style jsx>{`
        @keyframes float { 0% { transform: translateY(0px); } 50% { transform: translateY(-20px); } 100% { transform: translateY(0px); } }
        @keyframes gradient-x { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
        .animate-float { animation: float 6s ease-in-out infinite; }
      `}</style>
      <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-purple-200/40 rounded-full blur-[120px] animate-float" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-pink-200/40 rounded-full blur-[120px] animate-float" style={{animationDelay: '2s'}} />
      <div className="bg-white/70 backdrop-blur-2xl p-10 rounded-[2.5rem] border border-white/60 shadow-[0_20px_60px_-15px_rgba(236,72,153,0.15)] w-full max-w-sm relative z-10">
        <div className="flex flex-col items-center mb-8">
          <img src="/Womads-Logo.png" alt="Womads Logo" className="h-10 w-auto mb-6 object-contain transform hover:scale-105 transition-transform duration-300" />
          <p className="text-slate-500 text-sm font-medium">Restricted Access Portal</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4">
            <div className="group"><input type="text" value={username} onChange={e=>setUsername(e.target.value)} className="w-full bg-white/50 border border-pink-100 group-hover:border-pink-300 rounded-2xl px-5 py-4 text-slate-700 placeholder:text-slate-400 focus:ring-4 focus:ring-pink-100 focus:border-pink-400 outline-none transition-all duration-300" placeholder="Username" /></div>
            <div className="group"><input type="password" value={password} onChange={e=>setPassword(e.target.value)} className="w-full bg-white/50 border border-pink-100 group-hover:border-pink-300 rounded-2xl px-5 py-4 text-slate-700 placeholder:text-slate-400 focus:ring-4 focus:ring-pink-100 focus:border-pink-400 outline-none transition-all duration-300" placeholder="Password" /></div>
          </div>
          {error && (<div className="p-3 rounded-xl bg-red-50 border border-red-100 text-center animate-pulse"><p className="text-red-500 text-xs font-bold">{error}</p></div>)}
          <button type="submit" disabled={loading} className="w-full bg-gradient-to-r from-pink-500 to-violet-600 hover:from-pink-400 hover:to-violet-500 text-white font-bold py-4 rounded-2xl shadow-lg shadow-pink-200 transform hover:translate-y-[-2px] hover:shadow-xl transition-all duration-300 flex justify-center items-center">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Enter Dashboard'}
          </button>
        </form>
        <div className="mt-8 text-center"><p className="text-[10px] text-slate-400 font-medium uppercase tracking-widest">Secured by NIMOUL</p></div>
      </div>
    </div>
  );
};

const MetricCard = ({ title, value, change, isPositive, icon: Icon, subValue, timeLabel, compareLabel, theme }) => {
    const [isOpen, setIsOpen] = useState(false);

    // Toggle only works on mobile (logic mostly handled by css display, but state needed for conditional rendering of details)
    const toggleCard = () => {
        setIsOpen(!isOpen);
    };

    return (
        <div 
            onClick={toggleCard}
            className={`p-4 md:p-6 rounded-3xl shadow-sm hover:shadow-lg transition-all border cursor-pointer md:cursor-default relative
                ${theme === 'cute' 
                  ? 'bg-white border-pink-100 shadow-pink-100/50' 
                  : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'
                }
            `}
        >
            {/* Top Row: Icon and Change % (Hidden on mobile collapsed) */}
            <div className="flex justify-between items-start mb-2">
                <div className={`p-2.5 rounded-2xl ${theme === 'cute' ? 'bg-pink-100 text-pink-600' : 'bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100'}`}>
                    <Icon className="w-5 h-5" />
                </div>
                {/* Details Wrapper: Hidden on Mobile unless Open, Always Block on Desktop */}
                <div className={`${isOpen ? 'block' : 'hidden'} md:block`}>
                    {change !== undefined && (
                        <div className={`flex items-center space-x-1 text-sm font-medium ${isPositive ? (theme === 'cute' ? 'text-teal-500' : 'text-emerald-600') : (theme === 'cute' ? 'text-rose-400' : 'text-rose-500')}`}>
                            <span>{change > 0 ? '+' : ''}{change}%</span>
                            {isPositive ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
                        </div>
                    )}
                </div>
            </div>

            <div>
                {/* Title and Badge */}
                <div className="flex flex-col items-start gap-1 mb-1">
                    <div className="flex flex-col-reverse md:flex-row justify-between w-full md:items-end">
                        <p className={`text-xs md:text-sm font-medium ${theme === 'cute' ? 'text-gray-400' : 'text-gray-400'}`}>{title}</p>
                        
                         {/* Details Wrapper: Hidden on Mobile unless Open, Always Block on Desktop */}
                        <div className={`${isOpen ? 'block' : 'hidden'} md:block mb-1 md:mb-0`}>
                            <span className="text-[10px] uppercase font-bold tracking-wider bg-gray-100 dark:bg-gray-700 text-gray-500 px-2 py-0.5 rounded-full">{timeLabel}</span>
                        </div>
                    </div>
                </div>

                {/* Main Value */}
                <h3 className={`text-xl md:text-2xl font-bold my-1 ${theme === 'cute' ? 'text-gray-800' : 'text-gray-900 dark:text-white'}`}>{value}</h3>
                
                {/* Comparison Label: Hidden on Mobile unless Open */}
                <div className={`${isOpen ? 'block' : 'hidden'} md:block`}>
                    <p className={`text-xs mt-1 ${theme === 'cute' ? 'text-gray-400' : 'text-gray-400'}`}>
                        {compareLabel}
                    </p>
                </div>
                
                 {/* Chevron indicator for mobile to show it expands */}
                 {!isOpen && (
                      <div className="absolute top-4 right-4 md:hidden text-gray-300">
                          <ChevronDown className="w-4 h-4" />
                      </div>
                 )}
            </div>
        </div>
    );
};

const PlatformSummaryCard = ({ title, revenue, orders, icon: Icon, theme, platform, breakdown }) => {
    // --- BRAND COLOR LOGIC ---
    let cardStyle = "";
    let iconBoxStyle = "";
    let iconColor = "";
    let textStyle = "";
    let labelStyle = "";
    let borderStyle = "";

    if (platform === 'facebook') {
        cardStyle = "bg-[#1877F2]"; 
        borderStyle = "border-blue-600";
        iconBoxStyle = "bg-white/20";
        iconColor = "text-white";
        textStyle = "text-white";
        labelStyle = "text-blue-100";
    } else if (platform === 'pinterest') {
        cardStyle = "bg-[#E60023]";
        borderStyle = "border-red-600";
        iconBoxStyle = "bg-white/20";
        iconColor = "text-white";
        textStyle = "text-white";
        labelStyle = "text-red-100";
    } else if (platform === 'klaviyo') {
        cardStyle = "bg-[#4B5563]"; 
        borderStyle = "border-gray-600";
        iconBoxStyle = "bg-white/20";
        iconColor = "text-white";
        textStyle = "text-white";
        labelStyle = "text-gray-300";
    } else if (platform === 'google') {
        cardStyle = "bg-[#34A853]";
        borderStyle = "border-green-600";
        iconBoxStyle = "bg-white/20";
        iconColor = "text-white";
        textStyle = "text-white";
        labelStyle = "text-green-100";
    } else if (platform === 'shopify') {
        cardStyle = "bg-[#95BF47]";
        borderStyle = "border-green-500";
        iconBoxStyle = "bg-white/20";
        iconColor = "text-white";
        textStyle = "text-white";
        labelStyle = "text-green-100";
    } else {
        cardStyle = theme === 'cute' ? 'bg-white' : 'bg-white dark:bg-gray-800';
        borderStyle = theme === 'cute' ? 'border-pink-100' : 'border-gray-100 dark:border-gray-700';
        iconBoxStyle = "bg-gray-100 dark:bg-gray-700";
        iconColor = "text-gray-600 dark:text-gray-300";
        textStyle = "text-gray-600 dark:text-gray-300";
        labelStyle = "text-gray-400";
    }

    return (
        <div className={`p-5 rounded-3xl border shadow-sm flex flex-col justify-between ${cardStyle} ${borderStyle}`}>
            <div className="flex items-center gap-3 mb-3">
                <div className={`p-2 rounded-xl ${iconBoxStyle}`}>
                    <Icon className={`w-4 h-4 ${iconColor}`} />
                </div>
                <h4 className={`font-bold text-sm ${textStyle}`}>{title}</h4>
            </div>

            {/* CONDITIONAL RENDER: Split View for Klaviyo vs Standard View */}
            {platform === 'klaviyo' && breakdown ? (
                <div>
                    {/* Main Total */}
                    <div className="mb-3">
                        <p className={`text-[10px] uppercase font-bold tracking-wider mb-0.5 ${labelStyle}`}>Total Revenue</p>
                        <div className={`text-2xl font-bold ${textStyle}`}>{formatCurrency(revenue)}</div>
                    </div>
                    
                    {/* Split Breakdown */}
                    <div className={`border-t pt-2 space-y-2 ${platform === 'google' ? 'border-gray-200' : 'border-white/20'}`}>
                        <div className="flex justify-between items-start">
                            <span className={`text-[10px] uppercase font-bold mt-1 ${labelStyle}`}>Flows</span>
                            <div className="text-right">
                                <div className={`font-bold text-sm ${textStyle}`}>{formatCurrency(breakdown.flows.revenue)}</div>
                                <div className={`text-[10px] ${labelStyle} opacity-80`}>{breakdown.flows.orders} orders</div>
                            </div>
                        </div>
                        <div className="flex justify-between items-start">
                             <span className={`text-[10px] uppercase font-bold mt-1 ${labelStyle}`}>Campaigns</span>
                             <div className="text-right">
                                 <div className={`font-bold text-sm ${textStyle}`}>{formatCurrency(breakdown.campaigns.revenue)}</div>
                                 <div className={`text-[10px] ${labelStyle} opacity-80`}>{breakdown.campaigns.orders} orders</div>
                             </div>
                        </div>
                    </div>
                </div>
            ) : (
                /* Standard View for other platforms */
                <div>
                      <p className={`text-xs uppercase font-bold tracking-wider mb-1 ${labelStyle}`}>Revenue</p>
                      <div className={`text-xl font-bold mb-3 ${textStyle}`}>{formatCurrency(revenue)}</div>
                      <div className={`flex justify-between items-center border-t pt-3 ${platform === 'google' ? 'border-gray-200' : 'border-white/20'}`}>
                          <span className={`text-xs ${labelStyle}`}>Orders</span>
                          <span className={`text-sm font-bold font-mono ${textStyle}`}>{orders}</span>
                      </div>
                </div>
            )}
        </div>
    );
};

const CampaignTable = ({ data, theme, isKlaviyo, isFlow }) => {
  const [sortConfig, setSortConfig] = useState({ key: '', direction: '' });

  // Initialize Default Sort on Mount
  useEffect(() => {
      if (isFlow) setSortConfig({ key: 'updated', direction: 'desc' });
      else if (isKlaviyo) setSortConfig({ key: 'sendDate', direction: 'desc' });
      else setSortConfig({ key: 'status', direction: 'asc' }); // Active first
  }, [isFlow, isKlaviyo]);

  const requestSort = (key) => {
      let direction = 'asc';
      if (sortConfig.key === key && sortConfig.direction === 'asc') {
          direction = 'desc';
      }
      setSortConfig({ key, direction });
  };

  const fmt = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(v);
  const formatDate = (d) => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '-';

  // --- SAFELY RENDER STATUS ---
  const renderStatus = (status) => {
    // Safe conversion to string to prevent .toLowerCase() crashes
    const safeStatus = String(status || 'unknown');
    let color = 'bg-gray-100 text-gray-600';
    const s = safeStatus.toLowerCase();
    
    if (s === 'active' || s === 'enabled' || s === 'live') color = 'bg-emerald-100 text-emerald-700';
    else if (s === 'paused') color = 'bg-yellow-100 text-yellow-700';
    else if (s === 'archived') color = 'bg-gray-100 text-gray-400';
    else if (s === 'sent') color = 'bg-blue-100 text-blue-700';
    
    return (
        <span className={`px-2 py-1 rounded-full text-[10px] uppercase font-bold ${color}`}>
           {status || 'Unknown'}
        </span>
    );
  };

  const filteredData = useMemo(() => {
      if (!data) return [];
      return isKlaviyo 
         ? data.filter(row => row.purchaseConversionValue > 0 || row.purchases > 0)
         : data;
  }, [data, isKlaviyo]);

  const sortedData = useMemo(() => {
      let sortableItems = [...filteredData];
      if (sortConfig.key) {
          sortableItems.sort((a, b) => {
              // Custom Logic for Status: Active/Live should always be "less" (first) in ascending
              if (sortConfig.key === 'status') {
                  const prioritize = ['active', 'live', 'enabled', 'sent'];
                  // SAFER: Force string conversion before lowercase
                  const aStatus = String(a.status || '').toLowerCase();
                  const bStatus = String(b.status || '').toLowerCase();
                  
                  const aPriority = prioritize.includes(aStatus) ? 0 : 1;
                  const bPriority = prioritize.includes(bStatus) ? 0 : 1;
                  
                  if (aPriority !== bPriority) {
                      return sortConfig.direction === 'asc' ? aPriority - bPriority : bPriority - aPriority;
                  }
                  if (aStatus < bStatus) return sortConfig.direction === 'asc' ? -1 : 1;
                  if (aStatus > bStatus) return sortConfig.direction === 'asc' ? 1 : -1;
                  return 0;
              }

              // Standard Sort
              let aValue = a[sortConfig.key];
              let bValue = b[sortConfig.key];

              // Handle Strings (case insensitive) - SAFER CHECK
              if (typeof aValue === 'string') aValue = aValue.toLowerCase();
              if (typeof bValue === 'string') bValue = bValue.toLowerCase();

              if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
              if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
              return 0;
          });
      }
      return sortableItems;
  }, [filteredData, sortConfig]);

  if (!data || data.length === 0) return <div className="p-6 text-gray-400 text-sm">No active items found.</div>;
  if (sortedData.length === 0) return <div className="p-6 text-gray-400 text-sm">No items with revenue found in this period.</div>;

  const SortableHeader = ({ label, sortKey, align = 'right', className = '' }) => (
      <th 
          className={`py-3 ${align === 'left' ? 'pl-4' : ''} ${align === 'right' ? 'pr-4' : ''} font-bold cursor-pointer hover:text-gray-700 dark:hover:text-gray-200 group ${className} ${align === 'right' ? 'text-right' : 'text-left'}`}
          onClick={() => requestSort(sortKey)}
      >
          <div className={`flex items-center gap-1 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
              {label}
              {sortConfig.key === sortKey ? (
                  sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
              ) : (
                  <ArrowUpDown className="w-3 h-3 opacity-0 group-hover:opacity-50 transition-opacity" />
              )}
          </div>
      </th>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse min-w-[1000px]">
        <thead>
          <tr className={`border-b text-xs uppercase tracking-wide
            ${theme === 'cute' ? 'border-pink-100 bg-pink-50/30 text-gray-500' : 'border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 text-gray-500'}
          `}>
            <SortableHeader label={isFlow ? 'Flow Name' : 'Campaign'} sortKey="name" align="left" className="w-[40%]" />
            {isKlaviyo ? (
                isFlow ? (
                  <>
                      <SortableHeader label="Status" sortKey="status" />
                      <SortableHeader label="Updated" sortKey="updated" />
                      <SortableHeader label="Orders" sortKey="purchases" />
                      <SortableHeader label="Revenue" sortKey="purchaseConversionValue" />
                  </>
                ) : (
                  <>
                    <SortableHeader label="Status" sortKey="status" />
                    <SortableHeader label="Send Date" sortKey="sendDate" />
                    <SortableHeader label="Orders" sortKey="purchases" />
                    <SortableHeader label="Revenue" sortKey="purchaseConversionValue" />
                  </>
                )
            ) : (
                <>
                  <SortableHeader label="Status" sortKey="status" />
                  <SortableHeader label="Spend" sortKey="amountSpent" />
                  <SortableHeader label="CTR" sortKey="ctr" />
                  <SortableHeader label="ATC" sortKey="addToCarts" />
                  <SortableHeader label="Cost/ATC" sortKey="costPerAddToCart" />
                  <SortableHeader label="Purchases" sortKey="purchases" />
                  <SortableHeader label="Cost/Res" sortKey="costPerResult" />
                  <SortableHeader label="ROAS" sortKey="purchaseRoas" />
                  <SortableHeader label="Value" sortKey="purchaseConversionValue" />
                </>
            )}
          </tr>
        </thead>
        <tbody className={`text-sm ${theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300'}`}>
          {sortedData.map((row) => (
            <tr key={row.id} className={`border-b transition-colors
               ${theme === 'cute' ? 'border-pink-50 hover:bg-pink-50/30' : 'border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/50'}
            `}>
              <td className="py-4 pl-4 font-medium break-words">
                  {isKlaviyo && !isFlow && ENABLE_DEBUG_MODE && (
                      <span className="font-mono text-[10px] text-gray-400 mr-2 border border-gray-200 rounded px-1.5 py-0.5 bg-gray-50 select-all">
                          [{row.id}]
                      </span>
                  )}
                  {row.name}
              </td>
              {isKlaviyo ? (
                  isFlow ? (
                      <>
                        <td className="py-4 text-right tabular-nums text-xs font-semibold">{renderStatus(row.status)}</td>
                        <td className="py-4 text-right tabular-nums text-xs">{formatDate(row.updated)}</td>
                        <td className="py-4 text-right tabular-nums">{row.purchases}</td>
                        <td className="py-4 text-right pr-4 tabular-nums font-bold text-emerald-600">{fmt(row.purchaseConversionValue)}</td>
                      </>
                  ) : (
                      <>
                        <td className="py-4 text-right tabular-nums text-xs font-semibold">{renderStatus(row.status)}</td>
                        <td className="py-4 text-right tabular-nums text-xs">{formatDate(row.sendDate)}</td>
                        <td className="py-4 text-right tabular-nums">{row.purchases}</td>
                        <td className="py-4 text-right pr-4 tabular-nums font-bold text-emerald-600">{fmt(row.purchaseConversionValue)}</td>
                      </>
                  )
              ) : (
                  <>
                    <td className="py-4 text-right tabular-nums text-xs font-semibold">{renderStatus(row.status)}</td>
                    <td className="py-4 text-right tabular-nums">{fmt(row.amountSpent)}</td>
                    <td className="py-4 text-right tabular-nums">{row.ctr}%</td>
                    <td className="py-4 text-right tabular-nums">{row.addToCarts}</td>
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
  const formatCurrency = (val) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val);
    
  return (
    <div className={`p-4 rounded-xl border shadow-xl ${theme === 'dark' ? 'bg-gray-900 border-gray-800 text-white' : 'bg-white border-gray-100'}`}>
      <p className="mb-2 font-semibold text-sm">{label}</p>
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center gap-2 text-xs mb-1">
          <span className="w-2 h-2 rounded-full" style={{backgroundColor: entry.color}}></span>
          <span className="capitalize">{entry.name}:</span>
          <span className="font-mono font-bold">
            {entry.name === 'ROAS' ? `${entry.value}x` : entry.name === 'Purchases' || entry.name === 'Orders' || entry.name === 'Returns' || entry.name === 'Exchanges' ? entry.value : formatCurrency(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
};


// --- UPDATED RETURNS & EXCHANGES WIDGET (FIXED VIEW MORE + CHART COLORS) ---
const ReturnsExchangesWidget = ({ returns, exchanges, theme, debug }) => {
    // 1. State for View More toggle
    const [isExpanded, setIsExpanded] = useState(false);

    // Combine data for the table
    const allItems = useMemo(() => {
        const rItems = (returns || []).map(r => ({ ...r, type: 'Return' }));
        const eItems = (exchanges || []).map(e => ({ ...e, type: 'Exchange' }));
        return [...rItems, ...eItems].sort((a, b) => new Date(b.date) - new Date(a.date));
    }, [returns, exchanges]);

    // 2. Logic to show only 5 or ALL items
    const visibleItems = isExpanded ? allItems : allItems.slice(0, 5);

    // Prepare Chart Data (Daily Counts)
    const chartData = useMemo(() => {
        const dayMap = {};
        allItems.forEach(item => {
            const dateKey = new Date(item.date).toISOString().split('T')[0];
            const displayDate = new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            
            if (!dayMap[dateKey]) dayMap[dateKey] = { name: displayDate, Returns: 0, Exchanges: 0, _sortKey: new Date(item.date).getTime() };
            
            if (item.type === 'Return') dayMap[dateKey].Returns += 1;
            else dayMap[dateKey].Exchanges += 1;
        });
        return Object.values(dayMap).sort((a, b) => a._sortKey - b._sortKey);
    }, [allItems]);

    return (
        <div className={`grid grid-cols-1 lg:grid-cols-2 gap-6 p-6 rounded-3xl border shadow-sm mb-8
            ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
        `}>
            {/* LEFT: TABLE */}
            <div className="overflow-hidden flex flex-col">
                <div className="flex items-center gap-2 mb-4">
                    <Package className={`w-5 h-5 ${theme === 'cute' ? 'text-purple-500' : 'text-purple-400'}`} />
                    <h3 className="font-bold">Returns & Exchanges</h3>
                    <span className="ml-auto text-xs text-gray-400 font-mono">Total: {allItems.length}</span>
                </div>
                
                <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700 flex-1 min-h-[150px]">
                    <table className="w-full text-left border-collapse text-sm">
                        <thead className={`text-xs uppercase tracking-wide border-b 
                            ${theme === 'cute' ? 'bg-purple-50/50 text-purple-900 border-purple-100' : 'bg-gray-50 dark:bg-gray-900 text-gray-500 border-gray-700'}`}>
                            <tr>
                                <th className="p-3 pl-4">Order</th>
                                <th className="p-3">Type</th>
                                <th className="p-3">Date</th>
                                <th className="p-3 text-right pr-4">Reason/Items</th>
                            </tr>
                        </thead>
                        <tbody className={`${theme === 'cute' ? 'text-gray-600' : 'text-gray-700 dark:text-gray-300'}`}>
                            {visibleItems.length === 0 ? (
                                <tr><td colSpan={4} className="p-6 text-center text-gray-400 text-xs">No returns or exchanges found.</td></tr>
                            ) : (
                                visibleItems.map((item, idx) => (
                                    <tr key={`${item.id}-${idx}`} className="border-b last:border-0 border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                                        <td className="p-3 pl-4 font-mono font-bold text-xs">{item.orderName}</td>
                                        <td className="p-3">
                                            <span className={`px-2 py-1 rounded-full text-[10px] uppercase font-bold
                                                ${item.type === 'Exchange' 
                                                    ? (theme === 'cute' ? 'bg-teal-100 text-teal-700' : 'bg-blue-100 text-blue-700') 
                                                    : (theme === 'cute' ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700')}
                                            `}>
                                                {item.type}
                                            </span>
                                        </td>
                                        <td className="p-3 text-xs">{new Date(item.date).toLocaleDateString()}</td>
                                        <td className="p-3 text-right pr-4 text-xs max-w-[150px] truncate" title={item.reasons}>
                                            {item.type === 'Exchange' ? item.exchangeItems : item.reasons}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {/* 3. SHOW MORE BUTTON */}
                {allItems.length > 5 && (
                    <div className="pt-4 flex justify-center">
                        <button 
                            onClick={() => setIsExpanded(!isExpanded)}
                            className={`flex items-center gap-1 text-xs font-bold uppercase tracking-wider transition-colors
                                ${theme === 'cute' ? 'text-purple-400 hover:text-purple-600' : 'text-gray-500 hover:text-gray-300'}
                            `}
                        >
                            {isExpanded ? (
                                <>Show Less <ChevronUp className="w-3 h-3" /></>
                            ) : (
                                <>Show {allItems.length - 5} More <ChevronDown className="w-3 h-3" /></>
                            )}
                        </button>
                    </div>
                )}

                {/* Debug Inspector */}
                {ENABLE_DEBUG_MODE && debug && (
                    <div className="mt-4">
                          <ApiInspector 
                            title="GraphQL Returns Query" 
                            request="POST /admin/api/2024-07/graphql.json"
                            response={debug.raw} 
                            theme={theme}
                            isError={debug.status !== 'Success'}
                        />
                         <div className="text-[10px] text-gray-400 mt-1 text-right">Status: {debug.status}</div>
                    </div>
                )}
            </div>

            {/* RIGHT: CHART (Fixed Stacking) */}
            <div className="min-h-[250px] flex flex-col">
                <div className="flex items-center justify-between mb-4">
                    <h3 className="font-bold text-sm text-gray-500 uppercase">Volume Over Time</h3>
                    <div className="flex gap-2 text-[10px]">
                        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400"></span> Returns</span>
                        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-400"></span> Exchanges</span>
                    </div>
                </div>
                <div className="flex-1 w-full min-h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData.length > 0 ? chartData : [{name: 'No Data', Returns: 0, Exchanges: 0}]}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'cute' ? '#fce7f3' : '#374151'} opacity={0.5} />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#9CA3AF'}} />
                            <Tooltip 
                                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                                cursor={{fill: theme === 'cute' ? '#fdf2f8' : '#1f2937'}}
                            />
                            {/* REMOVED stackId to allow side-by-side rendering for better color visibility */}
                            <Bar dataKey="Returns" fill={theme === 'cute' ? '#F87171' : '#EF4444'} radius={[4, 4, 0, 0]} barSize={12} />
                            <Bar dataKey="Exchanges" fill={theme === 'cute' ? '#2DD4BF' : '#3B82F6'} radius={[4, 4, 0, 0]} barSize={12} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>
        </div>
    );
};

// ==============================================================================
// 1. MISSING COMPONENT DEFINITION (Must be ABOVE the Home function)
// ==============================================================================
const DetailedReturnCard = ({ totalOrders, returnCount, exchangeCount, theme }) => {
  // Calculate Rates safely to avoid division by zero
  const returnRate = totalOrders > 0 ? ((returnCount / totalOrders) * 100).toFixed(1) : 0;
  const exchangeRate = totalOrders > 0 ? ((exchangeCount / totalOrders) * 100).toFixed(1) : 0;

  return (
    <div className={`p-5 rounded-3xl border shadow-sm transition-all relative overflow-hidden flex flex-col justify-between
        ${theme === 'cute' 
          ? 'bg-white border-pink-100 shadow-pink-100/50' 
          : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'
        }
    `}>
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
            <div className={`p-2.5 rounded-2xl ${theme === 'cute' ? 'bg-rose-100 text-rose-500' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
                <ArrowUpDown className="w-5 h-5" />
            </div>
            <div>
                <p className={`text-xs font-bold uppercase tracking-wider ${theme === 'cute' ? 'text-gray-400' : 'text-gray-400'}`}>Return & Exchange Health</p>
                <h3 className={`text-lg font-black ${theme === 'cute' ? 'text-gray-800' : 'text-gray-900 dark:text-white'}`}>
                    {totalOrders} <span className="text-xs font-medium text-gray-400 font-sans">Total Orders</span>
                </h3>
            </div>
        </div>

        {/* Breakdown Grid */}
        <div className="grid grid-cols-2 gap-3">
            {/* Returns */}
            <div className={`p-3 rounded-2xl border flex flex-col items-center justify-center
                ${theme === 'cute' ? 'bg-red-50/50 border-red-100' : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700'}
            `}>
                 <span className={`text-[10px] uppercase font-bold mb-1 ${theme === 'cute' ? 'text-red-400' : 'text-red-500'}`}>Returns</span>
                 <div className="text-xl font-bold text-gray-700 dark:text-gray-200">{returnRate}%</div>
                 <div className="text-[10px] text-gray-400 font-mono">{returnCount} Orders</div>
            </div>

            {/* Exchanges */}
            <div className={`p-3 rounded-2xl border flex flex-col items-center justify-center
                ${theme === 'cute' ? 'bg-teal-50/50 border-teal-100' : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700'}
            `}>
                 <span className={`text-[10px] uppercase font-bold mb-1 ${theme === 'cute' ? 'text-teal-500' : 'text-blue-500'}`}>Exchanges</span>
                 <div className="text-xl font-bold text-gray-700 dark:text-gray-200">{exchangeRate}%</div>
                 <div className="text-[10px] text-gray-400 font-mono">{exchangeCount} Orders</div>
            </div>
        </div>
    </div>
  );
};

// ==========================================
// CHANGE 2: SHOPIFY TRENDS CHART COMPONENT
// ==========================================
const ShopifyTrendsChart = ({ data, theme }) => {
    const [metric, setMetric] = useState('Revenue'); // Options: Revenue, Orders, Returns, Exchanges
    const [chartType, setChartType] = useState('bar');

    // Colors
    const colors = {
        Revenue: theme === 'cute' ? '#F472B6' : '#3B82F6',
        Orders: theme === 'cute' ? '#2DD4BF' : '#10B981',
        Returns: '#EF4444',
        Exchanges: '#F59E0B'
    };

    return (
        <div className={`p-6 rounded-3xl border shadow-sm h-full flex flex-col
            ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'}
        `}>
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
                <div className="flex items-center gap-2">
                    <ShoppingBag className={`w-5 h-5 ${theme === 'cute' ? 'text-pink-500' : 'text-blue-500'}`} />
                    <h3 className="font-bold text-lg">Shopify Trends</h3>
                </div>
                
                <div className="flex flex-wrap items-center gap-4">
                    {/* Chart Mode Toggle */}
                    <div className="flex bg-gray-100 dark:bg-gray-700 rounded-lg p-1">
                        <button onClick={() => setChartType('bar')} className={`p-1.5 rounded-md ${chartType === 'bar' ? 'bg-white dark:bg-gray-600 shadow-sm' : 'text-gray-400'}`}><BarChart2 className="w-4 h-4" /></button>
                        <button onClick={() => setChartType('area')} className={`p-1.5 rounded-md ${chartType === 'area' ? 'bg-white dark:bg-gray-600 shadow-sm' : 'text-gray-400'}`}><TrendingUp className="w-4 h-4" /></button>
                    </div>
                    
                    <div className="hidden md:block w-px h-6 bg-gray-200 dark:bg-gray-700 mx-2"></div>

                    {/* Metric Toggles */}
                    <div className="flex flex-wrap gap-2">
                        {['Revenue', 'Orders', 'Returns', 'Exchanges'].map(m => (
                            <button 
                                key={m} 
                                onClick={() => setMetric(m)}
                                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all
                                    ${metric === m 
                                        ? (theme === 'cute' ? 'bg-pink-100 text-pink-700 border-pink-200' : 'bg-gray-900 text-white border-gray-900 dark:bg-gray-700') 
                                        : 'text-gray-500 border-gray-200 hover:bg-gray-50'}
                                `}
                            >
                                {m}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className="flex-1 min-h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                    {chartType === 'bar' ? (
                        <BarChart data={data}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'cute' ? '#fce7f3' : '#374151'} opacity={0.5} />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#9CA3AF'}} dy={10} />
                            <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#9CA3AF'}} tickFormatter={(val) => metric === 'Revenue' ? `$${val}` : val} />
                            <Tooltip 
                                cursor={{fill: theme === 'cute' ? '#fdf2f8' : '#1f2937'}}
                                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                            />
                            <Bar 
                                dataKey={metric} 
                                fill={colors[metric]} 
                                radius={[4, 4, 0, 0]} 
                                barSize={20}
                                name={metric}
                            />
                        </BarChart>
                    ) : (
                        <AreaChart data={data}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'cute' ? '#fce7f3' : '#374151'} opacity={0.5} />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#9CA3AF'}} dy={10} />
                            <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#9CA3AF'}} tickFormatter={(val) => metric === 'Revenue' ? `$${val}` : val} />
                            <Tooltip 
                                cursor={{fill: theme === 'cute' ? '#fdf2f8' : '#1f2937'}}
                                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                            />
                            <Area 
                                type="monotone" 
                                dataKey={metric} 
                                stroke={colors[metric]} 
                                fill={colors[metric]} 
                                fillOpacity={0.2} 
                                strokeWidth={3}
                                name={metric}
                            />
                        </AreaChart>
                    )}
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// ==============================================================================
// 2. MAIN HOME FUNCTION
// ==============================================================================
export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authToken, setAuthToken] = useState('');
   
  const [theme, setTheme] = useState('cute');
  // CHANGED: Default time set to Today
  const [timeRange, setTimeRange] = useState('Today');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showDatePicker, setShowDatePicker] = useState(false);
  
  // NEW: Refresh Trigger
  const [refreshKey, setRefreshKey] = useState(0);

  const [toggles, setToggles] = useState({
      facebook: true,
      google: false,
      pinterest: false,
      klaviyo: false
  });
   
  const [chartType, setChartType] = useState('bar'); 
  const [apiData, setApiData] = useState({ 
      trend: [], 
      campaigns: { facebook: [], google: [], pinterest: [], klaviyoCampaigns: [], klaviyoFlows: [], klaviyoDiagnostics: {} }, 
      // Update shopify structure to include returns/exchanges arrays
      shopify: { summary: { sessions: 0, purchases: 0, revenue: 0, atc: 0 }, orders: [], returns: [], exchanges: [] },
      debug: null, 
      dateRange: {} 
  });
  const [loading, setLoading] = useState(false);
   
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSpend, setShowSpend] = useState(true);
  const [showRoas, setShowRoas] = useState(false);
  const [showPurchases, setShowPurchases] = useState(false);
  const [currentTime, setCurrentTime] = useState('');

  // 1. Mount & Recover
  useEffect(() => {
    setMounted(true);
    const storedToken = localStorage.getItem('dashboard_token');
    const storedLoginTime = localStorage.getItem('dashboard_login_time');
      
    if (storedToken && storedLoginTime) {
      const now = Date.now();
      const loginTime = parseInt(storedLoginTime, 10);
      if (now - loginTime < 24 * 60 * 60 * 1000) {
        setAuthToken(storedToken);
        setIsAuthenticated(true);
      } else {
        localStorage.removeItem('dashboard_token');
        localStorage.removeItem('dashboard_login_time');
      }
    }

    const storedTheme = localStorage.getItem('dashboard_theme');
    if (storedTheme) {
      setTheme(storedTheme);
    }
  }, []);

  // Clock
  useEffect(() => {
    // CHANGED: Use America/New_York (EST)
    const t = () => setCurrentTime(new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }));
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
        
        const response = await fetch(url, { headers: { 'Authorization': `Bearer ${authToken}` } });
        
        if (response.status === 401) { setIsAuthenticated(false); localStorage.removeItem('dashboard_token'); return; }
        
        const data = await response.json();

        // Ensure state updates correctly even if some keys are missing
        if (data && data.campaigns && data.trend) {
            setApiData(data);
        } else {
            console.error("API Error or Invalid Structure:", data);
        }

      } catch (error) { console.error(error); } 
      finally { setLoading(false); }
    };
    fetchData();
  }, [timeRange, isAuthenticated, authToken, customStart, customEnd, refreshKey]); // ADDED refreshKey dependency

  const handleLoginSuccess = (token) => {
    setAuthToken(token);
    setIsAuthenticated(true);
    localStorage.setItem('dashboard_token', token);
    localStorage.setItem('dashboard_login_time', Date.now().toString());
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setAuthToken('');
    localStorage.removeItem('dashboard_token');
    localStorage.removeItem('dashboard_login_time');
  };

  const handleTimeRangeClick = (range) => {
    if (range === 'Custom') { setShowDatePicker(true); } else { setTimeRange(range); setCustomStart(''); setCustomEnd(''); }
  };
  const handleCustomDateApply = (start, end) => { setCustomStart(start); setCustomEnd(end); setTimeRange('Custom'); setShowDatePicker(false); };
    
  const togglePlatform = (p) => {
      setToggles(prev => ({ ...prev, [p]: !prev[p] }));
  };

// Process data based on toggles for Graph (SHOPIFY EXCLUDED)
  const processedData = useMemo(() => {
    // 1. Process raw API data
    const rawDataMap = {};
    if (apiData.trend) {
        apiData.trend.forEach(day => {
            let s = 0, r = 0, c = 0;
            if (toggles.facebook) { s += day.facebook?.spend || 0; r += day.facebook?.revenue || 0; c += day.facebook?.conversions || 0; }
            if (toggles.google) { s += day.google?.spend || 0; r += day.google?.revenue || 0; c += day.google?.conversions || 0; }
            if (toggles.pinterest) { s += day.pinterest?.spend || 0; r += day.pinterest?.revenue || 0; c += day.pinterest?.conversions || 0; }
            if (toggles.klaviyo) { r += day.klaviyo?.revenue || 0; c += day.klaviyo?.conversions || 0; }
            const roas = s > 0 ? (r / s).toFixed(2) : 0;
            
            // Map by date string key from backend (usually dateObj or similar)
            // Assuming apiData.trend has a 'dateObj' like YYYY-MM-DD
            const key = day.dateObj || day.dateObj; 
            rawDataMap[key] = { 
                name: new Date(key + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric'}), // Fix here too
                spend: s, revenue: r, conversions: c, roas: Number(roas) 
            };
        });
    }

    // 2. FILL THE GAPS using the helper
    const defaultVal = { spend: 0, revenue: 0, conversions: 0, roas: 0 };
    return fillDataWithDateRange(rawDataMap, apiData.dateRange?.start, apiData.dateRange?.end, defaultVal);

  }, [apiData, toggles]);

  // CHANGE 2: AGGREGATE SHOPIFY DATA FOR NEW CHART
  const shopifyTrendData = useMemo(() => {
      const { orders = [], returns = [], exchanges = [] } = apiData.shopify || {};
      const dayMap = {};

      const initDay = (dateStr) => {
          if (!dayMap[dateStr]) {
              dayMap[dateStr] = { 
                  // FIX: Use T12:00:00 to prevent timezone rollback
                  name: new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric'}), 
                  dateObj: dateStr, // Keep clean ISO string for sorting/filling
                  Revenue: 0, Orders: 0, Returns: 0, Exchanges: 0 
              };
          }
      };

      // 1. Process Orders
      orders.forEach(o => {
          const d = o.date.split('T')[0];
          initDay(d);
          dayMap[d].Orders += 1;
          dayMap[d].Revenue += Number(o.total_price);
      });

      // 2. Process Returns
      returns.forEach(r => {
          const d = r.date.split('T')[0];
          initDay(d);
          dayMap[d].Returns += 1;
      });

      // 3. Process Exchanges
      exchanges.forEach(e => {
          const d = e.date.split('T')[0];
          initDay(d);
          dayMap[d].Exchanges += 1;
      });

      // 4. FILL GAPS FOR X-AXIS CONSISTENCY
      const defaultVal = { Revenue: 0, Orders: 0, Returns: 0, Exchanges: 0 };
      return fillDataWithDateRange(dayMap, apiData.dateRange?.start, apiData.dateRange?.end, defaultVal);

  }, [apiData.shopify, apiData.dateRange]);

  // Aggregate totals for the individual platform cards (The Bottom Cards)
  const platformTotals = useMemo(() => {
      const sums = {
          facebook: { revenue: 0, orders: 0, spend: 0 },
          google: { revenue: 0, orders: 0, spend: 0 },
          pinterest: { revenue: 0, orders: 0, spend: 0 },
          klaviyoCampaigns: { revenue: 0, orders: 0, spend: 0 },
          klaviyoFlows: { revenue: 0, orders: 0, spend: 0 }
      };

      const campaigns = apiData.campaigns || {}; 

      if (campaigns.facebook) {
          campaigns.facebook.forEach(c => { 
             sums.facebook.revenue += c.purchaseConversionValue || 0; 
             sums.facebook.orders += c.purchases || 0;
             sums.facebook.spend += c.amountSpent || 0;
          });
      }
      if (campaigns.google) {
          campaigns.google.forEach(c => { 
             sums.google.revenue += c.purchaseConversionValue || 0; 
             sums.google.orders += c.purchases || 0;
             sums.google.spend += c.amountSpent || 0;
          });
      }
      if (campaigns.pinterest) {
          campaigns.pinterest.forEach(c => { 
             sums.pinterest.revenue += c.purchaseConversionValue || 0; 
             sums.pinterest.orders += c.purchases || 0;
             sums.pinterest.spend += c.amountSpent || 0;
          });
      }
      if (campaigns.klaviyoCampaigns) {
          campaigns.klaviyoCampaigns.forEach(c => { 
             sums.klaviyoCampaigns.revenue += c.purchaseConversionValue || 0; 
             sums.klaviyoCampaigns.orders += c.purchases || 0; 
          });
      }
      if (campaigns.klaviyoFlows) {
          campaigns.klaviyoFlows.forEach(c => { 
             sums.klaviyoFlows.revenue += c.purchaseConversionValue || 0; 
             sums.klaviyoFlows.orders += c.purchases || 0; 
          });
      }
      return sums;
  }, [apiData]);

  // CALCULATE TOP CARDS
  const totals = useMemo(() => {
    let s = 0;
    let r = 0;
    let c = 0;
    let paidSpend = 0;
    let paidRevenue = 0;

    // Sum active platforms based on List Data (guaranteed consistency)
    if (toggles.facebook) { 
        s += platformTotals.facebook.spend; 
        r += platformTotals.facebook.revenue; 
        c += platformTotals.facebook.orders;
        paidSpend += platformTotals.facebook.spend;
        paidRevenue += platformTotals.facebook.revenue;
    }
    if (toggles.google) { 
        s += platformTotals.google.spend; 
        r += platformTotals.google.revenue; 
        c += platformTotals.google.orders;
        paidSpend += platformTotals.google.spend;
        paidRevenue += platformTotals.google.revenue;
    }
    if (toggles.pinterest) { 
        s += platformTotals.pinterest.spend; 
        r += platformTotals.pinterest.revenue; 
        c += platformTotals.pinterest.orders;
        paidSpend += platformTotals.pinterest.spend;
        paidRevenue += platformTotals.pinterest.revenue;
    }
    if (toggles.klaviyo) { 
        // Klaviyo sum of Campaigns + Flows
        r += (platformTotals.klaviyoCampaigns.revenue + platformTotals.klaviyoFlows.revenue);
        c += (platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoCampaigns.orders);
    }

    const roas = paidSpend > 0 ? (paidRevenue / paidSpend).toFixed(2) : 0;

    // 🔥🔥 UPDATED: CALCULATE RETURN DATA FOR NEW CARD 🔥🔥
    const returnCount = apiData.shopify?.returns?.length || 0;
    const exchangeCount = apiData.shopify?.exchanges?.length || 0;
    const shopifyPurchases = apiData.shopify?.summary?.purchases || 0;
    
    // Total count for rate calculation
    const totalReturnsCount = returnCount + exchangeCount;
    
    // Formula: (Total Returns + Exchanges) / Total Shopify Purchases
    const returnRate = shopifyPurchases > 0 
        ? ((totalReturnsCount / shopifyPurchases) * 100).toFixed(1) 
        : 0;

    return { 
        spend: s, 
        revenue: r, 
        roas, 
        conversions: c, 
        // Pass the individual counts for the Detailed Card
        returnCount,
        exchangeCount,
        shopifyPurchases,
        returnRate, // Kept just in case, but usually handled in card
        spendGrowth: calculateGrowth(processedData, 'spend'), 
        revGrowth: calculateGrowth(processedData, 'revenue'), 
        roasGrowth: calculateRoasGrowth(processedData), 
        convGrowth: calculateGrowth(processedData, 'conversions') 
    };
  }, [platformTotals, processedData, toggles, apiData]); // Added apiData to dependency array


  const toggleTheme = () => { const newTheme = theme === 'light' ? 'dark' : (theme === 'dark' ? 'cute' : 'light'); setTheme(newTheme); localStorage.setItem('dashboard_theme', newTheme); };
  const getThemeColors = () => {
    if (theme === 'cute') return { revenue: '#F472B6', spend: '#A78BFA', roas: '#FBBF24', purchases: '#2DD4BF', grid: '#FCE7F3', text: '#9CA3AF' };
    if (theme === 'dark') return { revenue: '#3B82F6', spend: '#6366f1', roas: '#F97316', purchases: '#10B981', grid: '#374151', text: '#9CA3AF' };
    return { revenue: '#3B82F6', spend: '#6366f1', roas: '#F97316', purchases: '#10B981', grid: '#E5E7EB', text: '#6B7280' };
  };
  const themeColors = getThemeColors();

  if (!mounted) return null;
  if (!isAuthenticated) return <LoginScreen onLogin={handleLoginSuccess} />;

  return (
    <div className={`${theme} transition-colors duration-500`}>
      <CustomDatePicker isOpen={showDatePicker} onClose={()=>setShowDatePicker(false)} onApply={handleCustomDateApply} />
      <div className={`min-h-screen font-sans pb-12 
        ${theme === 'cute' ? 'bg-pink-50/30 text-slate-800' : 'bg-[#F5F5F7] dark:bg-[#0f1115] text-gray-900 dark:text-gray-100'}
      `}>
        <nav className={`sticky top-0 z-30 backdrop-blur-xl border-b px-8 py-4 
           ${theme === 'cute' ? 'bg-white/60 border-pink-100' : 'bg-white/80 dark:bg-[#1a1d24]/80 border-gray-200 dark:border-gray-800'}
        `}>
          <div className="flex justify-between items-center">
            <div className="flex items-center space-x-3">
              <img src="/Womads-Logo.png" alt="Womads Logo" className="h-10 w-auto object-contain" />
            </div>
            <div className="flex items-center space-x-4">
               {apiData.source === 'mock' && <span className="text-xs px-2 py-1 bg-yellow-100 text-yellow-800 rounded">Demo Mode</span>}
               {/* CHANGED: Hide chip on mobile in the top bar */}
               <div className="hidden md:block">
                  <DateRangeChip start={apiData.dateRange?.start} end={apiData.dateRange?.end} theme={theme} />
               </div>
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
               {/* NEW REFRESH BUTTON */}
               <button onClick={() => setRefreshKey(k => k + 1)} className={`p-2 rounded-full border shadow-sm 
                 ${theme === 'cute' ? 'bg-white border-pink-200 text-pink-400 hover:text-pink-600' : 'bg-white border-gray-200 dark:bg-gray-800 dark:border-gray-700'}
               `}>
                 <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
               </button>
               
               <button onClick={handleLogout} className={`p-2 rounded-full border shadow-sm hover:bg-red-50 dark:hover:bg-red-900/20 group
                 ${theme === 'cute' ? 'bg-white border-pink-200 text-pink-400' : 'bg-white border-gray-200 dark:bg-gray-800 dark:border-gray-700 text-gray-500'}
               `}><LogOut className="w-5 h-5 group-hover:text-red-500" /></button>
            </div>
          </div>
        </nav>

        {/* CHANGED: New Mobile Date Range Bar */}
        <div className={`md:hidden px-8 py-2 border-b flex justify-center ${theme === 'cute' ? 'bg-white/40 border-pink-50' : 'bg-white/40 dark:bg-gray-900/40 border-gray-200 dark:border-gray-800'}`}>
             <DateRangeChip start={apiData.dateRange?.start} end={apiData.dateRange?.end} theme={theme} />
        </div>

        <div className="w-full px-8 py-8">
          <div className="flex flex-col xl:flex-row justify-between mb-6 gap-6 items-center">
             <div className="min-w-[200px]">
                {/* CHANGED: Hide "Overview" text on mobile */}
                <h2 className="text-3xl font-bold hidden md:block">Overview</h2>
                {/* CHANGED: Hide Combined Performance text on mobile */}
                <p className={`text-sm mt-1 hidden md:block ${theme === 'cute' ? 'text-gray-400' : 'text-gray-500'}`}>Combined Performance</p>
             </div>
             {/* CHANGED: Mobile layout wrapper */}
             <div className="flex flex-col gap-4 w-full xl:w-auto md:flex-row md:items-center">
                {/* CHANGED: Platform Selector - Grid on mobile, Flex on desktop */}
                <div className={`p-1.5 rounded-xl border shadow-sm grid grid-cols-2 w-full md:w-auto md:flex items-center gap-2
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                    {['facebook', 'google', 'pinterest', 'klaviyo'].map(p => (
                        <button 
                            key={p} 
                            onClick={() => togglePlatform(p)}
                            className={`px-3 py-2 text-xs font-bold uppercase rounded-lg flex items-center justify-center md:justify-start gap-2 transition-all
                                ${toggles[p] 
                                    ? (theme === 'cute' ? 'bg-pink-100 text-pink-700' : 'bg-gray-900 text-white dark:bg-gray-700') 
                                    : 'text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50'}
                            `}
                        >
                            {toggles[p] ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                            {p}
                        </button>
                    ))}
                </div>

                {/* CHANGED: Time Selector - Grid on mobile (3 cols), Flex on desktop */}
                <div className={`p-1 rounded-lg border shadow-sm grid grid-cols-3 sm:grid-cols-4 md:flex md:overflow-x-auto w-full md:max-w-[600px]
                   ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}
                `}>
                   {['Today', 'Yesterday', '7D', '14D', '30D', 'MTD', '90D', 'YTD', '365D', 'Lifetime', 'Custom'].map(r => (
                     <button key={r} onClick={() => handleTimeRangeClick(r)} className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap 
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
              {/* MAIN METRIC CARDS (BLENDED - NO SHOPIFY) */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-6 mb-8">
                <MetricCard title="Total Spend" value={formatCurrency(totals.spend)} change={totals.spendGrowth} isPositive={true} icon={DollarSign} subValue="Ad Spend" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Total Revenue" value={formatCurrency(totals.revenue)} change={totals.revGrowth} isPositive={totals.revGrowth > 0} icon={CreditCard} subValue="Revenue" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Global ROAS" value={`${totals.roas}x`} change={totals.roasGrowth} isPositive={totals.roasGrowth > 0} icon={Target} subValue="ROAS (Paid)" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                <MetricCard title="Purchases" value={totals.conversions} change={totals.convGrowth} isPositive={totals.convGrowth > 0} icon={ShoppingCart} subValue="Orders" timeLabel={getTimeLabel(timeRange)} compareLabel={getCompareLabel(timeRange)} theme={theme} />
                
                {/* 🔥 NEW DETAILED RETURN CARD 🔥 */}
                <DetailedReturnCard 
                    totalOrders={totals.shopifyPurchases}
                    returnCount={totals.returnCount}
                    exchangeCount={totals.exchangeCount}
                    theme={theme}
                />
              </div>

              {/* INDIVIDUAL PLATFORM SUMMARY CARDS - WITH BRANDED COLORS */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
                  <PlatformSummaryCard title="Facebook" revenue={platformTotals.facebook.revenue} orders={platformTotals.facebook.orders} icon={Facebook} theme={theme} platform="facebook" />
                  <PlatformSummaryCard title="Google" revenue={platformTotals.google.revenue} orders={platformTotals.google.orders} icon={Search} theme={theme} platform="google" />
                  <PlatformSummaryCard title="Pinterest" revenue={platformTotals.pinterest.revenue} orders={platformTotals.pinterest.orders} icon={Pin} theme={theme} platform="pinterest" />
                  
                  <PlatformSummaryCard 
                    title="Klaviyo" 
                    revenue={platformTotals.klaviyoCampaigns.revenue + platformTotals.klaviyoFlows.revenue} 
                    orders={platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoFlows.orders} 
                    icon={Mail} 
                    theme={theme} 
                    platform="klaviyo"
                    // Pass the split data here
                    breakdown={{
                        campaigns: platformTotals.klaviyoCampaigns,
                        flows: platformTotals.klaviyoFlows
                    }}
                  />

                  {/* NEW SHOPIFY CARD */}
                  <PlatformSummaryCard 
                    title="Shopify" 
                    revenue={apiData.shopify?.summary?.revenue || 0} 
                    orders={apiData.shopify?.summary?.purchases || 0} 
                    icon={ShoppingBag} 
                    theme={theme} 
                    platform="shopify" 
                  />
              </div>

              {/* NEW: THE MAIN BRAIN - ATTRIBUTION REALITY CHECK */}
              <AttributionRealityCheck 
                  shopifyOrders={apiData.shopify.orders} 
                  platformTotals={platformTotals} 
                  theme={theme} 
              />

              {/* ========================================== */}
              {/* CHANGE 2: SPLIT GRID LAYOUT */}
              {/* ========================================== */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-10">
                
                {/* LEFT: Shopify Trends */}
                <ShopifyTrendsChart data={shopifyTrendData} theme={theme} />

                {/* RIGHT: Ad Performance Trends (Existing Chart) */}
                <div className={`p-6 rounded-3xl border shadow-sm h-full
                    ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'}
                `}>
                    <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                        <h3 className="font-bold text-lg">Performance Trends</h3>
                        {/* Existing Toggle Controls for Revenue, Spend, etc. */}
                        <div className="flex items-center gap-4 flex-wrap justify-center">
                            <div className="flex bg-gray-100 dark:bg-gray-700 rounded-lg p-1">
                                <button onClick={() => setChartType('bar')} className={`p-1.5 rounded-md ${chartType === 'bar' ? 'bg-white dark:bg-gray-600 shadow-sm' : 'text-gray-400'}`}><BarChart2 className="w-4 h-4" /></button>
                                <button onClick={() => setChartType('area')} className={`p-1.5 rounded-md ${chartType === 'area' ? 'bg-white dark:bg-gray-600 shadow-sm' : 'text-gray-400'}`}><TrendingUp className="w-4 h-4" /></button>
                            </div>
                            <div className="hidden md:block w-px h-6 bg-gray-200 dark:bg-gray-700 mx-2"></div>
                            <div className="flex gap-2 flex-wrap justify-center">
                                <button onClick={() => setShowRevenue(!showRevenue)} className={`px-2 py-1 text-[10px] rounded border ${showRevenue ? (theme === 'cute' ? 'bg-pink-50 text-pink-700 border-pink-200' : 'bg-blue-50 text-blue-600 border-blue-200') : 'text-gray-400'}`}>Rev</button>
                                <button onClick={() => setShowSpend(!showSpend)} className={`px-2 py-1 text-[10px] rounded border ${showSpend ? (theme === 'cute' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-indigo-50 text-indigo-600 border-indigo-200') : 'text-gray-400'}`}>Spend</button>
                                <button onClick={() => setShowPurchases(!showPurchases)} className={`px-2 py-1 text-[10px] rounded border ${showPurchases ? (theme === 'cute' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-50 text-emerald-600 border-emerald-200') : 'text-gray-400'}`}>Sales</button>
                                <button onClick={() => setShowRoas(!showRoas)} className={`px-2 py-1 text-[10px] rounded border ${showRoas ? (theme === 'cute' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-orange-50 text-orange-600 border-orange-200') : 'text-gray-400'}`}>ROAS</button>
                            </div>
                        </div>
                    </div>
                    
                    <div className="h-[300px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart key={JSON.stringify(processedData)} data={processedData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={themeColors.grid} />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 10}} dy={10} />
                            <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 10}} tickFormatter={(val) => `$${formatNumber(val)}`} />
                            <YAxis yAxisId="right" orientation="right" hide={!showRoas && !showPurchases} axisLine={false} tickLine={false} tick={{fill: themeColors.text, fontSize: 10}} />
                            <Tooltip content={(props) => <CustomChartTooltip {...props} theme={theme} />} />
                            <Legend wrapperStyle={{paddingTop: "20px"}} />
                            
                            {chartType === 'area' ? (
                                <>
                                {showRevenue && <Area yAxisId="left" type="monotone" dataKey="revenue" name="Revenue" stroke={themeColors.revenue} fill={themeColors.revenue} fillOpacity={0.1} strokeWidth={3} />}
                                {showSpend && <Area yAxisId="left" type="monotone" dataKey="spend" name="Spend" stroke={themeColors.spend} fill={themeColors.spend} fillOpacity={0.1} strokeWidth={2} />}
                                </>
                            ) : (
                                <>
                                {showRevenue && <Bar yAxisId="left" dataKey="revenue" name="Revenue" fill={themeColors.revenue} radius={[4, 4, 0, 0]} />}
                                {showSpend && <Bar yAxisId="left" dataKey="spend" name="Spend" fill={themeColors.spend} radius={[4, 4, 0, 0]} />}
                                </>
                            )}
                            {showPurchases && <Bar yAxisId="right" dataKey="conversions" name="Purchases" fill={themeColors.purchases} radius={[4, 4, 0, 0]} barSize={10} />}
                            {showRoas && <Line yAxisId="right" type="monotone" dataKey="roas" name="ROAS" stroke={themeColors.roas} strokeWidth={2} dot={{r: 4}} />}
                            </ComposedChart>
                        </ResponsiveContainer>
                    </div>
                </div>
              </div>

              {/* GRID: AD PLATFORMS & SHOPIFY ORDERS TABLE */}
              <div className="grid grid-cols-1 gap-8 mb-8">
                  
                  {/* === SHOPIFY ORDERS TABLE === */}
                  {apiData.shopify && (
                      <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                        <div className="flex items-center space-x-2 mb-6">
                            <ShoppingBag className={`w-5 h-5 ${theme === 'cute' ? 'text-emerald-500' : 'text-emerald-500'}`} />
                            <h3 className="font-bold">Recent Shopify Orders</h3>
                        </div>
                        <ShopifyOrdersTable orders={apiData.shopify.orders} theme={theme} />
                      </div>
                  )}

                  {/* 🔥 NEW: RETURNS & EXCHANGES WIDGET */}
                  <ReturnsExchangesWidget 
                      returns={apiData.shopify?.returns} 
                      exchanges={apiData.shopify?.exchanges} 
                      debug={apiData.debug?.returns} // Pass debug data
                      theme={theme} 
                  />
                    
                  {/* ... Rest of your cards (Facebook, Google, Pinterest) ... */}
                  <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Facebook className={`w-5 h-5 ${theme === 'cute' ? 'text-blue-500' : 'text-blue-600'}`} /><h3 className="font-bold">Facebook Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.facebook} theme={theme} />
                  </div>

                  <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Search className={`w-5 h-5 ${theme === 'cute' ? 'text-orange-500' : 'text-orange-600'}`} /><h3 className="font-bold">Google Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.google} theme={theme} />
                  </div>

                  {/* PINTEREST SECTION WITH DEBUG INSPECTOR */}
                  <div className={`p-6 rounded-3xl border shadow-sm ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Pin className={`w-5 h-5 ${theme === 'cute' ? 'text-pink-500' : 'text-red-600'}`} /><h3 className="font-bold">Pinterest Ads</h3></div>
                    <CampaignTable data={apiData.campaigns.pinterest} theme={theme} />

                    {/* 🔧 ADDED: Raw Pinterest API Inspector */}
                    {ENABLE_DEBUG_MODE && apiData.debug?.pinterest?.rawCampaignData && (
                        <div className="mt-6 border-t pt-4 border-dashed border-gray-200 dark:border-gray-700">
                             <div className="text-xs font-bold uppercase text-gray-400 mb-2">Debug Data Source</div>
                             <ApiInspector 
                                title="Raw Pinterest API Response" 
                                request={apiData.debug.pinterest.requestUrl || "GET /campaigns/analytics"}
                                response={apiData.debug.pinterest.rawCampaignData} 
                                theme={theme}
                                isError={!Array.isArray(apiData.debug.pinterest.rawCampaignData)}
                            />
                        </div>
                    )}
                  </div>
              </div>
              {/* GRID: KLAVIYO CAMPAIGNS & FLOWS - FULL WIDTH */}
              <div className="flex flex-col gap-8 mb-8 mt-8">
                  {/* 1. Campaigns Table (Full Width) */}
                  <div className={`p-6 rounded-3xl border shadow-sm w-full ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Mail className={`w-5 h-5 ${theme === 'cute' ? 'text-teal-500' : 'text-teal-600'}`} /><h3 className="font-bold">Klaviyo Campaigns</h3></div>
                    <CampaignTable data={apiData.campaigns.klaviyoCampaigns} theme={theme} isKlaviyo={true} />
                    
                    {/* NEW KLAVIYO DEBUGGER SECTION */}
                    <KlaviyoDebugTool theme={theme} authToken={authToken} />
                  </div>

                  {/* 2. Flows Table (Full Width, Stacked Below) */}
                  <div className={`p-6 rounded-3xl border shadow-sm w-full ${theme === 'cute' ? 'bg-white border-pink-100' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <div className="flex items-center space-x-2 mb-6"><Activity className={`w-5 h-5 ${theme === 'cute' ? 'text-teal-500' : 'text-teal-600'}`} /><h3 className="font-bold">Klaviyo Flows</h3></div>
                    <CampaignTable data={apiData.campaigns.klaviyoFlows} theme={theme} isKlaviyo={true} isFlow={true} />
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
