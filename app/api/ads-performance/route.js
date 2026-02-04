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
  const pacificString = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const anchor = new Date(pacificString);
  const formatDate = (date) => date.toISOString().split('T')[0];
  let start = new Date(anchor);
  let end = new Date(anchor);

  switch (range) {
    case 'Today': break;
    case 'Yesterday': start.setDate(anchor.getDate() - 1); end.setDate(anchor.getDate() - 1); break;
    case '7D': end.setDate(anchor.getDate() - 1); start.setDate(anchor.getDate() - 7); break;
    case '14D': end.setDate(anchor.getDate() - 1); start.setDate(anchor.getDate() - 14); break;
    case '30D': end.setDate(anchor.getDate() - 1); start.setDate(anchor.getDate() - 30); break;
    case '90D': end.setDate(anchor.getDate() - 1); start.setDate(anchor.getDate() - 90); break;
    case 'MTD': start = new Date(anchor.getFullYear(), anchor.getMonth(), 1); break;
    case 'YTD': start = new Date(anchor.getFullYear(), 0, 1); break;
    case 'Lifetime': start = new Date('2020-01-01'); break;
    default: end.setDate(anchor.getDate() - 1); start.setDate(anchor.getDate() - 7);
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

  const debugLog = { facebook: { status: 'Not Attempted' }, google: { status: 'Not Attempted' }, pinterest: { status: 'Not Attempted' }, klaviyo: { status: 'Not Attempted', logs: [], trace: {} }, env: {}, dateRange: {} };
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

    // KLAVIYO (CAMPAIGNS vs FLOWS SPLIT QUERY)
    (async () => {
      if (!klaviyoKey) return null;
      try {
        const kHeaders = { 'Authorization': `Klaviyo-API-Key ${klaviyoKey}`, 'revision': '2024-02-15', 'accept': 'application/json' };
        
        // 1. Metric Discovery
        let salesId = null;
        // Strict list based on your logs
        const targets = ["Placed Order", "Ordered Product"];
        
        let nextLink = `https://a.klaviyo.com/api/metrics/`;
        let pages = 0;
        while(nextLink && !salesId && pages < 20) {
            const res = await fetch(nextLink, { headers: kHeaders });
            const json = await res.json();
            const metrics = json.data || [];
            
            // Priority 1: Exact match "Placed Order"
            let candidate = metrics.find(m => m.attributes.name.trim() === "Placed Order");
            // Priority 2: "Ordered Product"
            if(!candidate) candidate = metrics.find(m => m.attributes.name.trim() === "Ordered Product");
            
            if (candidate) {
                salesId = candidate.id;
                debugLog.klaviyo.logs.push(`Metric Found: ${candidate.attributes.name} (${salesId})`);
            }
            nextLink = json.links?.next;
            pages++;
        }

        if (!salesId) { debugLog.klaviyo.status = "Metric 'Placed Order' not found"; return null; }

        // 2. Query for CAMPAIGNS (Group by $attributed_campaign_id)
        // This explicitly asks Klaviyo for revenue bucketed by campaign
        const campaignBody = {
            "data": {
                "type": "metric-aggregate",
                "attributes": {
                    "metric_id": salesId,
                    "interval": "day",
                    "measurements": ["count", "sum_value"],
                    "filter": [`greater-or-equal(datetime,${startDate}T00:00:00Z)`, `less-than(datetime,${endDate}T23:59:59Z)`],
                    "by": ["$attributed_campaign_id"]
                }
            }
        };

        // 3. Query for FLOWS (Group by $attributed_flow_id)
        const flowBody = {
            "data": {
                "type": "metric-aggregate",
                "attributes": {
                    "metric_id": salesId,
                    "interval": "day",
                    "measurements": ["count", "sum_value"],
                    "filter": [`greater-or-equal(datetime,${startDate}T00:00:00Z)`, `less-than(datetime,${endDate}T23:59:59Z)`],
                    "by": ["$attributed_flow_id"]
                }
            }
        };

        const [campAggRes, flowAggRes] = await Promise.all([
            fetch('https://a.klaviyo.com/api/metric-aggregates/', { method: 'POST', headers: { ...kHeaders, 'content-type': 'application/json' }, body: JSON.stringify(campaignBody) }),
            fetch('https://a.klaviyo.com/api/metric-aggregates/', { method: 'POST', headers: { ...kHeaders, 'content-type': 'application/json' }, body: JSON.stringify(flowBody) })
        ]);

        const campAgg = await campAggRes.json();
        const flowAgg = await flowAggRes.json();

        // LOG RAW RESPONSES FOR DEBUG
        debugLog.klaviyo.trace.campaignRaw = campAgg;
        debugLog.klaviyo.trace.flowRaw = flowAgg;

        if (campAgg.errors || flowAgg.errors) {
            debugLog.klaviyo.status = "API Error (Check Raw Data)";
            return null;
        }

        // 4. Resolve Names (Campaigns)
        const campaignData = [];
        const campResults = campAgg.data?.attributes?.data || [];
        
        for (const item of campResults) {
            const id = item.dimensions?.[0]; // Campaign ID
            const sales = item.measurements.count.reduce((a,b)=>a+b,0);
            const revenue = item.measurements.sum_value.reduce((a,b)=>a+b,0);
            
            if (id && (sales > 0 || revenue > 0)) {
                let name = id;
                try {
                    const cRes = await fetch(`https://a.klaviyo.com/api/campaigns/${id}/`, { headers: kHeaders });
                    const cJson = await cRes.json();
                    if(cJson.data) name = cJson.data.attributes.name;
                } catch(e) {}
                
                campaignData.push({
                    id, name, type: 'Campaign', status: 'Sent',
                    purchases: sales, purchaseConversionValue: revenue,
                    openRate: 0, clickRate: 0 // Would need separate queries for these
                });
            }
        }

        // 5. Resolve Names (Flows)
        const flowData = [];
        const flowResults = flowAgg.data?.attributes?.data || [];

        for (const item of flowResults) {
            const id = item.dimensions?.[0]; // Flow ID
            const sales = item.measurements.count.reduce((a,b)=>a+b,0);
            const revenue = item.measurements.sum_value.reduce((a,b)=>a+b,0);

            if (id && (sales > 0 || revenue > 0)) {
                let name = id;
                let status = 'Live';
                try {
                    const fRes = await fetch(`https://a.klaviyo.com/api/flows/${id}/`, { headers: kHeaders });
                    const fJson = await fRes.json();
                    if(fJson.data) {
                        name = fJson.data.attributes.name;
                        status = fJson.data.attributes.status;
                    }
                } catch(e) {}

                flowData.push({
                    id, name, type: 'Flow', status,
                    purchases: sales, purchaseConversionValue: revenue,
                    openRate: 0, clickRate: 0
                });
            }
        }

        // 6. Aggregate Trend (Combine both)
        const dailyTrend = {}; 
        const dates = campAgg.data?.attributes?.dates || [];
        
        // Add Campaigns to trend
        campResults.forEach(r => {
            r.measurements.sum_value?.forEach((val, idx) => {
                const date = dates[idx].split('T')[0];
                if (!dailyTrend[date]) dailyTrend[date] = { rev: 0, count: 0 };
                dailyTrend[date].rev += val;
                dailyTrend[date].count += r.measurements.count[idx];
            });
        });
        // Add Flows to trend
        flowResults.forEach(r => {
            r.measurements.sum_value?.forEach((val, idx) => {
                const date = dates[idx].split('T')[0];
                if (!dailyTrend[date]) dailyTrend[date] = { rev: 0, count: 0 };
                dailyTrend[date].rev += val;
                dailyTrend[date].count += r.measurements.count[idx];
            });
        });

        debugLog.klaviyo.status = 'Success';
        return { trend: dailyTrend, campaigns: campaignData, flows: flowData };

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
