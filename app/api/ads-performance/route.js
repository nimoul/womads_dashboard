import { NextResponse } from 'next/server';

// --- HELPER 1: Facebook Data Parser ---
// Finds specific actions (purchases, revenue) inside Facebook's complex arrays
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- HELPER 2: Google OAuth Token Swapper ---
// Swaps your Refresh Token for a temporary Access Token
async function getGoogleAccessToken() {
  const refresh_token = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const client_id = process.env.GOOGLE_ADS_CLIENT_ID;
  const client_secret = process.env.GOOGLE_ADS_CLIENT_SECRET;

  if (!refresh_token || !client_id || !client_secret) {
    console.error("Missing Google Keys");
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
    return data.access_token;
  } catch (e) {
    console.error("Google Token Error", e);
    return null;
  }
}

// --- FACEBOOK FETCH LOGIC ---
async function fetchFacebookData(datePreset) {
  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
  const adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID;
  
  if (!accessToken || !adAccountId) return null;

  try {
    // 1. Trend Data (Account Level)
    const trendUrl = `https://graph.facebook.com/v18.0/act_${adAccountId}/insights?level=account&time_increment=1&date_preset=${datePreset}&fields=spend,action_values,actions&access_token=${accessToken}`;
    const trendRes = await fetch(trendUrl);
    const trendJson = await trendRes.json();

    // 2. Campaign Data
    const campUrl = `https://graph.facebook.com/v18.0/act_${adAccountId}/insights?level=campaign&date_preset=${datePreset}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${accessToken}`;
    const campRes = await fetch(campUrl);
    const campJson = await campRes.json();

    if (trendJson.error) console.error("FB API Error:", trendJson.error.message);

    return { 
      trend: trendJson.data || [], 
      campaigns: campJson.data || [] 
    };
  } catch (error) {
    console.error("FB Network Error", error);
    return null;
  }
}

// --- GOOGLE FETCH LOGIC ---
async function fetchGoogleData(dateRange) {
  const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID; 
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const accessToken = await getGoogleAccessToken();

  if (!customerId || !developerToken || !accessToken) return null;

  // Map "7D", "30D" to Google Date Ranges
  let dateCondition = "segments.date DURING LAST_7_DAYS";
  if (dateRange === 'Today') dateCondition = "segments.date DURING TODAY";
  if (dateRange === '14D') dateCondition = "segments.date DURING LAST_14_DAYS";
  if (dateRange === '30D' || dateRange === 'MTD') dateCondition = "segments.date DURING LAST_30_DAYS";
  if (dateRange === '90D') dateCondition = "segments.date DURING LAST_90_DAYS";

  const baseUrl = `https://googleads.googleapis.com/v16/customers/${customerId}/googleAds:search`;
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };

  try {
    // 1. Trend Query (Grouped by Date)
    const trendQuery = `
      SELECT segments.date, metrics.cost_micros, metrics.conversions_value 
      FROM customer 
      WHERE ${dateCondition} 
      ORDER BY segments.date DESC
    `;
    const trendRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query: trendQuery })
    });
    const trendJson = await trendRes.json();

    // 2. Campaign Query
    const campQuery = `
      SELECT campaign.id, campaign.name, campaign.status, 
             metrics.cost_micros, metrics.clicks, metrics.impressions, 
             metrics.conversions, metrics.conversions_value
      FROM campaign 
      WHERE ${dateCondition} AND campaign.status = 'ENABLED'
    `;
    const campRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query: campQuery })
    });
    const campJson = await campRes.json();

    return { 
      trend: trendJson.results || [], 
      campaigns: campJson.results || [] 
    };
  } catch (e) {
    console.error("Google API Error", e);
    return null;
  }
}

// --- MOCK DATA GENERATOR (Fallback) ---
// Kept just in case API limits are hit or keys fail, so the app doesn't crash
const generateMockData = (daysCount) => {
  const data = [];
  const today = new Date();
  for (let i = daysCount; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(date.getDate() - i);
      const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const fbSpend = Math.floor(Math.random() * 500) + 200;
      const googleSpend = Math.floor(Math.random() * 600) + 300;
      const fbRoas = 2.0 + Math.random() * 1.5;
      const googleRoas = 2.5 + Math.random() * 2;
      data.push({
        name: dateStr,
        spend: fbSpend + googleSpend,
        revenue: Math.floor((fbSpend * fbRoas) + (googleSpend * googleRoas)),
        roas: (((fbSpend * fbRoas) + (googleSpend * googleRoas)) / (fbSpend + googleSpend)).toFixed(2),
        facebook: { spend: fbSpend, revenue: Math.floor(fbSpend * fbRoas), roas: fbRoas.toFixed(2) },
        google: { spend: googleSpend, revenue: Math.floor(googleSpend * googleRoas), roas: googleRoas.toFixed(2) }
      });
  }
  return data;
};
const generateMockCampaigns = (platform) => {
    return [{ id: 'mock-1', name: 'Demo Campaign (Connect Keys to Fix)', status: 'Active', amountSpent: 1000, ctr: 1.2, addToCarts: 50, costPerAddToCart: 20, purchases: 10, costPerResult: 100, purchaseRoas: 2.5, purchaseConversionValue: 2500 }];
};

// --- MAIN API ROUTE ---
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';
  
  // Map Frontend Range to Facebook Presets
  let fbPreset = 'last_7d';
  if (range === 'Today') fbPreset = 'today';
  if (range === '14D') fbPreset = 'last_14d';
  if (range === '30D' || range === 'MTD') fbPreset = 'last_30d';
  if (range === '90D') fbPreset = 'last_90d';

  // Fetch both in parallel
  const [fbData, googleData] = await Promise.all([
    fetchFacebookData(fbPreset),
    fetchGoogleData(range)
  ]);

  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  
  // Use mock if BOTH fail
  let source = (fbData || googleData) ? 'real' : 'mock';

  if (source === 'mock') {
    let days = 7;
    if (range === '30D') days = 30;
    if (range === '90D') days = 90;
    finalTrend = generateMockData(days);
    fbCampaigns = generateMockCampaigns('facebook');
    googleCampaigns = generateMockCampaigns('google');
  } else {
    // --- NORMALIZE FACEBOOK DATA ---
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

        // Add FB to Master Trend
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

    // --- NORMALIZE GOOGLE DATA ---
    if (googleData) {
        // Google returns "micros" (multiply by 1,000,000)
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
                addToCarts: 0, // Not standard in Google Ads API without custom setup
                costPerAddToCart: 0,
                purchases: pur,
                purchaseRoas: spend ? (rev/spend).toFixed(2) : 0,
                costPerResult: pur ? (spend/pur).toFixed(2) : 0,
                purchaseConversionValue: rev
            };
        });

        // Merge Google into Master Trend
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
    
    // Format dates for Chart (e.g. "Feb 2") and sort chronologically
    finalTrend = finalTrend
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .map(item => ({
            name: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            spend: item.totalSpend,
            revenue: item.totalRevenue,
            roas: item.totalSpend ? (item.totalRevenue / item.totalSpend).toFixed(2) : 0,
            facebook: { ...item.facebook, roas: item.facebook.spend ? (item.facebook.revenue/item.facebook.spend).toFixed(2) : 0 },
            google: { ...item.google, roas: item.google.spend ? (item.google.revenue/item.google.spend).toFixed(2) : 0 }
        }));
  }

  return NextResponse.json({
    source,
    trend: finalTrend,
    campaigns: {
      facebook: fbCampaigns,
      google: googleCampaigns
    }
  });
}
