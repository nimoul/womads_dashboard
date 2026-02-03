// 1. FORCE DYNAMIC - MUST BE AT THE VERY TOP
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';

// --- DEBUG LOGGER ---
const debugLog = {
  facebook: { keysPresent: false, status: 'Not Attempted', error: null },
  google: { keysPresent: false, tokenSwap: 'Not Attempted', apiCall: 'Not Attempted', error: null },
  envCheck: {}
};

// --- HELPER 1: Facebook Data Parser ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- HELPER 2: Google OAuth Token Swapper ---
async function getGoogleAccessToken() {
  const refresh_token = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const client_id = process.env.GOOGLE_ADS_CLIENT_ID;
  const client_secret = process.env.GOOGLE_ADS_CLIENT_SECRET;

  debugLog.envCheck.googleRefresh = !!refresh_token;

  if (!refresh_token || !client_id || !client_secret) {
    debugLog.google.error = "Missing OAuth Keys (Refresh Token, Client ID, or Secret)";
    return null;
  }

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id,
        client_secret,
        refresh_token,
        grant_type: 'refresh_token',
      }),
    });
    const data = await res.json();
    
    if (data.error) {
        debugLog.google.tokenSwap = 'Failed';
        debugLog.google.error = `Token Swap Error: ${JSON.stringify(data)}`;
        return null;
    }

    debugLog.google.tokenSwap = 'Success';
    return data.access_token;
  } catch (e) {
    debugLog.google.tokenSwap = 'Network Error';
    debugLog.google.error = e.message;
    return null;
  }
}

// --- FACEBOOK FETCH ---
async function fetchFacebookData(datePreset) {
  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
  const adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID;
  
  debugLog.envCheck.fbToken = !!accessToken;
  debugLog.envCheck.fbAccount = !!adAccountId;

  if (!accessToken || !adAccountId) {
    debugLog.facebook.error = "Missing Env Vars (FB Token or Account ID)";
    return null;
  }

  try {
    const trendUrl = `https://graph.facebook.com/v17.0/act_${adAccountId}/insights?level=account&time_increment=1&date_preset=${datePreset}&fields=spend,action_values,actions&access_token=${accessToken}`;
    const trendRes = await fetch(trendUrl);
    const trendJson = await trendRes.json();

    if (trendJson.error) {
        debugLog.facebook.status = 'API Error';
        debugLog.facebook.error = `FB Error: ${trendJson.error.message}`;
        return null;
    }

    const campUrl = `https://graph.facebook.com/v17.0/act_${adAccountId}/insights?level=campaign&date_preset=${datePreset}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${accessToken}`;
    const campRes = await fetch(campUrl);
    const campJson = await campRes.json();

    debugLog.facebook.status = 'Success';
    return { trend: trendJson.data || [], campaigns: campJson.data || [] };
  } catch (error) {
    debugLog.facebook.status = 'Network Fail';
    debugLog.facebook.error = error.message;
    return null;
  }
}

// --- GOOGLE FETCH ---
async function fetchGoogleData(dateRange) {
  let customerId = process.env.GOOGLE_ADS_CUSTOMER_ID; 
  let managerId = process.env.GOOGLE_ADS_MANAGER_ID; // NEW: Manager ID Bridge

  debugLog.envCheck.googleCustId = !!customerId;
  debugLog.envCheck.googleManagerId = !!managerId;

  if (customerId) customerId = customerId.toString().replace(/\D/g, '');
  if (managerId) managerId = managerId.toString().replace(/\D/g, '');

  const accessToken = await getGoogleAccessToken();
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;

  if (!customerId || !developerToken || !accessToken) return null;

  let dateCondition = "segments.date DURING LAST_7_DAYS";
  if (dateRange === 'Today') dateCondition = "segments.date DURING TODAY";
  if (dateRange === '14D') dateCondition = "segments.date DURING LAST_14_DAYS";
  if (dateRange === '30D' || dateRange === 'MTD') dateCondition = "segments.date DURING LAST_30_DAYS";
  if (dateRange === '90D') dateCondition = "segments.date DURING LAST_90_DAYS";
  if (dateRange === 'Lifetime') dateCondition = "segments.date >= '20200101'";

  // Using v17 (Stable)
  const baseUrl = `https://googleads.googleapis.com/v17/customers/${customerId}/googleAds:search`;
  
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };

  // CRITICAL FIX: Add login-customer-id if manager ID is present
  if (managerId) {
    headers['login-customer-id'] = managerId;
  }

  try {
    debugLog.google.apiCall = 'Attempting';
    
    // 1. Trend Query
    const trendQuery = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE ${dateCondition} ORDER BY segments.date DESC`;
    
    const trendRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: trendQuery }) });
    
    // Check for HTML/404
    const contentType = trendRes.headers.get("content-type");
    if (contentType && contentType.includes("text/html")) {
        const text = await trendRes.text();
        throw new Error(`Google API 404/500 HTML. Target: ${customerId}. Manager: ${managerId || 'None'}. Response: ${text.substring(0, 200)}...`);
    }

    const trendJson = await trendRes.json();
    if (trendJson.error) {
        debugLog.google.apiCall = 'API Error';
        debugLog.google.error = JSON.stringify(trendJson.error);
        return null;
    }

    // 2. Campaign Query
    const campQuery = `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM campaign WHERE ${dateCondition} AND campaign.status = 'ENABLED'`;
    const campRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: campQuery }) });
    const campJson = await campRes.json();

    debugLog.google.apiCall = 'Success';
    return { trend: trendJson.results || [], campaigns: campJson.results || [] };
  } catch (e) {
    debugLog.google.apiCall = 'Network Fail';
    debugLog.google.error = e.message;
    return null;
  }
}

// --- MAIN HANDLER ---
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  
  let fbPreset = 'last_7d';
  if (range === 'Today') fbPreset = 'today';
  if (range === '14D') fbPreset = 'last_14d';
  if (range === '30D' || range === 'MTD') fbPreset = 'last_30d';
  if (range === '90D') fbPreset = 'last_90d';
  if (range === 'Lifetime') fbPreset = 'maximum';

  const [fbData, googleData] = await Promise.all([
    fetchFacebookData(fbPreset),
    fetchGoogleData(range)
  ]);

  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  
  // 1. PROCESS FACEBOOK
  if (fbData) {
      const fbTrendMap = fbData.trend.map(d => ({
          date: d.date_start,
          spend: Number(d.spend),
          revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase'),
          conversions: getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase')
      }));

      fbCampaigns = fbData.campaigns.map(c => {
          const spend = Number(c.spend);
          const rev = getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase');
          const pur = getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase');
          const atc = getActionValue(c.actions, 'offsite_conversion.fb_pixel_add_to_cart');
          const clicks = Number(c.inline_link_clicks);
          const imps = Number(c.impressions);
          return {
              id: c.id,
              name: c.campaign_name,
              status: 'Active',
              amountSpent: spend,
              ctr: imps ? ((clicks/imps)*100).toFixed(2) : 0,
              addToCarts: atc,
              costPerAddToCart: atc ? (spend/atc).toFixed(2) : 0,
              purchases: pur,
              purchaseRoas: spend ? (rev/spend).toFixed(2) : 0,
              costPerResult: pur ? (spend/pur).toFixed(2) : 0,
              purchaseConversionValue: rev
          };
      });

      fbTrendMap.forEach(item => {
          finalTrend.push({
              date: item.date,
              facebook: { spend: item.spend, revenue: item.revenue, conversions: item.conversions },
              google: { spend: 0, revenue: 0, conversions: 0 },
              totalSpend: item.spend,
              totalRevenue: item.revenue,
              totalConversions: item.conversions
          });
      });
  }

  // 2. PROCESS GOOGLE
  if (googleData) {
      const googleTrendMap = googleData.trend.map(row => ({
          date: row.segments.date,
          spend: Number(row.metrics.costMicros) / 1000000,
          revenue: Number(row.metrics.conversionsValue),
          conversions: Number(row.metrics.conversions)
      }));

      googleCampaigns = googleData.campaigns.map(row => {
          const spend = Number(row.metrics.costMicros) / 1000000;
          const rev = Number(row.metrics.conversionsValue);
          const pur = Number(row.metrics.conversions);
          const clicks = Number(row.metrics.clicks);
          const imps = Number(row.metrics.impressions);
          return {
              id: row.campaign.id,
              name: row.campaign.name,
              status: row.campaign.status,
              amountSpent: spend,
              ctr: imps ? ((clicks/imps)*100).toFixed(2) : 0,
              addToCarts: 0, 
              costPerAddToCart: 0,
              purchases: pur,
              purchaseRoas: spend ? (rev/spend).toFixed(2) : 0,
              costPerResult: pur ? (spend/pur).toFixed(2) : 0,
              purchaseConversionValue: rev
          };
      });

      googleTrendMap.forEach(gItem => {
          const existing = finalTrend.find(f => f.date === gItem.date);
          if (existing) {
              existing.google = { spend: gItem.spend, revenue: gItem.revenue, conversions: gItem.conversions };
              existing.totalSpend += gItem.spend;
              existing.totalRevenue += gItem.revenue;
              existing.totalConversions += gItem.conversions;
          } else {
              finalTrend.push({
                  date: gItem.date,
                  facebook: { spend: 0, revenue: 0, conversions: 0 },
                  google: { spend: gItem.spend, revenue: gItem.revenue, conversions: gItem.conversions },
                  totalSpend: gItem.spend,
                  totalRevenue: gItem.revenue,
                  totalConversions: gItem.conversions
              });
          }
      });
  }
  
  const formattedTrend = finalTrend
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .map(item => ({
          name: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          spend: item.totalSpend,
          revenue: item.totalRevenue,
          conversions: item.totalConversions,
          roas: item.totalSpend ? (item.totalRevenue / item.totalSpend).toFixed(2) : 0,
          facebook: { ...item.facebook, roas: item.facebook.spend ? (item.facebook.revenue/item.facebook.spend).toFixed(2) : 0 },
          google: { ...item.google, roas: item.google.spend ? (item.google.revenue/item.google.spend).toFixed(2) : 0 }
      }));

  return NextResponse.json({
    source: (fbData || googleData) ? 'real' : 'mock',
    debug: debugLog, 
    trend: formattedTrend,
    campaigns: { facebook: fbCampaigns, google: googleCampaigns }
  });
}
