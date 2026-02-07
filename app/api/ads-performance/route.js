// 1. FORCE DYNAMIC - MANDATORY FOR VERCEL
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';

// --- HELPERS ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- UTM PARSER HELPER ---
const parseUtms = (url) => {
    if (!url) return { source: null, medium: null, campaign: null };
    try {
        const fullUrl = url.startsWith('http') ? url : `http://dummy.com${url}`;
        const searchParams = new URL(fullUrl).searchParams;
        return {
            source: searchParams.get('utm_source'),
            medium: searchParams.get('utm_medium'),
            campaign: searchParams.get('utm_campaign'),
            term: searchParams.get('utm_term'),
            content: searchParams.get('utm_content')
        };
    } catch (e) {
        return { source: null, medium: null, campaign: null };
    }
};

// --- TIMEZONE HELPER ---
const getEstOffset = () => {
  // Returns fixed offset for EST/EDT
  return '-05:00'; 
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

// --- DATE CALCULATOR (FIXED FOR CHANGE 3) ---
const getDateRange = (range, customStart, customEnd) => {
  // 1. Handle Custom Range explicitly
  if (range === 'Custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }

  // 2. Create Anchor Date (Today in EST)
  // We use string manipulation to avoid UTC shifts
  const now = new Date();
  const options = { timeZone: "America/New_York", year: 'numeric', month: '2-digit', day: '2-digit' };
  const formatter = new Intl.DateTimeFormat('en-CA', options); // en-CA gives YYYY-MM-DD
  const todayStr = formatter.format(now);
  
  const anchor = new Date(todayStr + 'T12:00:00'); // Set to noon to avoid boundary issues
  
  let start = new Date(anchor);
  let end = new Date(anchor);

  const formatDate = (date) => date.toISOString().split('T')[0];

  switch (range) {
    case 'Today':
      // Start and End are today
      break;
    case 'Yesterday':
      start.setDate(anchor.getDate() - 1);
      end.setDate(anchor.getDate() - 1);
      break;
    case '7D':
      end.setDate(anchor.getDate() - 1); // Up to yesterday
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
      // From 1st of month to Yesterday
      start.setDate(1);
      end.setDate(anchor.getDate() - 1);
      // Edge case: If today is the 1st, MTD is Today
      if (anchor.getDate() === 1) end = new Date(anchor);
      break;
    case 'YTD':
      start.setMonth(0, 1); // Jan 1st
      end.setDate(anchor.getDate() - 1);
      break;
    case 'Lifetime':
      start = new Date('2020-01-01');
      end.setDate(anchor.getDate() - 1);
      break;
    default: 
      // Default to 7D
      end.setDate(anchor.getDate() - 1);
      start.setDate(anchor.getDate() - 7);
  }

  return { start: formatDate(start), end: formatDate(end) };
};

// --- ROBUST PAGINATION HELPER ---
async function fetchAllKlaviyoItems(url, headers, debugLogArray) {
    let allItems = [];
    let nextLink = url;
    let pageCount = 0;
    while (nextLink && pageCount < 10) { 
        try {
            const res = await fetch(nextLink, { headers });
            if (!res.ok) {
                const errText = await res.text();
                if (debugLogArray) debugLogArray.push(`❌ API Error (${res.status}) on ${url}: ${errText}`);
                break;
            }
            const json = await res.json();
            if (json.data) allItems = [...allItems, ...json.data];
            nextLink = json.links?.next; 
            pageCount++;
        } catch (e) { 
            if (debugLogArray) debugLogArray.push(`❌ Network Error on ${url}: ${e.message}`);
            break; 
        }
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

  const { searchParams } = new URL(request.url);
  const debugCampaignId = searchParams.get('debug_campaign_id');
  
  const klaviyoKey = process.env.KLAVIYO_API_KEY?.trim();

  // ==========================================
  // 🎯 SPECIAL MODE: SINGLE CAMPAIGN DEBUG
  // ==========================================
  if (debugCampaignId) {
    if (!klaviyoKey) return NextResponse.json({ error: 'Missing API Key' });

    const trace = [];
    const kHeaders = { 
        'Authorization': `Klaviyo-API-Key ${klaviyoKey}`, 
        'revision': '2024-02-15', 
        'accept': 'application/json', 
        'content-type': 'application/json' 
    };

    const addTrace = (name, desc, method, url, reqPayload, resPayload, status, extracted) => {
        trace.push({
            name, description: desc, method, endpoint: url,
            requestPayload: reqPayload, responsePayload: resPayload, status, extractedData: extracted
        });
    };

    try {
        const metricUrl = 'https://a.klaviyo.com/api/metrics/';
        addTrace('Step 1: Get Metrics', 'Fetching all metrics to find "Placed Order" ID.', 'GET', metricUrl, null, '...fetching...', 'pending');
        
        const metricRes = await fetch(metricUrl, { headers: kHeaders });
        const metricJson = await metricRes.json();
        
        let placedOrderMetric = metricJson.data?.find(m => m.attributes.name === 'Placed Order');
        if (!placedOrderMetric) placedOrderMetric = metricJson.data?.find(m => m.attributes.name === 'Ordered Product');
        
        if (!placedOrderMetric) {
              addTrace('Step 1: Get Metrics', 'Could not find "Placed Order" metric.', 'GET', metricUrl, null, metricJson, 'error');
              return NextResponse.json({ debugTrace: trace });
        }

        const metricId = placedOrderMetric.id;
        trace[0] = { ...trace[0], responsePayload: metricJson, status: 'success', extractedData: { metricName: placedOrderMetric.attributes.name, metricId: metricId } };

        const campUrl = `https://a.klaviyo.com/api/campaigns/${debugCampaignId}/`;
        addTrace('Step 2: Get Campaign', 'Fetching details for the specific Campaign ID provided.', 'GET', campUrl, null, '...fetching...', 'pending');
        
        const campRes = await fetch(campUrl, { headers: kHeaders });
        const campJson = await campRes.json();

        if (!campRes.ok) {
              trace[1] = { ...trace[1], responsePayload: campJson, status: 'error' };
              return NextResponse.json({ debugTrace: trace });
        }
        
        trace[1] = { ...trace[1], responsePayload: campJson, status: 'success', extractedData: { name: campJson.data.attributes.name, status: campJson.data.attributes.status } };

        const reportUrl = 'https://a.klaviyo.com/api/campaign-values-reports/';
        const reportPayload = {
          "data": {
            "type": "campaign-values-report",
            "attributes": {
              "filter": `equals(campaign_id,'${debugCampaignId}')`,
              "timeframe": { "key": "all" },
              "statistics": ["conversion_value", "count"],
              "conversion_metric_id": metricId
            }
          }
        };

        addTrace('Step 3: Get Revenue Report', 'Querying attribution report for total lifetime revenue.', 'POST', reportUrl, reportPayload, '...fetching...', 'pending');

        const reportRes = await fetch(reportUrl, { 
            method: 'POST', 
            headers: kHeaders, 
            body: JSON.stringify(reportPayload) 
        });
        const reportJson = await reportRes.json();
        
        const results = reportJson.data?.attributes?.results?.[0]?.statistics || {};
        
        trace[2] = { 
            ...trace[2], 
            responsePayload: reportJson, 
            status: reportRes.ok ? 'success' : 'error', 
            extractedData: { 
                revenue: results.conversion_value || 0,
                orders: results.count || 0
            } 
        };

        return NextResponse.json({ debugTrace: trace });

    } catch (e) {
        return NextResponse.json({ debugTrace: trace, error: e.message });
    }
  }

  // ==========================================
  // 📊 STANDARD DASHBOARD MODE
  // ==========================================
  const debugLog = { 
    facebook: { status: 'Not Attempted' }, 
    google: { status: 'Not Attempted' }, 
    pinterest: { status: 'Not Attempted' }, 
    klaviyo: { status: 'Not Attempted', logs: [], requests: {}, responses: {}, trace: {} }, 
    shopify: { status: 'Not Attempted' },
    // 🔥 NEW: Returns Debug Log
    returns: { status: 'Not Attempted', raw: null },
    env: {}, 
    dateRange: {} 
  };

  const range = searchParams.get('range') || '7D';
  const customStart = searchParams.get('start');
  const customEnd = searchParams.get('end');

  const { start: startDate, end: endDate } = getDateRange(range, customStart, customEnd);
  debugLog.dateRange = { start: startDate, end: endDate, timezone: 'America/New_York' };

  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
  const fbId = process.env.FACEBOOK_AD_ACCOUNT_ID?.trim();
  const gCustId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, ''); 
  const gDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  const gManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, ''); 
  const pinToken = process.env.PINTEREST_ACCESS_TOKEN?.trim();
  const pinAdAccountId = process.env.PINTEREST_AD_ACCOUNT_ID?.trim();
  const shopifyToken = process.env.SHOPIFY_ACCESS_TOKEN?.trim();
  const shopifyDomain = process.env.SHOPIFY_STORE_DOMAIN?.trim();
  
  debugLog.env = { fb: !!fbToken, google: !!gDevToken, pinterest: !!pinToken, klaviyo: !!klaviyoKey, shopify: !!shopifyToken };

  // 🔥 CHANGED: Added returnsData to the destructuring
  const [fbData, googleData, pinterestData, klaviyoData, shopifyData, returnsData] = await Promise.all([
    // FACEBOOK
    (async () => {
      if (!fbToken || !fbId) return null;
      try {
        const timeRangeJSON = JSON.stringify({ since: startDate, until: endDate });
        
        const insightsUrl = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=campaign&time_increment=1&time_range=${timeRangeJSON}&limit=1000&fields=spend,action_values,actions&access_token=${fbToken}`;
        const campInsightsUrl = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=campaign&time_range=${timeRangeJSON}&limit=1000&fields=campaign_id,campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${fbToken}`;
        const campStatusUrl = `https://graph.facebook.com/v19.0/act_${fbId}/campaigns?fields=id,effective_status&limit=1000&access_token=${fbToken}`;

        const [trendRes, campRes, statusRes] = await Promise.all([
            fetch(insightsUrl),
            fetch(campInsightsUrl),
            fetch(campStatusUrl)
        ]);

        const trendJson = await trendRes.json();
        const campJson = await campRes.json();
        const statusJson = await statusRes.json();

        if (trendJson.error) { debugLog.facebook.status = trendJson.error.message; return null; }

        const statusMap = {};
        if (statusJson.data) {
            statusJson.data.forEach(c => statusMap[c.id] = c.effective_status);
        }

        const mergedCampaigns = (campJson.data || []).map(c => ({
            ...c,
            effective_status: statusMap[c.campaign_id] || 'Unknown'
        }));

        debugLog.facebook.status = 'Success';
        return { trend: trendJson.data || [], campaigns: mergedCampaigns };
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
        const headers = { 'Authorization': `Bearer ${pinToken}`, 'Content-Type': 'application/json' };

        // --- 1. Get Account-Level Trend ---
        const baseUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/analytics`;
        const params = new URLSearchParams({ start_date: startDate, end_date: endDate, columns: 'SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CHECKOUT,TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR', granularity: 'DAY' });
        
        const res = await fetch(`${baseUrl}?${params.toString()}`, { headers });
        const json = await res.json();
        
        if (json.code || json.message || !Array.isArray(json)) { 
            debugLog.pinterest.status = json.message || 'API Error (Trend)'; 
            return null; 
        }
        
        // --- 2. Get Campaign IDs ---
        const listUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/campaigns`;
        const listParams = new URLSearchParams({ page_size: 50, entity_statuses: 'ACTIVE,PAUSED,ARCHIVED' });
        
        const listRes = await fetch(`${listUrl}?${listParams.toString()}`, { headers });
        const listJson = await listRes.json();
        const campaignIds = listJson.items?.map(c => c.id) || [];

        if (campaignIds.length === 0) {
             debugLog.pinterest.status = 'Success (No Campaigns Found)';
             return { trend: json || [], campaigns: [] };
        }

        // --- 3. Get Campaign Analytics ---
        const campBaseUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/campaigns/analytics`;
        const campParams = new URLSearchParams({ 
            start_date: startDate, 
            end_date: endDate, 
            campaign_ids: campaignIds.join(','), 
            columns: 'CAMPAIGN_NAME,CAMPAIGN_ID,CAMPAIGN_ENTITY_STATUS,SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CHECKOUT,TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR', 
            granularity: 'TOTAL' 
        });
        
        const campRes = await fetch(`${campBaseUrl}?${campParams.toString()}`, { headers });
        const campJson = await campRes.json();

        debugLog.pinterest.rawCampaignData = campJson; 
        debugLog.pinterest.requestUrl = `${campBaseUrl}?${campParams.toString()}`;

        // --- 4. PREPARE DATA FOR MERGE ---
        const validCampaigns = Array.isArray(campJson) ? campJson.map(row => {
            
            let statusStr = 'Unknown';
            if (row.CAMPAIGN_ENTITY_STATUS === 1) statusStr = 'Active';
            else if (row.CAMPAIGN_ENTITY_STATUS === 0) statusStr = 'Paused';
            else if (row.CAMPAIGN_ENTITY_STATUS === 2) statusStr = 'Archived';
            else statusStr = String(row.CAMPAIGN_ENTITY_STATUS || 'Unknown');

            return {
                CAMPAIGN_ID: row.CAMPAIGN_ID,
                CAMPAIGN_NAME: row.CAMPAIGN_NAME,
                CAMPAIGN_STATUS: statusStr,
                SPEND_IN_MICRO_DOLLAR: row.SPEND_IN_MICRO_DOLLAR || 0,
                TOTAL_CLICKTHROUGH: row.TOTAL_CLICKTHROUGH || 0,
                TOTAL_IMPRESSION: row.TOTAL_IMPRESSION || 0,
                TOTAL_CONVERSIONS: row.TOTAL_CHECKOUT || 0,
                TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR: row.TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR || 0
            };
        }) : [];

        debugLog.pinterest.status = 'Success';
        return { trend: json || [], campaigns: validCampaigns };
      } catch (e) { 
          debugLog.pinterest.status = e.message; 
          return null; 
      }
    })(),

    // KLAVIYO
    (async () => {
      if (!klaviyoKey) return null;
      const kHeaders = { 
          'Authorization': `Klaviyo-API-Key ${klaviyoKey}`, 
          'revision': '2024-02-15', 
          'accept': 'application/json', 
          'content-type': 'application/json' 
      };

      const diagnosticData = { errors: [] };

      try {
        let salesId = null;
        let allMetrics = await fetchAllKlaviyoItems('https://a.klaviyo.com/api/metrics/', kHeaders, debugLog.klaviyo.logs);
        let candidate = allMetrics.find(m => m.attributes.name === "Placed Order");
        if (!candidate) candidate = allMetrics.find(m => m.attributes.name === "Ordered Product");
        
        if (candidate) { 
            salesId = candidate.id; 
        } else {
            return { diagnosticData, error: "Metric not found" }; 
        }
        
        const campaignAggPayload = {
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
        };

        const flowAggPayload = {
            "data": {
                "type": "metric-aggregate",
                "attributes": {
                    "metric_id": salesId,
                    "interval": "day",
                    "measurements": ["count", "sum_value"],
                    "filter": [`greater-or-equal(datetime,${startDate}T00:00:00)`,`less-than(datetime,${endDate}T23:59:59)`],
                    "by": ["$attributed_flow"] 
                }
            }
        };

        const fieldsParam = 'fields[campaign]=name,status,send_time,scheduled_at,updated_at';
        
        const [emailCampaigns, smsCampaigns, allFlows, campAggRes, flowAggRes] = await Promise.all([
             fetchAllKlaviyoItems(`https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,'email')&sort=-updated_at&${fieldsParam}`, kHeaders, debugLog.klaviyo.logs),
             fetchAllKlaviyoItems(`https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,'sms')&sort=-updated_at&${fieldsParam}`, kHeaders, debugLog.klaviyo.logs),
             fetchAllKlaviyoItems('https://a.klaviyo.com/api/flows/?fields[flow]=name,status,updated', kHeaders, debugLog.klaviyo.logs),
             fetch('https://a.klaviyo.com/api/metric-aggregates/', { method: 'POST', headers: kHeaders, body: JSON.stringify(campaignAggPayload) }),
             fetch('https://a.klaviyo.com/api/metric-aggregates/', { method: 'POST', headers: kHeaders, body: JSON.stringify(flowAggPayload) })
        ]);

        const campAggJson = await campAggRes.json();
        const flowAggJson = await flowAggRes.json();
        
        const allCampaignsRaw = [...(emailCampaigns || []), ...(smsCampaigns || [])];
        const campaignMap = {}; 
        allCampaignsRaw.forEach(c => {
              let rawStatus = c.attributes.status || 'Unknown';
              campaignMap[c.id] = {
                  id: c.id,
                  name: c.attributes.name,
                  status: rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase(),
                  sendDate: c.attributes.send_time || c.attributes.scheduled_at || c.attributes.updated_at,
                  purchases: 0,
                  purchaseConversionValue: 0,
              };
        });

        const moneyMessageIds = new Set();
        if (campAggJson.data?.attributes?.data) {
            campAggJson.data.attributes.data.forEach(group => {
                const messageId = group.dimensions[0];
                if (messageId && messageId.length > 10) moneyMessageIds.add(messageId);
            });
        }

        const messageToCampaignIdMap = {};
        await Promise.all(Array.from(moneyMessageIds).map(async (msgId) => {
            try {
                const lookupRes = await fetch(`https://a.klaviyo.com/api/campaign-messages/${msgId}/?include=campaign`, { headers: kHeaders });
                if (lookupRes.ok) {
                    const lookupJson = await lookupRes.json();
                    const parentId = lookupJson.data?.relationships?.campaign?.data?.id;
                    if (parentId) messageToCampaignIdMap[msgId] = parentId;
                }
            } catch (err) { }
        }));

        let finalCampaignsList = []; 
        const processedCampaignIds = new Set();

        if (campAggJson.data?.attributes?.data) {
            campAggJson.data.attributes.data.forEach(group => {
                const messageId = group.dimensions[0];
                const totalRev = group.measurements.sum_value.reduce((a,b)=>a+b, 0);
                const totalCount = group.measurements.count.reduce((a,b)=>a+b, 0);

                if (totalRev > 0 || totalCount > 0) {
                    let parentId = messageToCampaignIdMap[messageId];
                    
                    if (!parentId && campaignMap[messageId]) {
                        parentId = messageId;
                    }

                    if (parentId && campaignMap[parentId]) {
                        campaignMap[parentId].purchases += totalCount;
                        campaignMap[parentId].purchaseConversionValue += totalRev;
                        processedCampaignIds.add(parentId);
                    } else if (messageId && messageId.length === 26) { 
                         finalCampaignsList.push({
                             id: messageId,
                             name: `Unmapped Campaign (${messageId.substring(0,6)}...)`,
                             status: 'Archived',
                             sendDate: new Date().toISOString(),
                             purchases: totalCount,
                             purchaseConversionValue: totalRev,
                             isMapped: false
                         });
                    }
                }
            });
        }

        Object.values(campaignMap).forEach(c => {
            if (processedCampaignIds.has(c.id) || c.status === 'Sent' || c.status === 'Sending') {
                if (!finalCampaignsList.includes(c)) finalCampaignsList.push(c);
            }
        });

        const mergedMap = {};
        finalCampaignsList.forEach(c => {
            if (!mergedMap[c.id]) { mergedMap[c.id] = c; } 
            else {
                mergedMap[c.id].purchases += c.purchases || 0;
                mergedMap[c.id].purchaseConversionValue += c.purchaseConversionValue || 0;
            }
        });
        finalCampaignsList = Object.values(mergedMap);

        const flowStatsMap = {};
        if (flowAggJson.data?.attributes?.data) {
            flowAggJson.data.attributes.data.forEach(group => {
                const flowId = group.dimensions[0];
                const totalRev = group.measurements.sum_value.reduce((a,b)=>a+b, 0);
                const totalCount = group.measurements.count.reduce((a,b)=>a+b, 0);
                flowStatsMap[flowId] = { rev: totalRev, count: totalCount };
            });
        }
        const finalFlows = [];
        if(allFlows) {
            allFlows.forEach(f => {
                const fStatus = f.attributes.status || 'Draft';
                if (fStatus.toLowerCase() === 'live' || flowStatsMap[f.id]) {
                    const stats = flowStatsMap[f.id] || { rev: 0, count: 0 };
                    finalFlows.push({
                        id: f.id,
                        name: f.attributes.name,
                        status: 'Live',
                        updated: f.attributes.updated,
                        purchases: stats.count, 
                        purchaseConversionValue: stats.rev
                    });
                }
            });
        }

        const dailyTrend = {};
        if (campAggJson.data?.attributes?.dates) {
            const dates = campAggJson.data.attributes.dates;
            campAggJson.data.attributes.data.forEach(item => {
                  item.measurements.sum_value.forEach((val, idx) => {
                      const dateKey = dates[idx].split('T')[0];
                      if(!dailyTrend[dateKey]) dailyTrend[dateKey] = { rev: 0, count: 0 };
                      dailyTrend[dateKey].rev += val;
                      dailyTrend[dateKey].count += item.measurements.count[idx];
                  });
            });
            if (flowAggJson.data?.attributes?.data) {
                flowAggJson.data.attributes.data.forEach(item => {
                        item.measurements.sum_value.forEach((val, idx) => {
                           const dateKey = dates[idx].split('T')[0];
                           if(!dailyTrend[dateKey]) dailyTrend[dateKey] = { rev: 0, count: 0 };
                           dailyTrend[dateKey].rev += val;
                           dailyTrend[dateKey].count += item.measurements.count[idx];
                        });
                });
            }
        }

        finalCampaignsList.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);
        finalFlows.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);

        debugLog.klaviyo.status = 'Success';
        return { trend: dailyTrend, campaigns: finalCampaignsList, flows: finalFlows, diagnosticData };

      } catch (e) { 
        debugLog.klaviyo.status = 'Error'; 
        debugLog.klaviyo.logs.push(e.message);
        return { diagnosticData: { error: e.message } }; 
      }
    })(),

    // ==========================================
    // 🛍️ SHOPIFY WITH WATERFALL ATTRIBUTION
    // ==========================================
    (async () => {
        if (!shopifyToken || !shopifyDomain) {
            debugLog.shopify.status = 'Skipped (Missing Env Vars)';
            return null;
        }

        try {
            const cleanDomain = shopifyDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
            let allOrders = [];
            
            // TIMEZONE FIX
            const offset = getEstOffset(); 
            const createdMin = `${startDate}T00:00:00${offset}`;
            const createdMax = `${endDate}T23:59:59${offset}`;

            const encodedMin = encodeURIComponent(createdMin);
            const encodedMax = encodeURIComponent(createdMax);

            // Added: landing_site, referring_site to fields for attribution
            let nextUrl = `https://${cleanDomain}/admin/api/2024-01/orders.json?status=any&created_at_min=${encodedMin}&created_at_max=${encodedMax}&limit=250&fields=id,name,created_at,total_price,customer,financial_status,test,landing_site,referring_site,note_attributes,discount_codes`;

            debugLog.shopify.requestUrl = nextUrl;
            debugLog.shopify.dateParams = { min: createdMin, max: createdMax };

            // PAGINATION LOOP
            while (nextUrl) {
                const res = await fetch(nextUrl, {
                    headers: { 'X-Shopify-Access-Token': shopifyToken, 'Content-Type': 'application/json' }
                });

                debugLog.shopify.httpStatus = res.status;

                if (!res.ok) {
                    const errorText = await res.text();
                    debugLog.shopify.status = `Error: ${res.status}`;
                    debugLog.shopify.responseBody = errorText;
                    if (allOrders.length === 0) return null;
                    break;
                }

                const json = await res.json();
                const pageOrders = json.orders || [];
                allOrders.push(...pageOrders);

                const linkHeader = res.headers.get('Link');
                nextUrl = null; 
                if (linkHeader && linkHeader.includes('rel="next"')) {
                    const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
                    if (match) nextUrl = match[1];
                }
            }
            
            let totalRevenue = 0;
            let totalPurchases = 0;
            let filteredOrders = [];

            allOrders.forEach(order => {
                if (order.test) return; 
                if (order.financial_status === 'voided') return;
                
                // --- NEW CHECK: Skip orders with $0 total (Exchanges/Returns) ---
                const val = parseFloat(order.total_price) || 0;
                if (val === 0) return;

                totalRevenue += val;
                totalPurchases += 1;
                filteredOrders.push(order);
            });

            filteredOrders.sort((a,b) => new Date(b.created_at) - new Date(a.created_at));

            // --- WATERFALL ATTRIBUTION LOGIC (On Filtered List) ---
            const mappedOrders = filteredOrders.map(o => {
                const landingUrl = o.landing_site || '';
                const referrerUrl = o.referring_site || '';
                const utms = parseUtms(landingUrl);
                
                // Track all signals found
                const signals = [];
                let primaryChannel = 'Direct/Unknown';
                let attributionTier = 4; // 1=Strongest, 4=Weakest

                // --- TIER 1: CLICK IDs (Strongest Signal) ---
                if (landingUrl.includes('fbclid=')) {
                    signals.push('Facebook Ads');
                    if (attributionTier > 1) { primaryChannel = 'Facebook Ads'; attributionTier = 1; }
                }
                if (landingUrl.includes('gclid=') || landingUrl.includes('gbraid=') || landingUrl.includes('wbraid=')) {
                    signals.push('Google Ads');
                    if (attributionTier > 1) { primaryChannel = 'Google Ads'; attributionTier = 1; }
                }
                if (landingUrl.includes('_kx=') || (utms.source && utms.source.toLowerCase().includes('klaviyo'))) {
                    signals.push('Email (Klaviyo)');
                    if (attributionTier > 1) { primaryChannel = 'Email (Klaviyo)'; attributionTier = 1; }
                }
                if (landingUrl.includes('epik=')) { // Pinterest Click ID
                    signals.push('Pinterest Ads');
                    if (attributionTier > 1) { primaryChannel = 'Pinterest Ads'; attributionTier = 1; }
                }

                // --- TIER 2: UTM TAGS (Medium Signal) ---
                if (attributionTier > 1) {
                    const medium = (utms.medium || '').toLowerCase();
                    const source = (utms.source || '').toLowerCase();
                    
                    if (medium === 'paid' || medium === 'cpc' || medium === 'product_sync') {
                        if (source.includes('face') || source.includes('insta') || source.includes('meta')) {
                            primaryChannel = 'Facebook Ads'; attributionTier = 2;
                        } else if (source.includes('google')) {
                            primaryChannel = 'Google Ads'; attributionTier = 2;
                        } else if (source.includes('pinterest')) {
                            primaryChannel = 'Pinterest Ads'; attributionTier = 2;
                        } else {
                            primaryChannel = 'Other Paid'; attributionTier = 2;
                        }
                    }
                }

                // --- TIER 3: REFERRER (Weak Signal/Organic) ---
                const refLower = referrerUrl.toLowerCase();
                
                // Helper to classify referrer
                if (refLower.includes('facebook.com') || refLower.includes('instagram.com') || refLower.includes('l.facebook.com')) {
                    signals.push('Organic Social (FB/IG)');
                    if (attributionTier > 2) { primaryChannel = 'Organic Social'; attributionTier = 3; }
                } else if (refLower.includes('google.com')) {
                    signals.push('Organic Search (Google)');
                    if (attributionTier > 2) { primaryChannel = 'Organic Search'; attributionTier = 3; }
                } else if (refLower.includes('pinterest.com')) {
                    signals.push('Organic Social (Pinterest)');
                    if (attributionTier > 2) { primaryChannel = 'Organic Social'; attributionTier = 3; }
                } else if (refLower.length > 5 && !refLower.includes(cleanDomain)) {
                    // Capture other referrers that are NOT the store domain itself
                    signals.push(`Referral: ${new URL(referrerUrl).hostname}`);
                    if (attributionTier > 2) { primaryChannel = 'Referral'; attributionTier = 3; }
                }

                return {
                    id: o.id,
                    order_number: o.name,
                    date: o.created_at,
                    total_price: parseFloat(o.total_price),
                    customer: o.customer ? `${o.customer.first_name || ''} ${o.customer.last_name || ''}`.trim() : 'Guest',
                    landing_site: o.landing_site,
                    referring_site: o.referring_site,
                    
                    // NEW ATTRIBUTION FIELDS
                    attribution_channel: primaryChannel,
                    attribution_tier: attributionTier, // 1=ClickID, 2=UTM, 3=Referrer, 4=Direct
                    all_signals: [...new Set(signals)], // Unique signals found
                    referrer_domain: referrerUrl ? (new URL(referrerUrl).hostname) : 'Direct',
                    
                    utm_source: utms.source,
                    utm_medium: utms.medium,
                    utm_campaign: utms.campaign,
                    discount_codes: o.discount_codes?.map(d => d.code).join(', ') || '',
                    attributes: o.note_attributes || []
                };
            });

            debugLog.shopify.status = 'Success';
            debugLog.shopify.orderCount = mappedOrders.length;
            
            return {
                summary: { sessions: 0, purchases: totalPurchases, revenue: totalRevenue, atc: 0 },
                orders: mappedOrders
            };

        } catch (e) {
            console.error("Shopify Fetch Error:", e);
            debugLog.shopify.status = 'Network Error';
            debugLog.shopify.errorDetails = e.message;
            return null;
        }
    })(),


// 🔥 NEW: GRAPHQL FETCH FOR RETURNS & EXCHANGES (PAGINATED)
    (async () => {
        if (!shopifyToken || !shopifyDomain) return null;
        try {
            const cleanDomain = shopifyDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
            const graphqlUrl = `https://${cleanDomain}/admin/api/2024-07/graphql.json`;

            let allOrders = [];
            let hasNextPage = true;
            let endCursor = null;
            let safetyCounter = 0; // Prevent infinite loops

            // LOOP TO FETCH ALL PAGES
            while (hasNextPage && safetyCounter < 50) {
                const query = `
                {
                  orders(
                    first: 50, 
                    after: ${endCursor ? `"${endCursor}"` : "null"}, 
                    sortKey: UPDATED_AT, 
                    query: "updated_at:>=${startDate} AND updated_at:<=${endDate} AND (return_status:returned OR return_status:in_progress OR tag:'CORSO-EXCHANGE-ORDER' OR tag:'CREW-RETURN' OR tag:exchange OR tag:return)"
                  ) {
                    pageInfo {
                      hasNextPage
                      endCursor
                    }
                    edges {
                      node {
                        id
                        name
                        createdAt
                        tags
                        customer { displayName }
                        lineItems(first: 10) {
                          nodes {
                            title
                            quantity
                          }
                        }
                        returns(first: 10) {
                          nodes {
                            id
                            status
                            returnLineItems(first: 10) {
                              nodes {
                                quantity
                                returnReason
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
                `;

                const res = await fetch(graphqlUrl, {
                    method: 'POST',
                    headers: {
                        'X-Shopify-Access-Token': shopifyToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ query })
                });

                const json = await res.json();
                
                if (json.errors) {
                    debugLog.returns.status = `GraphQL Error: ${json.errors[0].message}`;
                    break;
                }

                const edges = json.data?.orders?.edges || [];
                allOrders = [...allOrders, ...edges];

                // Update Pagination Flags
                const pageInfo = json.data?.orders?.pageInfo;
                hasNextPage = pageInfo?.hasNextPage || false;
                endCursor = pageInfo?.endCursor || null;
                safetyCounter++;
            }

            debugLog.returns.rawCount = allOrders.length; 

            // PROCESS ALL FETCHED ORDERS
            let returnsList = [];
            let exchangesList = [];

            allOrders.forEach(({ node: order }) => {
                const tags = order.tags || [];
                const lowerTags = tags.map(t => t.toLowerCase());
                
                // --- STRATEGY 1: TAG-BASED DETECTION (For Corso/App Orders) ---
                if (lowerTags.some(t => t.includes('exchange'))) {
                    exchangesList.push({
                        id: order.id,
                        orderName: order.name,
                        customer: order.customer?.displayName || 'Guest',
                        date: order.createdAt,
                        status: 'Processed', 
                        quantity: order.lineItems?.nodes?.reduce((a,b) => a + (b.quantity || 0), 0) || 0,
                        reasons: tags.join(', '), 
                        exchangeItems: order.lineItems?.nodes?.map(n => n.title).join(', ') || "Exchange Item"
                    });
                    return; 
                }

                if (lowerTags.some(t => t.includes('return'))) {
                     returnsList.push({
                        id: order.id,
                        orderName: order.name,
                        customer: order.customer?.displayName || 'Guest',
                        date: order.createdAt,
                        status: 'Returned',
                        quantity: order.lineItems?.nodes?.reduce((a,b) => a + (b.quantity || 0), 0) || 0,
                        reasons: tags.join(', ')
                    });
                    return;
                }

                // --- STRATEGY 2: NATIVE SHOPIFY RETURNS (Fallback) ---
                const returnNodes = order.returns?.nodes || [];
                returnNodes.forEach(ret => {
                    const item = {
                        id: ret.id,
                        orderName: order.name,
                        customer: order.customer?.displayName || 'Guest',
                        date: order.createdAt,
                        status: ret.status,
                        quantity: ret.returnLineItems?.nodes?.reduce((acc, n) => acc + (n.quantity || 0), 0) || 0,
                        reasons: ret.returnLineItems?.nodes?.map(r => r.returnReason).join(', ') || 'N/A'
                    };
                    returnsList.push(item);
                });
            });

            debugLog.returns.status = 'Success';
            return { returns: returnsList, exchanges: exchangesList };

        } catch (e) {
            debugLog.returns.status = e.message;
            return { returns: [], exchanges: [] };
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
  let klaviyoDiagnostics = {};
  let shopifySummary = { sessions: 0, purchases: 0, revenue: 0, atc: 0 };
  let shopifyOrders = [];
  // 🔥 NEW: Arrays for Returns/Exchanges
  let shopifyReturns = [];
  let shopifyExchanges = [];
  
  let source = (fbData || googleData || pinterestData || klaviyoData || shopifyData) ? 'real' : 'mock';

  if (!fbData && !googleData && !pinterestData && !klaviyoData && !shopifyData) source = 'error';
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
                klaviyo: { revenue: 0, conversions: 0 },
                // 🔥 NEW: Trend fields for Returns
                returnsCount: 0,
                exchangesCount: 0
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
        fbCampaigns = fbData.campaigns.map(c => {
            const spend = Number(c.spend) || 0;
            const purchases = getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase');
            const rev = getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase');
            const atc = getActionValue(c.actions, 'add_to_cart') || getActionValue(c.actions, 'omni_add_to_cart');
            
            return {
                id: c.campaign_id || c.id, 
                name: c.campaign_name, 
                status: c.effective_status || 'Unknown', 
                amountSpent: spend, 
                ctr: c.impressions ? ((c.inline_link_clicks/c.impressions)*100).toFixed(2) : 0,
                addToCarts: atc,
                costPerAddToCart: atc > 0 ? (spend / atc) : 0,
                purchases: purchases,
                costPerResult: purchases > 0 ? (spend / purchases) : 0,
                purchaseConversionValue: rev,
                purchaseRoas: spend > 0 ? (rev/spend).toFixed(2) : 0
            };
        });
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
        googleCampaigns = googleData.campaigns.map(row => {
            const spend = Number(row.metrics.costMicros)/1000000;
            const purchases = Number(row.metrics.conversions);
            const rev = Number(row.metrics.conversionsValue);
            
            return {
                id: row.campaign.id, name: row.campaign.name, status: row.campaign.status,
                amountSpent: spend, 
                ctr: row.metrics.impressions ? ((row.metrics.clicks/row.metrics.impressions)*100).toFixed(2) : 0,
                addToCarts: 0, 
                costPerAddToCart: 0,
                purchases: purchases, 
                costPerResult: purchases > 0 ? (spend / purchases) : 0,
                purchaseConversionValue: rev,
                purchaseRoas: spend > 0 ? (rev/spend).toFixed(2) : 0
            };
        });
    }

    if (pinterestData) {
        pinterestData.trend.forEach(row => {
            const entry = getOrInitDate(row.DATE);
            const s = row.SPEND_IN_MICRO_DOLLAR / 1000000;
            // FIX: Read from the new key TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR
            const r = row.TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR / 1000000;
            const c = row.TOTAL_CONVERSIONS;
            entry.pinterest = { spend: s, revenue: r, conversions: c };
            entry.spend += s; entry.revenue += r; entry.conversions += c;
        });
        pinterestCampaigns = pinterestData.campaigns.map(row => {
            const spend = row.SPEND_IN_MICRO_DOLLAR / 1000000;
            const purchases = row.TOTAL_CONVERSIONS;
            // FIX: Read from the new key TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR
            const rev = row.TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR / 1000000;
            
            return {
                id: row.CAMPAIGN_ID, name: row.CAMPAIGN_NAME, 
                status: row.CAMPAIGN_STATUS || 'Active', 
                amountSpent: spend, 
                ctr: row.TOTAL_IMPRESSION ? ((row.TOTAL_CLICKTHROUGH/row.TOTAL_IMPRESSION)*100).toFixed(2) : 0,
                addToCarts: 0, 
                costPerAddToCart: 0,
                purchases: purchases, 
                costPerResult: purchases > 0 ? (spend / purchases) : 0,
                purchaseConversionValue: rev,
                purchaseRoas: spend > 0 ? (rev/spend).toFixed(2) : 0
            };
        });
    }

    if (klaviyoData && klaviyoData.trend) {
        klaviyoCampaigns = klaviyoData.campaigns || [];
        klaviyoFlows = klaviyoData.flows || [];
        klaviyoDiagnostics = klaviyoData.diagnosticData || {}; 
        
        Object.entries(klaviyoData.trend).forEach(([date, val]) => {
             const entry = getOrInitDate(date);
             entry.klaviyo.revenue = val.rev;
             entry.klaviyo.conversions = val.count;
             entry.revenue += val.rev;
             entry.conversions += val.count;
        });
    }

    if (shopifyData) {
        shopifySummary = shopifyData.summary;
        shopifyOrders = shopifyData.orders;
    }

    // 🔥 NEW: Process Returns/Exchanges for Trend Chart
    if (returnsData) {
        shopifyReturns = returnsData.returns || [];
        shopifyExchanges = returnsData.exchanges || [];

        // Aggregate daily counts for the chart
        shopifyReturns.forEach(r => {
            const dateStr = r.date.split('T')[0];
            const entry = getOrInitDate(dateStr);
            entry.returnsCount = (entry.returnsCount || 0) + 1;
        });
        
        shopifyExchanges.forEach(ex => {
            const dateStr = ex.date.split('T')[0];
            const entry = getOrInitDate(dateStr);
            entry.exchangesCount = (entry.exchangesCount || 0) + 1;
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
    source, 
    debug: debugLog, 
    trend: finalTrend, 
    campaigns: { 
        facebook: fbCampaigns, 
        google: googleCampaigns, 
        pinterest: pinterestCampaigns, 
        klaviyoCampaigns, 
        klaviyoFlows,
        klaviyoDiagnostics 
    },
    shopify: {
        summary: shopifySummary,
        orders: shopifyOrders,
        // 🔥 NEW: Export the return/exchange lists
        returns: shopifyReturns,
        exchanges: shopifyExchanges
    },
    dateRange: { start: startDate, end: endDate }
  });
}
