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

// --- PAGINATION HELPER ---
async function fetchAllKlaviyoItems(url, headers) {
    let allItems = [];
    let nextLink = url;
    let pageCount = 0;
    while (nextLink && pageCount < 10) {
        try {
            const res = await fetch(nextLink, { headers });
            const json = await res.json();
            if (json.data) allItems = [...allItems, ...json.data];
            nextLink = json.links?.next; 
            pageCount++;
        } catch (e) { break; }
    }
    return allItems;
}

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

  const debugLog = { 
    facebook: { status: 'Not Attempted' }, 
    google: { status: 'Not Attempted' }, 
    pinterest: { status: 'Not Attempted' }, 
    klaviyo: { 
        status: 'Not Attempted', 
        logs: [], 
        requests: {}, // Store payloads sent
        responses: {}, // Store raw responses
        trace: {} 
    }, 
    env: {}, 
    dateRange: {} 
  };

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

    // --- KLAVIYO (FIXED GROUPING LOGIC) ---
    (async () => {
      if (!klaviyoKey) return null;
      const kHeaders = { 'Authorization': `Klaviyo-API-Key ${klaviyoKey}`, 'revision': '2024-02-15', 'accept': 'application/json', 'content-type': 'application/json' };

      try {
        // 1. Metric Discovery
        let salesId = null;
        let metricName = "Unknown";
        
        let allMetrics = await fetchAllKlaviyoItems('https://a.klaviyo.com/api/metrics/', kHeaders);
        let candidate = allMetrics.find(m => m.attributes.name === "Placed Order");
        if (!candidate) candidate = allMetrics.find(m => m.attributes.name === "Ordered Product");
        
        if (candidate) { 
            salesId = candidate.id; 
            metricName = candidate.attributes.name;
            debugLog.klaviyo.logs.push(`✅ Found Metric: "${metricName}" (ID: ${salesId})`);
        } else {
            debugLog.klaviyo.status = "Metric Missing"; 
            debugLog.klaviyo.logs.push("❌ Error: Could not find 'Placed Order' or 'Ordered Product' metric.");
            return null; 
        }
        
        // 2. Prepare Payloads - FIXED: Group by MESSAGE_ID
        const campaignReportPayload = {
            "data": {
                "type": "campaign-values-report",
                "attributes": {
                    "timeframe": { "start": `${startDate}T00:00:00`, "end": `${endDate}T23:59:59` },
                    "statistics": ["conversion_value", "conversions"], 
                    "group_by": ["campaign_message_id"], // REQUIRED BY KLAVIYO
                    "conversion_metric_id": salesId
                }
            }
        };

        const flowReportPayload = {
            "data": {
                "type": "flow-values-report",
                "attributes": {
                    "timeframe": { "start": `${startDate}T00:00:00`, "end": `${endDate}T23:59:59` },
                    "statistics": ["conversion_value", "conversions"],
                    "group_by": ["flow_message_id"], // REQUIRED BY KLAVIYO
                    "conversion_metric_id": salesId
                }
            }
        };

        debugLog.klaviyo.requests.campaign = campaignReportPayload;
        debugLog.klaviyo.requests.flow = flowReportPayload;

        // 3. Fetch Data
        const [allCampaigns, allFlows, campStatsRes, flowStatsRes, trendRes] = await Promise.all([
             fetchAllKlaviyoItems('https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,\'email\')&fields[campaign]=name,status,send_time,scheduled_at', kHeaders),
             fetchAllKlaviyoItems('https://a.klaviyo.com/api/flows/?fields[flow]=name,status,updated', kHeaders),
             fetch('https://a.klaviyo.com/api/campaign-values-reports/', { method: 'POST', headers: kHeaders, body: JSON.stringify(campaignReportPayload) }),
             fetch('https://a.klaviyo.com/api/flow-values-reports/', { method: 'POST', headers: kHeaders, body: JSON.stringify(flowReportPayload) }),
             fetch('https://a.klaviyo.com/api/metric-aggregates/', {
                method: 'POST', headers: kHeaders,
                body: JSON.stringify({
                    "data": {
                        "type": "metric-aggregate",
                        "attributes": {
                            "metric_id": salesId,
                            "interval": "day",
                            "measurements": ["count", "sum_value"],
                            "filter": [`greater-or-equal(datetime,${startDate}T00:00:00)`,`less-than(datetime,${endDate}T23:59:59)`],
                            "by": ["$attributed_message"]
                        }
                    }
                })
             })
        ]);

        const campStats = await campStatsRes.json();
        const flowStats = await flowStatsRes.json();
        const trendJson = await trendRes.json();
        
        debugLog.klaviyo.responses.campaignRaw = campStats;
        debugLog.klaviyo.responses.flowRaw = flowStats;

        // 4. Helper to aggregate Messages back to Parent Campaign/Flow
        // Klaviyo returns stats per MESSAGE. We need to sum them up by Campaign/Flow.
        
        // Fetch message-to-campaign mapping if needed, but we can usually infer by matching the report results to our list.
        // Actually, report results have "campaign_id" inside them usually, OR we have to rely on the fact that we have to sum up everything.
        // BUT: The values-report output for 'campaign_message_id' groups usually returns { groupings: { campaign_message_id: "xyz" }, statistics: ... }
        
        // Since we can't easily map message_id -> campaign_id without another call, let's fetch full campaign/flow details including messages? 
        // OPTIMIZATION: We will fetch all messages for context.
        // EASIER WAY: Iterate through our known Campaigns, fetch their message IDs, and sum the stats from the report.
        
        // 4a. Build Map of Message ID -> Stats
        const messageStatsMap = {};
        
        if (campStats.data?.attributes?.results) {
            campStats.data.attributes.results.forEach(r => {
                const mid = r.groupings.campaign_message_id;
                messageStatsMap[mid] = r.statistics;
            });
        }
        if (flowStats.data?.attributes?.results) {
            flowStats.data.attributes.results.forEach(r => {
                const mid = r.groupings.flow_message_id;
                messageStatsMap[mid] = r.statistics;
            });
        }
        
        // 4b. We need to know which Message IDs belong to which Campaign.
        // We need to fetch campaign messages. This is heavy (N+1 queries).
        // ALTERNATIVE: Use `include=campaign_messages` in the initial campaign list fetch.
        
        const [allCampaignsWithMessages, allFlowsWithMessages] = await Promise.all([
             fetchAllKlaviyoItems('https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,\'email\')&include=campaign_messages&fields[campaign]=name,status,send_time,scheduled_at', kHeaders),
             fetchAllKlaviyoItems('https://a.klaviyo.com/api/flows/?include=flow_actions.flow_messages&fields[flow]=name,status,updated', kHeaders)
        ]);

        // 5. Merge Campaigns
        const finalCampaigns = [];
        
        if(allCampaignsWithMessages) {
            allCampaignsWithMessages.forEach(c => {
                if (c.attributes.status?.toLowerCase() === 'sent') {
                    // Sum up stats for all messages in this campaign
                    let totalRev = 0;
                    let totalOrders = 0;
                    
                    // Find messages in the 'included' array if available, or assume relationships
                    // The standard list response with `include` puts relation data in `relationships`
                    // But simpler: The relationships usually just list IDs.
                    
                    if (c.relationships?.campaign_messages?.data) {
                        c.relationships.campaign_messages.data.forEach(msgRef => {
                            const stats = messageStatsMap[msgRef.id];
                            if (stats) {
                                totalRev += stats.conversion_value;
                                totalOrders += stats.conversions;
                            }
                        });
                    }

                    finalCampaigns.push({
                        id: c.id,
                        name: c.attributes.name,
                        status: 'Sent',
                        sendDate: c.attributes.send_time || c.attributes.scheduled_at,
                        purchases: totalOrders, 
                        purchaseConversionValue: totalRev
                    });
                }
            });
        }

        // 6. Merge Flows
        const finalFlows = [];
        
        // Flows structure is deeper: Flow -> Flow Actions -> Flow Messages
        // This is complex to parse from a single list.
        // HACK: Since we just want the stats, let's look at the logic differently.
        // The flow-values-report grouped by flow_message_id returns stats for messages.
        // We unfortunately don't have a clean map of Message -> Flow without traversing.
        
        // Let's try to map what we can. 
        // For flows, obtaining the mapping is hard without many API calls.
        // BACKUP STRATEGY FOR FLOWS:
        // Use the `metric-aggregates` endpoint we called for Trend? 
        // No, that groups by $attributed_message (Subject Line).
        
        // NEW STRATEGY FOR FLOWS:
        // Iterate over the Flows we fetched.
        // We MUST fetch the flow actions to get message IDs.
        // This might be too slow for many flows.
        
        // LET'S TRY: Group by `flow_id` IS actually supported but requires a different endpoint style or maybe we just hit a quirk.
        // Wait, the error `Group by flow_message_id is required` implies we CANNOT group by flow_id directly on the `flow-values-report`.
        
        // WORKAROUND: We will fetch the Flow Report using `metric-aggregate` but grouped by `$flow`.
        // This is supported and much easier for high level stats!
        // Why didn't we do this? Because `*-values-reports` are usually more accurate for attribution.
        // But `metric-aggregate` allows grouping by `"$flow"`.
        
        const flowAggregatePayload = {
            "data": {
                "type": "metric-aggregate",
                "attributes": {
                    "metric_id": salesId,
                    "interval": "day", // or sum over range? "day" gives time series. 
                    // To get total over range, we sum the days.
                    "measurements": ["count", "sum_value"],
                    "filter": [`greater-or-equal(datetime,${startDate}T00:00:00)`,`less-than(datetime,${endDate}T23:59:59)`],
                    "by": ["$flow"]
                }
            }
        };
        
        // Let's replace the Flow Values Report with this Aggregate call for Flows.
        // It returns data grouped by Flow ID, which is exactly what we want.
        const flowAggRes = await fetch('https://a.klaviyo.com/api/metric-aggregates/', {
            method: 'POST', headers: kHeaders, body: JSON.stringify(flowAggregatePayload)
        });
        const flowAggJson = await flowAggRes.json();
        
        // Parse Flow Aggregates
        const flowStatsMap = {};
        if (flowAggJson.data?.attributes?.data) {
            flowAggJson.data.attributes.data.forEach(group => {
                const flowId = group.dimensions[0]; // This is the flow ID
                const totalRev = group.measurements.sum_value.reduce((a,b)=>a+b, 0);
                const totalCount = group.measurements.count.reduce((a,b)=>a+b, 0);
                flowStatsMap[flowId] = { rev: totalRev, count: totalCount };
            });
        }

        if(allFlows) {
            allFlows.forEach(f => {
                if (f.attributes.status?.toLowerCase() === 'live') {
                    const stats = flowStatsMap[f.id] || { rev: 0, count: 0 };
                    finalFlows.push({
                        id: f.id,
                        name: f.attributes.name,
                        status: 'Live',
                        updated: f.attributes.updated,
                        purchases: stats.count, 
                        purchaseConversionValue: stats.rev,
                        revenuePerRecipient: 0 
                    });
                }
            });
        }

        // Process Trend
        const dailyTrend = {};
        if (trendJson.data?.attributes?.dates) {
            const dates = trendJson.data.attributes.dates;
            const results = trendJson.data.attributes.data;
            results.forEach(item => {
                 item.measurements.sum_value.forEach((val, idx) => {
                     const dateKey = dates[idx].split('T')[0];
                     if(!dailyTrend[dateKey]) dailyTrend[dateKey] = { rev: 0, count: 0 };
                     dailyTrend[dateKey].rev += val;
                     dailyTrend[dateKey].count += item.measurements.count[idx];
                 });
            });
        }

        finalCampaigns.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);
        finalFlows.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);

        debugLog.klaviyo.status = 'Success';
        return { trend: dailyTrend, campaigns: finalCampaigns, flows: finalFlows };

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
