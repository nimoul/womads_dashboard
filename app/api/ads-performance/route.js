// 1. FORCE DYNAMIC
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';

// --- HELPERS ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- DATE CALCULATOR (Fixed for Timezone/Offsets) ---
const getDateRange = (range, customStart, customEnd) => {
  const today = new Date();
  const formatDate = (date) => date.toISOString().split('T')[0];
  
  // Create distinct date objects to avoid mutation reference errors
  let start = new Date(today);
  let end = new Date(today);

  if (range === 'Custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }

  // FIX: Shift standard ranges back by 1 day to match "Completed Days"
  // If today is Feb 3, "Last 7 Days" should be Jan 27 - Feb 2 (Facebook Standard)
  
  switch (range) {
    case 'Today':
      // Keep as today
      break;
    case 'Yesterday':
      start.setDate(today.getDate() - 1);
      end.setDate(today.getDate() - 1);
      break;
    case '7D':
      end.setDate(today.getDate() - 1); // End yesterday
      start.setDate(today.getDate() - 7); // Start 7 days ago
      break;
    case '14D':
      end.setDate(today.getDate() - 1);
      start.setDate(today.getDate() - 14);
      break;
    case '30D':
      end.setDate(today.getDate() - 1);
      start.setDate(today.getDate() - 30);
      break;
    case '90D':
      end.setDate(today.getDate() - 1);
      start.setDate(today.getDate() - 90);
      break;
    case 'MTD':
      start = new Date(today.getFullYear(), today.getMonth(), 1);
      // End is today for MTD usually, or yesterday if you want strictly completed
      // Keeping end as Today for MTD to see live progress
      break;
    case 'YTD':
      start = new Date(today.getFullYear(), 0, 1);
      break;
    case 'Lifetime':
      start = new Date('2020-01-01');
      break;
    default: // Default to 7D behavior
      end.setDate(today.getDate() - 1);
      start.setDate(today.getDate() - 7);
  }

  return { start: formatDate(start), end: formatDate(end) };
};

export async function GET(request) {
  // DEBUG LOG
  const debugLog = { facebook: { status: 'Not Attempted', logs: [] }, google: { status: 'Not Attempted', logs: [] }, env: {}, dateRange: {} };

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  const customStart = searchParams.get('start');
  const customEnd = searchParams.get('end');

  // CALCULATE EXACT DATES
  const { start: startDate, end: endDate } = getDateRange(range, customStart, customEnd);
  debugLog.dateRange = { start: startDate, end: endDate };

  // ENV VARS
  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
  const fbId = process.env.FACEBOOK_AD_ACCOUNT_ID?.trim();
  
  const gRefresh = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  const gClientId = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const gSecret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  const gDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  let gCustId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, ''); 
  let gManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, ''); 

  debugLog.env = { fb: !!fbToken, google: !!gDevToken };

  // --- GOOGLE TOKEN ---
  let googleAccessToken = null;
  if (gRefresh && gClientId && gSecret) {
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: gClientId, client_secret: gSecret, refresh_token: gRefresh, grant_type: 'refresh_token' }),
      });
      const d = await res.json();
      googleAccessToken = d.access_token;
    } catch (e) { debugLog.google.logs.push(`Auth Error: ${e.message}`); }
  }

  // --- FETCH ---
  const [fbData, googleData] = await Promise.all([
    // FACEBOOK
    (async () => {
      if (!fbToken || !fbId) return null;
      try {
        const timeRangeJSON = JSON.stringify({ since: startDate, until: endDate });
        
        // Using v19.0
        const url = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=account&time_increment=1&time_range=${timeRangeJSON}&fields=spend,action_values,actions&access_token=${fbToken}`;
        const res = await fetch(url);
        const json = await res.json();
        
        if (json.error) { debugLog.facebook.status = json.error.message; return null; }

        const campUrl = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=campaign&time_range=${timeRangeJSON}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${fbToken}`;
        const campRes = await fetch(campUrl);
        const campJson = await campRes.json();

        debugLog.facebook.status = 'Success';
        return { trend: json.data || [], campaigns: campJson.data || [] };
      } catch (e) { debugLog.facebook.status = e.message; return null; }
    })(),

    // GOOGLE
    (async () => {
      if (!googleAccessToken || !gCustId) return null;
      try {
        // USING v19 TO FIX 404
        const baseUrl = `https://googleads.googleapis.com/v19/customers/${gCustId}/googleAds:search`;
        const headers = { 'Authorization': `Bearer ${googleAccessToken}`, 'developer-token': gDevToken, 'Content-Type': 'application/json' };
        if (gManagerId) headers['login-customer-id'] = gManagerId;

        const dateQuery = `segments.date BETWEEN '${startDate}' AND '${endDate}'`;

        const query = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE ${dateQuery} ORDER BY segments.date DESC`;
        const res = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query }) });
        
        // HTML Check
        const cType = res.headers.get("content-type");
        if(cType && cType.includes("html")) {
            debugLog.google.status = "HTML Error (Check v19 compatibility)";
            return null;
        }

        const json = await res.json();
        if (json.error) { debugLog.google.status = JSON.stringify(json.error); return null; }

        const campQuery = `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM campaign WHERE ${dateQuery} AND campaign.status = 'ENABLED'`;
        const campRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: campQuery }) });
        const campJson = await campRes.json();

        debugLog.google.status = 'Success';
        return { trend: json.results || [], campaigns: campJson.results || [] };
      } catch (e) { debugLog.google.status = e.message; return null; }
    })()
  ]);

  // --- MERGE ---
  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  let source = (fbData || googleData) ? 'real' : 'mock';

  if (!fbData && !googleData) source = 'error';
  else {
    if (fbData) {
        fbData.trend.forEach(d => {
            finalTrend.push({
                dateObj: d.date_start,
                name: new Date(d.date_start).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                spend: Number(d.spend),
                revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase'),
                conversions: getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase'),
                facebook: { spend: Number(d.spend), revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase'), conversions: getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase') },
                google: { spend: 0, revenue: 0, conversions: 0 }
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
                    google: { spend: s, revenue: r, conversions: c }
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
    
    finalTrend.sort((a,b) => new Date(a.dateObj) - new Date(b.dateObj));
    finalTrend = finalTrend.map(item => ({
         ...item,
         roas: item.spend ? (item.revenue/item.spend).toFixed(2) : 0,
         facebook: { ...item.facebook, roas: item.facebook.spend ? (item.facebook.revenue/item.facebook.spend).toFixed(2) : 0 },
         google: { ...item.google, roas: item.google.spend ? (item.google.revenue/item.google.spend).toFixed(2) : 0 }
    }));
  }

  return NextResponse.json({
    source, debug: debugLog, trend: finalTrend, campaigns: { facebook: fbCampaigns, google: googleCampaigns }, dateRange: { start: startDate, end: endDate }
  });
}
