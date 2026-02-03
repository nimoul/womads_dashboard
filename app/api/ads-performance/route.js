// 1. FORCE DYNAMIC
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
    
    if (!validUser || !validPass) return true; // Allow if env not set (testing)
    if (!authHeader) return false;
    
    const expectedToken = `Bearer ${Buffer.from(`${validUser}:${validPass}`).toString('base64')}`;
    return authHeader === expectedToken;
};

// --- DATE CALCULATOR (PACIFIC TIME) ---
const getDateRange = (range, customStart, customEnd) => {
  if (range === 'Custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }

  // Anchor to Pacific Time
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
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    });
    const data = await res.json();
    return data.access_token;
  } catch (e) { return null; }
}

export async function GET(request) {
  if (!isAuthenticated(request)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const debugLog = { facebook: { status: 'Not Attempted', logs: [] }, google: { status: 'Not Attempted', logs: [] }, pinterest: { status: 'Not Attempted', logs: [] }, env: {}, dateRange: {} };

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  const customStart = searchParams.get('start');
  const customEnd = searchParams.get('end');

  // 1. CALCULATE DATES
  const { start: startDate, end: endDate } = getDateRange(range, customStart, customEnd);
  debugLog.dateRange = { start: startDate, end: endDate, timezone: 'PT' };

  // 2. READ VARS
  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
  const fbId = process.env.FACEBOOK_AD_ACCOUNT_ID?.trim();
  const gCustId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, ''); 
  const gDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  const gManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, ''); 
  
  // Pinterest Vars
  const pinToken = process.env.PINTEREST_ACCESS_TOKEN?.trim();
  const pinAdAccountId = process.env.PINTEREST_AD_ACCOUNT_ID?.trim();

  debugLog.env = { fb: !!fbToken, google: !!gDevToken, pinterest: !!pinToken };

  const [fbData, googleData, pinterestData] = await Promise.all([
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
        const params = new URLSearchParams({
          start_date: startDate,
          end_date: endDate,
          columns: 'SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CONVERSIONS,TOTAL_VALUE_IN_MICRO_DOLLAR',
          granularity: 'DAY'
        });

        const res = await fetch(`${baseUrl}?${params.toString()}`, {
          headers: { 'Authorization': `Bearer ${pinToken}`, 'Content-Type': 'application/json' }
        });
        
        const json = await res.json();
        if (json.code) { debugLog.pinterest.status = json.message; return null; }

        // Campaign Fetch
        const campBaseUrl = `https://api.pinterest.com/v5/ad_accounts/${pinAdAccountId}/campaigns/analytics`;
        const campParams = new URLSearchParams({
          start_date: startDate,
          end_date: endDate,
          columns: 'CAMPAIGN_NAME,CAMPAIGN_ID,SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,TOTAL_CONVERSIONS,TOTAL_VALUE_IN_MICRO_DOLLAR',
          granularity: 'TOTAL'
        });
        const campRes = await fetch(`${campBaseUrl}?${campParams.toString()}`, {
           headers: { 'Authorization': `Bearer ${pinToken}`, 'Content-Type': 'application/json' }
        });
        const campJson = await campRes.json();

        debugLog.pinterest.status = 'Success';
        return { trend: json || [], campaigns: campJson || [] };
      } catch (e) { debugLog.pinterest.status = e.message; return null; }
    })()
  ]);

  // --- MERGE ---
  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  let pinterestCampaigns = [];
  
  let source = (fbData || googleData || pinterestData) ? 'real' : 'mock';

  if (!fbData && !googleData && !pinterestData) source = 'error';
  else {
    // 1. Process FB
    if (fbData) {
        fbData.trend.forEach(d => {
            finalTrend.push({
                dateObj: d.date_start,
                name: new Date(d.date_start).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                spend: Number(d.spend),
                revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase'),
                conversions: getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase'),
                facebook: { spend: Number(d.spend), revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase'), conversions: getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase') },
                google: { spend: 0, revenue: 0, conversions: 0 },
                pinterest: { spend: 0, revenue: 0, conversions: 0 }
            });
        });
        fbCampaigns = fbData.campaigns.map(c => ({
            id: c.id, name: c.campaign_name, status: 'Active',
            amountSpent: Number(c.spend),
            ctr: c.impressions ? ((c.inline_link_clicks/c.impressions)*100).toFixed(2) : 0,
            addToCarts: getActionValue(c.actions, 'offsite_conversion.fb_pixel_add_to_cart'),
            costPerAddToCart: 0, 
            purchases: getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase'),
            purchaseRoas: Number(c.spend) ? (getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')/c.spend).toFixed(2) : 0,
            costPerResult: 0,
            purchaseConversionValue: getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')
        }));
    }

    // 2. Process Google
    if (googleData) {
        googleData.trend.forEach(row => {
            const dateKey = row.segments.date;
            const s = Number(row.metrics.costMicros)/1000000;
            const r = Number(row.metrics.conversionsValue);
            const c = Number(row.metrics.conversions);
            
            const existing = finalTrend.find(f => f.dateObj === dateKey);
            if (existing) {
                existing.google = { spend: s, revenue: r, conversions: c };
                existing.spend += s; existing.revenue += r; existing.conversions += c;
            } else {
                finalTrend.push({
                    dateObj: dateKey,
                    name: new Date(dateKey).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                    spend: s, revenue: r, conversions: c,
                    facebook: { spend: 0, revenue: 0, conversions: 0 },
                    google: { spend: s, revenue: r, conversions: c },
                    pinterest: { spend: 0, revenue: 0, conversions: 0 }
                });
            }
        });
        googleCampaigns = googleData.campaigns.map(row => ({
            id: row.campaign.id, name: row.campaign.name, status: row.campaign.status,
            amountSpent: Number(row.metrics.costMicros)/1000000,
            ctr: row.metrics.impressions ? ((row.metrics.clicks/row.metrics.impressions)*100).toFixed(2) : 0,
            addToCarts: 0, costPerAddToCart: 0,
            purchases: Number(row.metrics.conversions),
            purchaseRoas: Number(row.metrics.costMicros) ? (Number(row.metrics.conversionsValue)/(Number(row.metrics.costMicros)/1000000)).toFixed(2) : 0,
            costPerResult: 0, purchaseConversionValue: Number(row.metrics.conversionsValue)
        }));
    }

    // 3. Process Pinterest
    if (pinterestData) {
        pinterestData.trend.forEach(row => {
            const dateKey = row.DATE;
            // Pinterest uses Micros (divide by 1,000,000)
            const s = row.SPEND_IN_MICRO_DOLLAR / 1000000;
            const r = row.TOTAL_VALUE_IN_MICRO_DOLLAR / 1000000; 
            const c = row.TOTAL_CONVERSIONS; 

            const existing = finalTrend.find(f => f.dateObj === dateKey);
            if (existing) {
                existing.pinterest = { spend: s, revenue: r, conversions: c };
                existing.spend += s; existing.revenue += r; existing.conversions += c;
            } else {
                finalTrend.push({
                    dateObj: dateKey,
                    name: new Date(dateKey).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                    spend: s, revenue: r, conversions: c,
                    facebook: { spend: 0, revenue: 0, conversions: 0 },
                    google: { spend: 0, revenue: 0, conversions: 0 },
                    pinterest: { spend: s, revenue: r, conversions: c }
                });
            }
        });

        pinterestCampaigns = pinterestData.campaigns.map(row => {
            const spend = row.SPEND_IN_MICRO_DOLLAR / 1000000;
            const rev = row.TOTAL_VALUE_IN_MICRO_DOLLAR / 1000000;
            const clicks = row.TOTAL_CLICKTHROUGH;
            const imps = row.TOTAL_IMPRESSION;
            const pur = row.TOTAL_CONVERSIONS;

            return {
                id: row.CAMPAIGN_ID, name: row.CAMPAIGN_NAME, status: 'Active',
                amountSpent: spend,
                ctr: imps ? ((clicks/imps)*100).toFixed(2) : 0,
                addToCarts: 0, // Not standard
                costPerAddToCart: 0,
                purchases: pur,
                purchaseRoas: spend ? (rev/spend).toFixed(2) : 0,
                costPerResult: pur ? (spend/pur).toFixed(2) : 0,
                purchaseConversionValue: rev
            };
        });
    }
    
    finalTrend.sort((a,b) => new Date(a.dateObj) - new Date(b.dateObj));
    finalTrend = finalTrend.map(item => ({
         ...item,
         roas: item.spend ? (item.revenue/item.spend).toFixed(2) : 0,
         facebook: { ...item.facebook, roas: item.facebook?.spend ? (item.facebook.revenue/item.facebook.spend).toFixed(2) : 0 },
         google: { ...item.google, roas: item.google?.spend ? (item.google.revenue/item.google.spend).toFixed(2) : 0 },
         pinterest: { ...item.pinterest, roas: item.pinterest?.spend ? (item.pinterest.revenue/item.pinterest.spend).toFixed(2) : 0 }
    }));
  }

  return NextResponse.json({
    source, debug: debugLog, trend: finalTrend, campaigns: { facebook: fbCampaigns, google: googleCampaigns, pinterest: pinterestCampaigns }, dateRange: { start: startDate, end: endDate }
  });
}
