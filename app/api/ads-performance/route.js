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
  debugLog.envCheck.googleClientId = !!client_id;
  debugLog.envCheck.googleSecret = !!client_secret;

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
        debugLog.google.error = `Token Swap Error: ${data.error} - ${data.error_description}`;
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

// --- FACEBOOK FETCH LOGIC ---
async function fetchFacebookData(datePreset) {
  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
  const adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID;
  
  debugLog.facebook.keysPresent = !!(accessToken && adAccountId);
  debugLog.envCheck.fbToken = !!accessToken;
  debugLog.envCheck.fbAccount = !!adAccountId;

  if (!accessToken || !adAccountId) {
    debugLog.facebook.error = "Missing Environment Variables";
    return null;
  }

  try {
    // Note: Using v19.0 to ensure longevity
    const trendUrl = `https://graph.facebook.com/v19.0/act_${adAccountId}/insights?level=account&time_increment=1&date_preset=${datePreset}&fields=spend,action_values,actions&access_token=${accessToken}`;
    const trendRes = await fetch(trendUrl);
    const trendJson = await trendRes.json();

    if (trendJson.error) {
        debugLog.facebook.status = 'API Error';
        debugLog.facebook.error = `FB API Error: ${trendJson.error.message} (Code: ${trendJson.error.code})`;
        return null;
    }

    const campUrl = `https://graph.facebook.com/v19.0/act_${adAccountId}/insights?level=campaign&date_preset=${datePreset}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${accessToken}`;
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

// --- GOOGLE FETCH LOGIC ---
async function fetchGoogleData(dateRange) {
  let customerId = process.env.GOOGLE_ADS_CUSTOMER_ID; 
  debugLog.envCheck.googleCustId = !!customerId;

  if (customerId) {
      // SANITIZATION: Remove dashes if user added them
      customerId = customerId.replace(/-/g, '');
  }

  // 1. Swap Token
  const accessToken = await getGoogleAccessToken();
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  debugLog.envCheck.googleDevToken = !!developerToken;

  if (!customerId || !developerToken || !accessToken) {
    if (!debugLog.google.error) debugLog.google.error = "Missing Customer ID, Dev Token, or Access Token failed";
    return null;
  }

  // Map Dates
  let dateCondition = "segments.date DURING LAST_7_DAYS";
  if (dateRange === 'Today') dateCondition = "segments.date DURING TODAY";
  if (dateRange === '14D') dateCondition = "segments.date DURING LAST_14_DAYS";
  if (dateRange === '30D') dateCondition = "segments.date DURING LAST_30_DAYS";
  if (dateRange === '90D') dateCondition = "segments.date DURING LAST_90_DAYS";

  // UPDATED: Bumped version to v18 to prevent 404 HTML errors
  const baseUrl = `https://googleads.googleapis.com/v18/customers/${customerId}/googleAds:search`;
  
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };

  try {
    debugLog.google.apiCall = 'Attempting';
    
    // 1. Trend Query
    const trendQuery = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value FROM customer WHERE ${dateCondition} ORDER BY segments.date DESC`;
    
    // SAFE FETCH: Handle non-JSON responses (HTML 404s)
    const trendRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: trendQuery }) });
    const trendText = await trendRes.text(); // Get raw text first
    
    let trendJson;
    try {
        trendJson = JSON.parse(trendText);
    } catch (e) {
        // If it fails to parse, it's likely HTML error
        throw new Error(`Invalid JSON response. Likely 404/500 HTML. Raw response snippet: ${trendText.substring(0, 100)}...`);
    }

    if (!trendRes.ok || trendJson.error) {
        debugLog.google.apiCall = 'API Error';
        const errMsg = trendJson.error ? JSON.stringify(trendJson.error) : trendText;
        debugLog.google.error = `Google API Error (${trendRes.status}): ${errMsg}`;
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

// --- MAIN API ROUTE ---
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  
  let fbPreset = 'last_7d';
  if (range === 'Today') fbPreset = 'today';
  if (range === '14D') fbPreset = 'last_14d';
  if (range === '30D' || range === 'MTD') fbPreset = 'last_30d';
  if (range === '90D') fbPreset = 'last_90d';

  // Fetch Parallel
  const [fbData, googleData] = await Promise.all([
    fetchFacebookData(fbPreset),
    fetchGoogleData(range)
  ]);

  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  
  // NORMALIZE FACEBOOK
  if (fbData) {
      const fbTrendMap = fbData.trend.map(d => ({
          date: d.date_start,
          spend: Number(d.spend),
          revenue: getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase')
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
              facebook: { spend: item.spend, revenue: item.revenue },
              google: { spend: 0, revenue: 0 },
              totalSpend: item.spend,
              totalRevenue: item.revenue
          });
      });
  }

  // NORMALIZE GOOGLE
  if (googleData) {
      const googleTrendMap = googleData.trend.map(row => ({
          date: row.segments.date,
          spend: Number(row.metrics.costMicros) / 1000000,
          revenue: Number(row.metrics.conversionsValue)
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
              existing.google = { spend: gItem.spend, revenue: gItem.revenue };
              existing.totalSpend += gItem.spend;
              existing.totalRevenue += gItem.revenue;
          } else {
              finalTrend.push({
                  date: gItem.date,
                  facebook: { spend: 0, revenue: 0 },
                  google: { spend: gItem.spend, revenue: gItem.revenue },
                  totalSpend: gItem.spend,
                  totalRevenue: gItem.revenue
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
