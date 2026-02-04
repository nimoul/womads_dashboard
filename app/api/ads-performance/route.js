// 1. FORCE DYNAMIC - MANDATORY FOR VERCEL
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';

// --- HELPERS ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- AUTH MIDDLEWARE ---
const isAuthenticated = (request) => {
    const authHeader = request.headers.get('authorization');
    const validUser = process.env.DASHBOARD_USER;
    const validPass = process.env.DASHBOARD_PASSWORD;
    if (!validUser || !validPass) return true;
    if (!authHeader) return false;
    const expectedToken = `Bearer ${Buffer.from(`${validUser}:${validPass}`).toString('base64')}`;
    return authHeader === expectedToken;
};

// --- DATE CALCULATOR ---
const getDateRange = (range, customStart, customEnd) => {
  if (range === 'Custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }
  // Anchor to Pacific Time (Klaviyo/FB default)
  const pacificString = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const anchor = new Date(pacificString);
  const formatDate = (date) => date.toISOString().split('T')[0];
  let start = new Date(anchor);
  let end = new Date(anchor);

  switch (range) {
    case 'Today': break;
    case 'Yesterday':
      start.setDate(anchor.getDate() - 1);
      end.setDate(anchor.getDate() - 1);
      break;
    case '7D':
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 7);
      break;
    case '14D':
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 14);
      break;
    case '30D':
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 30);
      break;
    case '90D':
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 90);
      break;
    case 'MTD':
      start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      break;
    case 'YTD':
      start = new Date(anchor.getFullYear(), 0, 1);
      break;
    case 'Lifetime':
      start = new Date('2020-01-01');
      break;
    default: 
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 7);
  }
  return { start: formatDate(start), end: formatDate(end) };
};

// --- GOOGLE TOKEN ---
async function getGoogleAccessToken() {
  const refresh_token = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  const client_id = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const client_secret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  if (!refresh_token || !client_id || !client_secret) return null;
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    });
    const data = await res.json();
    return data.access_token;
  } catch (e) { return null; }
}

export async function GET(request) {
  if (!isAuthenticated(request)) { return NextResponse.json({ error: 'Unauthorized' }, { status: 401 }); }

  const debugLog = { facebook: { status: 'Not Attempted' }, google: { status: 'Not Attempted' }, pinterest: { status: 'Not Attempted' }, klaviyo: { status: 'Not Attempted', logs: [] }, env: {}, dateRange: {} };
  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  const customStart = searchParams.get('start');
  const customEnd = searchParams.get('end');

  const { start: startDate, end: endDate } = getDateRange(range, customStart, customEnd);
  debugLog.dateRange = { start: startDate, end: endDate, timezone: 'PT' };

  // VARS
  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
  const fbId = process.env.FACEBOOK_AD_ACCOUNT_ID?.trim();
  const gCustId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, ''); 
  const gDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  const gManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, ''); 
  const pinToken = process.env.PINTEREST_ACCESS_TOKEN?.trim();
  const pinAdAccountId = process.env.PINTEREST_AD_ACCOUNT_ID?.trim();
  const klaviyoKey = process.env.KLAVIYO_API_KEY?.trim();

  debugLog.env = { fb: !!fbToken, google: !!gDevToken, pinterest: !!pinToken, klaviyo: !!klaviyoKey };

  const [fbData, googleData, pinterestData, klaviyoData] = await Promise.all([
    // FACEBOOK
    (async () => {
      if (!fbToken || !fbId) return null;
      try {
        const timeRangeJSON = JSON.stringify({ since: startDate, until: endDate });
        const url = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=account&time_increment=1&time_range=${timeRangeJSON}&limit=1000&fields=spend,action_values,actions&access_token=${fbToken}`;
        const res = await fetch(url);
        const json = await res.json();
        if (json.error) { debugLog.facebook.status = json.error.message; return null; }
        const campUrl = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=campaign&time_range=${timeRangeJSON}&limit=1000&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${fbToken}`;
        const campRes = await fetch(campUrl);
        const campJson = await campRes.json();
        debugLog.facebook.status = 'Success';
        return { trend: json.data || [], campaigns: campJson.data || [] };
      } catch (e) { debugLog.facebook.status = e.message; return null; }
    })(),

    // GOOGLE
    (async () => {
      if (!gCustId) return null;
      const accessToken = await getGoogleAccessToken();
      if (!accessToken) return null;
      try {
        const baseUrl = `https://googleads.googleapis.com/v19/customers/${gCustId}/googleAds:search`;
        const headers = { 'Authorization': `Bearer ${accessToken}`, 'developer-token': gDevToken, 'Content-Type': 'application/json' };
        if (gManagerId) headers['login-customer-id'] = gManagerId;
        const dateQuery = `segments.date BETWEEN '${startDate}' AND '${endDate}'`;
        const query = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE ${dateQuery} ORDER BY segments.date DESC`;
        const res = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query }) });
        const cType = res.headers.get("content-type");
        if(cType && cType.includes("html")) { debugLog.google.status = "HTML Error"; return null; }
        const json = await res.json();
        if (json.error) { debugLog.google.status = JSON.stringify(json.error); return null; }
        const campQuery = `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM campaign WHERE ${dateQuery} AND campaign.status = 'ENABLED'`;
        const campRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: campQuery }) });
        const campJson = await campRes.json();
        debugLog.google.status = 'Success';
        return { trend: json.results || [], campaigns: campJson.results || [] };
      } catch (e) { debugLog.google.status = e.message; return null; }
    })(),

    // PINTEREST
    (async () => {
      if (!pinToken || !pinAdAccountId) return null;
      try {
        const baseUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/analytics`;
        const params = new URLSearchParams({ start_date: startDate, end_date: endDate, columns: 'SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CONVERSIONS,TOTAL_VALUE_IN_MICRO_DOLLAR', granularity: 'DAY' });
        const res = await fetch(`${baseUrl}?${params.toString()}`, { headers: { 'Authorization': `Bearer ${pinToken}`, 'Content-Type': 'application/json' } });
        const json = await res.json();
        if (json.code) { debugLog.pinterest.status = json.message; return null; }
        const campBaseUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/campaigns/analytics`;
        const campParams = new URLSearchParams({ start_date: startDate, end_date: endDate, columns: 'CAMPAIGN_NAME,CAMPAIGN_ID,SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CONVERSIONS,TOTAL_VALUE_IN_MICRO_DOLLAR', granularity: 'TOTAL' });
        const campRes = await fetch(`${campBaseUrl}?${campParams.toString()}`, { headers: { 'Authorization': `Bearer ${pinToken}`, 'Content-Type': 'application/json' } });
        const campJson = await campRes.json();
        debugLog.pinterest.status = 'Success';
        return { trend: json || [], campaigns: campJson || [] };
      } catch (e) { debugLog.pinterest.status = e.message; return null; }
    })(),

    // KLAVIYO (BATCHED RESOLVER)
    (async () => {
      if (!klaviyoKey) return null;
      try {
        const kHeaders = { 'Authorization': `Klaviyo-API-Key ${klaviyoKey}`, 'revision': '2024-02-15', 'accept': 'application/json' };
        
        // 1. Metric Discovery (Robust)
        let salesId = null;
        let metricName = "";

        // Try exact matches first
        const candidates = ["Placed Order", "Ordered Product", "Complete Purchase"];
        for (const name of candidates) {
             // Encode space properly
             const res = await fetch(`https://a.klaviyo.com/api/metrics/?filter=equals(name,"${encodeURIComponent(name)}")`, { headers: kHeaders });
             const json = await res.json();
             if (json.data?.[0]?.id) {
                 salesId = json.data[0].id;
                 metricName = name;
                 debugLog.klaviyo.logs.push(`Found Exact Match: ${name}`);
                 break;
             }
        }

        // If not found, Deep Scan
        if (!salesId) {
            debugLog.klaviyo.logs.push("Starting Deep Scan (20 Pages)...");
            let nextLink = `https://a.klaviyo.com/api/metrics/`;
            let pages = 0;
            const scannedNames = [];
            
            while(nextLink && !salesId && pages < 20) {
                const res = await fetch(nextLink, { headers: kHeaders });
                const json = await res.json();
                const metrics = json.data || [];
                
                scannedNames.push(...metrics.map(m => m.attributes.name));

                const candidate = metrics.find(m => {
                    const n = m.attributes.name.toLowerCase();
                    const isSales = (n.includes('order') || n.includes('purchase') || n.includes('checkout'));
                    const isBad = n.includes('shipment') || n.includes('update') || n.includes('refund') || n.includes('return') || n.includes('cancel') || n.includes('fail') || n.includes('fulfillment');
                    return isSales && !isBad;
                });

                if (candidate) {
                    salesId = candidate.id;
                    metricName = candidate.attributes.name;
                    debugLog.klaviyo.logs.push(`Deep Scan Found: ${metricName}`);
                }
                nextLink = json.links?.next;
                pages++;
            }
            if(!salesId) debugLog.klaviyo.logs.push(`Scanned: ${scannedNames.slice(0, 10).join(", ")}...`);
        }

        // Get Other Metrics IDs (Opens, Clicks, Sent)
        const getMetricId = async (name) => {
            const r = await fetch(`https://a.klaviyo.com/api/metrics/?filter=equals(name,"${encodeURIComponent(name)}")`, { headers: kHeaders });
            const j = await r.json();
            return j.data?.[0]?.id;
        };
        
        const [opensId, clicksId, sentId] = await Promise.all([
            getMetricId("Opened Email"),
            getMetricId("Clicked Email"),
            getMetricId("Received Email")
        ]);

        if (!salesId) { debugLog.klaviyo.status = "No Sales Metric Found"; return null; }

        // 2. Fetch Aggregates
        const getAgg = async (metricId, measures) => {
            if(!metricId) return { data: { attributes: { data: [] } } };
            const body = {
                "data": {
                    "type": "metric-aggregate",
                    "attributes": {
                        "metric_id": metricId,
                        "interval": "day",
                        "measurements": measures,
                        "filter": [`greater-or-equal(datetime,${startDate}T00:00:00Z)`, `less-than(datetime,${endDate}T23:59:59Z)`],
                        "by": ["$attributed_message"]
                    }
                }
            };
            const res = await fetch('https://a.klaviyo.com/api/metric-aggregates/', {
                method: 'POST', headers: { ...kHeaders, 'content-type': 'application/json' }, body: JSON.stringify(body)
            });
            return res.json();
        };

        const [salesRes, opensRes, clicksRes, sentRes] = await Promise.all([
            getAgg(salesId, ["count", "sum_value"]),
            getAgg(opensId, ["count"]),
            getAgg(clicksId, ["count"]),
            getAgg(sentId, ["count"])
        ]);

        // 3. Process into Map
        const messageMap = {};
        const process = (response, type) => {
            const data = response?.data?.attributes?.data || [];
            data.forEach(item => {
                const msgId = item.dimensions?.[0];
                if (!msgId || msgId === "") return; // Skip unattributed
                if (!messageMap[msgId]) messageMap[msgId] = { id: msgId, revenue: 0, sales: 0, opens: 0, clicks: 0, sent: 0 };
                
                if (type === 'sales') {
                    messageMap[msgId].sales = item.measurements.count.reduce((a,b)=>a+b,0);
                    messageMap[msgId].revenue = item.measurements.sum_value ? item.measurements.sum_value.reduce((a,b)=>a+b,0) : 0;
                } else {
                    messageMap[msgId][type] = item.measurements.count.reduce((a,b)=>a+b,0);
                }
            });
        };

        process(salesRes, 'sales');
        process(opensRes, 'opens');
        process(clicksRes, 'clicks');
        process(sentRes, 'sent');

        // 4. RESOLVE NAMES (BATCHED TO AVOID 429)
        const activeIds = Object.values(messageMap)
           .filter(x => x.revenue > 0 || x.sales > 0 || x.sent > 0)
           .sort((a,b) => b.revenue - a.revenue)
           .slice(0, 40) // Increased limit
           .map(x => x.id);

        // Helper to chunk array
        const chunkArray = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));
        const batches = chunkArray(activeIds, 5); // 5 at a time

        for (const batch of batches) {
             await Promise.all(batch.map(async (msgId) => {
                 try {
                     const mRes = await fetch(`https://a.klaviyo.com/api/messages/${msgId}/?include=campaign,flow`, { headers: kHeaders });
                     const mJson = await mRes.json();
                     
                     let finalName = mJson.data?.attributes?.name || "Unknown";
                     let type = "Other";
                     let status = "Active";

                     if (mJson.included) {
                         const flow = mJson.included.find(i => i.type === 'flow');
                         const campaign = mJson.included.find(i => i.type === 'campaign');
                         
                         if (flow) {
                             finalName = flow.attributes.name;
                             type = "Flow";
                             status = flow.attributes.status;
                         } else if (campaign) {
                             finalName = campaign.attributes.name;
                             type = "Campaign";
                             status = campaign.attributes.status;
                         }
                     }
                     
                     if (messageMap[msgId]) {
                         messageMap[msgId].name = finalName;
                         messageMap[msgId].type = type;
                         messageMap[msgId].status = status;
                     }
                 } catch(e) { /* ignore */ }
             }));
             // Small delay between batches
             await new Promise(resolve => setTimeout(resolve, 200));
        }

        // 5. Aggregate by Parent Name
        const finalGroups = {};
        
        Object.values(messageMap).forEach(item => {
             // Only include items that resolved or have significant data
             if (item.revenue === 0 && item.sales === 0 && item.sent === 0) return;
             if (!item.name) return; // Skip unresolved to avoid clutter

             const name = item.name;
             const type = item.type || "Other";

             if (!finalGroups[name]) {
                 finalGroups[name] = { 
                     id: item.id, name, type, status: item.status || 'Active',
                     revenue: 0, sales: 0, opens: 0, clicks: 0, sent: 0 
                 };
             }
             
             finalGroups[name].revenue += item.revenue;
             finalGroups[name].sales += item.sales;
             finalGroups[name].opens += item.opens;
             finalGroups[name].clicks += item.clicks;
             finalGroups[name].sent += item.sent;
        });

        const allItems = Object.values(finalGroups).map(c => ({
            id: c.id,
            name: c.name,
            type: c.type,
            status: c.status === 'live' ? 'Live' : (c.status === 'sent' ? 'Sent' : c.status),
            amountSpent: 0,
            purchases: c.sales,
            purchaseConversionValue: c.revenue,
            purchaseRoas: '∞',
            openRate: c.sent > 0 ? ((c.opens / c.sent) * 100).toFixed(1) : 0,
            clickRate: c.sent > 0 ? ((c.clicks / c.sent) * 100).toFixed(1) : 0
        })).sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);

        const campaignsList = allItems.filter(i => i.type === 'Campaign');
        const flowsList = allItems.filter(i => i.type === 'Flow');

        // Trend Data
        const dailyTrend = {}; 
        const dates = salesRes?.data?.attributes?.dates || [];
        const rawSales = salesRes?.data?.attributes?.data || [];
        
        rawSales.forEach(r => {
            r.measurements.sum_value?.forEach((val, idx) => {
                const date = dates[idx].split('T')[0];
                if (!dailyTrend[date]) dailyTrend[date] = { rev: 0, count: 0 };
                dailyTrend[date].rev += val;
                dailyTrend[date].count += r.measurements.count[idx];
            });
        });

        debugLog.klaviyo.status = 'Success';
        return { trend: dailyTrend, campaigns: campaignsList, flows: flowsList };

      } catch (e) { 
        debugLog.klaviyo.status = 'Error'; 
        debugLog.klaviyo.logs.push(e.message);
        return null; 
      }
    })()
  ]);

  // --- MERGE ---
  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  let pinterestCampaigns = [];
  let klaviyoCampaigns = [];
  let klaviyoFlows = [];
  
  let source = (fbData || googleData || pinterestData || klaviyoData) ? 'real' : 'mock';

  if (!fbData && !googleData && !pinterestData && !klaviyoData) source = 'error';
  else {
    const getOrInitDate = (dateStr) => {
        let entry = finalTrend.find(f => f.dateObj === dateStr);
        if (!entry) {
            entry = {
                dateObj: dateStr,
                name: new Date(dateStr).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                spend: 0, revenue: 0, conversions: 0,
                facebook: { spend: 0, revenue: 0, conversions: 0 },
                google: { spend: 0, revenue: 0, conversions: 0 },
                pinterest: { spend: 0, revenue: 0, conversions: 0 },
                klaviyo: { revenue: 0, conversions: 0 }
            };
            finalTrend.push(entry);
        }
        return entry;
    };

    if (fbData) {
        fbData.trend.forEach(d => {
            const entry = getOrInitDate(d.date_start);
            const s = Number(d.spend);
            const r = getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase');
            const c = getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase');
            entry.facebook = { spend: s, revenue: r, conversions: c };
            entry.spend += s; entry.revenue += r; entry.conversions += c;
        });
        fbCampaigns = fbData.campaigns.map(c => ({
            id: c.id, name: c.campaign_name, status: 'Active',
            amountSpent: Number(c.spend), ctr: c.impressions ? ((c.inline_link_clicks/c.impressions)*100).toFixed(2) : 0,
            purchases: getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase'),
            purchaseConversionValue: getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase'),
            purchaseRoas: Number(c.spend) ? (getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')/c.spend).toFixed(2) : 0
        }));
    }

    if (googleData) {
        googleData.trend.forEach(row => {
            const entry = getOrInitDate(row.segments.date);
            const s = Number(row.metrics.costMicros)/1000000;
            const r = Number(row.metrics.conversionsValue);
            const c = Number(row.metrics.conversions);
            entry.google = { spend: s, revenue: r, conversions: c };
            entry.spend += s; entry.revenue += r; entry.conversions += c;
        });
        googleCampaigns = googleData.campaigns.map(row => ({
            id: row.campaign.id, name: row.campaign.name, status: row.campaign.status,
            amountSpent: Number(row.metrics.costMicros)/1000000, ctr: row.metrics.impressions ? ((row.metrics.clicks/row.metrics.impressions)*100).toFixed(2) : 0,
            purchases: Number(row.metrics.conversions), purchaseConversionValue: Number(row.metrics.conversionsValue),
            purchaseRoas: Number(row.metrics.costMicros) ? (Number(row.metrics.conversionsValue)/(Number(row.metrics.costMicros)/1000000)).toFixed(2) : 0
        }));
    }

    if (pinterestData) {
        pinterestData.trend.forEach(row => {
            const entry = getOrInitDate(row.DATE);
            const s = row.SPEND_IN_MICRO_DOLLAR / 1000000;
            const r = row.TOTAL_VALUE_IN_MICRO_DOLLAR / 1000000;
            const c = row.TOTAL_CONVERSIONS;
            entry.pinterest = { spend: s, revenue: r, conversions: c };
            entry.spend += s; entry.revenue += r; entry.conversions += c;
        });
        pinterestCampaigns = pinterestData.campaigns.map(row => ({
            id: row.CAMPAIGN_ID, name: row.CAMPAIGN_NAME, status: 'Active',
            amountSpent: row.SPEND_IN_MICRO_DOLLAR / 1000000, ctr: row.TOTAL_IMPRESSION ? ((row.TOTAL_CLICKTHROUGH/row.TOTAL_IMPRESSION)*100).toFixed(2) : 0,
            purchases: row.TOTAL_CONVERSIONS, purchaseConversionValue: row.TOTAL_VALUE_IN_MICRO_DOLLAR / 1000000,
            purchaseRoas: row.SPEND_IN_MICRO_DOLLAR ? (row.TOTAL_VALUE_IN_MICRO_DOLLAR/row.SPEND_IN_MICRO_DOLLAR).toFixed(2) : 0
        }));
    }

    if (klaviyoData && klaviyoData.trend) {
        klaviyoCampaigns = klaviyoData.campaigns || [];
        klaviyoFlows = klaviyoData.flows || [];
        
        Object.entries(klaviyoData.trend).forEach(([date, val]) => {
             const entry = getOrInitDate(date);
             entry.klaviyo.revenue = val.rev;
             entry.klaviyo.conversions = val.count;
             entry.revenue += val.rev;
             entry.conversions += val.count;
        });
    }
    
    finalTrend.sort((a,b) => new Date(a.dateObj) - new Date(b.dateObj));
    finalTrend = finalTrend.map(item => ({
         ...item,
         roas: item.spend ? (item.revenue/item.spend).toFixed(2) : 0,
         facebook: { ...item.facebook, roas: item.facebook?.spend ? (item.facebook.revenue/item.facebook.spend).toFixed(2) : 0 },
         google: { ...item.google, roas: item.google?.spend ? (item.google.revenue/item.google.spend).toFixed(2) : 0 },
         pinterest: { ...item.pinterest, roas: item.pinterest?.spend ? (item.pinterest.revenue/item.pinterest.spend).toFixed(2) : 0 },
         klaviyo: { ...item.klaviyo, roas: 0 }
    }));
  }

  return NextResponse.json({
    source, debug: debugLog, trend: finalTrend, campaigns: { facebook: fbCampaigns, google: googleCampaigns, pinterest: pinterestCampaigns, klaviyoCampaigns, klaviyoFlows }, dateRange: { start: startDate, end: endDate }
  });
}
