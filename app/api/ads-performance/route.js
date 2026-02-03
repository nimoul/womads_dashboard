import { NextResponse } from 'next/server';

// 1. FORCE DYNAMIC (Essential for Vercel)
export const dynamic = 'force-dynamic';

// --- HELPERS ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// --- MAIN HANDLER ---
export async function GET(request) {
  // 2. DEFINE DEBUG LOG INSIDE THE REQUEST (Fixes "Missing" bug)
  const debugLog = {
    facebook: { status: 'Not Attempted', error: null },
    google: { status: 'Not Attempted', tokenSwap: 'Not Attempted', error: null },
    envCheck: {}
  };

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';

  // --- GOOGLE TOKEN SWAP ---
  const googleRefresh = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  const googleClientId = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const googleSecret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  const googleDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  const googleCustomerId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, '');
  const googleManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, '');

  debugLog.envCheck.googleRefresh = !!googleRefresh;
  debugLog.envCheck.googleClientId = !!googleClientId;
  debugLog.envCheck.googleDevToken = !!googleDevToken;
  debugLog.envCheck.googleCustId = !!googleCustomerId;

  let googleAccessToken = null;

  if (googleRefresh && googleClientId && googleSecret) {
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: googleClientId,
          client_secret: googleSecret,
          refresh_token: googleRefresh,
          grant_type: 'refresh_token',
        }),
      });
      const data = await res.json();
      if (data.error) {
        debugLog.google.tokenSwap = `Failed: ${JSON.stringify(data)}`;
      } else {
        debugLog.google.tokenSwap = 'Success';
        googleAccessToken = data.access_token;
      }
    } catch (e) {
      debugLog.google.tokenSwap = `Net Error: ${e.message}`;
    }
  } else {
    debugLog.google.tokenSwap = 'Skipped (Missing Keys)';
  }

  // --- PARALLEL FETCHING ---
  const [fbData, googleData] = await Promise.all([
    // 1. FACEBOOK FETCH
    (async () => {
        const accessToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
        const adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID?.trim();
        debugLog.envCheck.fbToken = !!accessToken;
        
        if (!accessToken || !adAccountId) return null;

        let datePreset = 'last_7d';
        if (range === 'Today') datePreset = 'today';
        if (range === '14D') datePreset = 'last_14d';
        if (range === '30D' || range === 'MTD') datePreset = 'last_30d';
        if (range === '90D') datePreset = 'last_90d';
        if (range === 'Lifetime') datePreset = 'maximum';

        try {
            const trendRes = await fetch(`https://graph.facebook.com/v17.0/act_${adAccountId}/insights?level=account&time_increment=1&date_preset=${datePreset}&fields=spend,action_values,actions&access_token=${accessToken}`);
            const trendJson = await trendRes.json();
            
            if (trendJson.error) {
                debugLog.facebook.status = `Error: ${trendJson.error.message}`;
                return null;
            }

            const campRes = await fetch(`https://graph.facebook.com/v17.0/act_${adAccountId}/insights?level=campaign&date_preset=${datePreset}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${accessToken}`);
            const campJson = await campRes.json();

            debugLog.facebook.status = 'Success';
            return { trend: trendJson.data || [], campaigns: campJson.data || [] };
        } catch (e) {
            debugLog.facebook.status = `Net Error: ${e.message}`;
            return null;
        }
    })(),

    // 2. GOOGLE FETCH
    (async () => {
        if (!googleAccessToken || !googleCustomerId || !googleDevToken) {
            debugLog.google.status = 'Skipped (No Token/ID)';
            return null;
        }

        let dateCondition = "segments.date DURING LAST_7_DAYS";
        if (range === 'Today') dateCondition = "segments.date DURING TODAY";
        if (range === '14D') dateCondition = "segments.date DURING LAST_14_DAYS";
        if (range === '30D' || range === 'MTD') dateCondition = "segments.date DURING LAST_30_DAYS";
        if (range === '90D') dateCondition = "segments.date DURING LAST_90_DAYS";
        
        // Using v16 (Stable)
        const baseUrl = `https://googleads.googleapis.com/v16/customers/${googleCustomerId}/googleAds:search`;
        const headers = {
            'Authorization': `Bearer ${googleAccessToken}`,
            'developer-token': googleDevToken,
            'Content-Type': 'application/json'
        };
        // BRIDGE HEADER: Critical for Manager Accounts
        if (googleManagerId) headers['login-customer-id'] = googleManagerId;

        try {
            const trendQuery = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE ${dateCondition} ORDER BY segments.date DESC`;
            const trendRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: trendQuery }) });
            
            // Catch HTML 404s
            const contentType = trendRes.headers.get("content-type");
            if (contentType && contentType.includes("html")) {
                const text = await trendRes.text();
                debugLog.google.status = `API 404/500 HTML Error`;
                debugLog.google.error = `Bad Endpoint or Permissions. Resp: ${text.substring(0, 150)}`;
                return null;
            }

            const trendJson = await trendRes.json();
            if (trendJson.error) {
                debugLog.google.status = 'API Error';
                debugLog.google.error = JSON.stringify(trendJson.error);
                return null;
            }

            const campQuery = `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM campaign WHERE ${dateCondition} AND campaign.status = 'ENABLED'`;
            const campRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: campQuery }) });
            const campJson = await campRes.json();

            debugLog.google.status = 'Success';
            return { trend: trendJson.results || [], campaigns: campJson.results || [] };
        } catch (e) {
            debugLog.google.status = 'Net Error';
            debugLog.google.error = e.message;
            return null;
        }
    })()
  ]);

  // --- MERGE DATA ---
  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  let source = (fbData || googleData) ? 'real' : 'mock';

  // Helper to add mock data if everything fails (so dashboard isn't blank)
  if (source === 'mock') {
      const daysMap = { 'Today': 1, '7D': 7, '14D': 14, '30D': 30, '90D': 90 };
      const days = daysMap[range] || 7;
      const today = new Date();
      for (let i = days; i >= 0; i--) {
          const d = new Date(today); d.setDate(d.getDate() - i);
          const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          const fbS = Math.floor(Math.random()*500);
          finalTrend.push({
              name: dateStr, spend: fbS, revenue: fbS*2, conversions: Math.floor(fbS/50), roas: 2.0,
              facebook: { spend: fbS, revenue: fbS*2, roas: 2.0 },
              google: { spend: 0, revenue: 0, roas: 0 }
          });
      }
  } else {
      // 1. Facebook
      if (fbData) {
          fbData.trend.forEach(d => {
              const dateKey = d.date_start; // YYYY-MM-DD
              const s = Number(d.spend);
              const r = getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase');
              const c = getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase');
              
              finalTrend.push({
                  dateObj: dateKey, // Store raw for sorting
                  name: new Date(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                  spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0,
                  facebook: { spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0 },
                  google: { spend: 0, revenue: 0, conversions: 0, roas: 0 }
              });
          });
          
          fbCampaigns = fbData.campaigns.map(c => ({
              id: c.id, name: c.campaign_name, status: 'Active',
              amountSpent: Number(c.spend),
              ctr: c.impressions ? ((c.inline_link_clicks/c.impressions)*100).toFixed(2) : 0,
              addToCarts: getActionValue(c.actions, 'offsite_conversion.fb_pixel_add_to_cart'),
              costPerAddToCart: 0, // Simplified
              purchases: getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase'),
              purchaseRoas: Number(c.spend) ? (getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')/c.spend).toFixed(2) : 0,
              costPerResult: 0,
              purchaseConversionValue: getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')
          }));
      }

      // 2. Google
      if (googleData) {
          googleData.trend.forEach(row => {
              const dateKey = row.segments.date;
              const s = Number(row.metrics.costMicros) / 1000000;
              const r = Number(row.metrics.conversionsValue);
              const c = Number(row.metrics.conversions);

              // Check if date exists in finalTrend (from FB)
              const existing = finalTrend.find(f => f.dateObj === dateKey);
              if (existing) {
                  existing.google = { spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0 };
                  existing.spend += s;
                  existing.revenue += r;
                  existing.conversions += c;
              } else {
                  finalTrend.push({
                      dateObj: dateKey,
                      name: new Date(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                      spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0,
                      facebook: { spend: 0, revenue: 0, conversions: 0, roas: 0 },
                      google: { spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0 }
                  });
              }
          });

          googleCampaigns = googleData.campaigns.map(row => ({
              id: row.campaign.id, name: row.campaign.name, status: row.campaign.status,
              amountSpent: Number(row.metrics.costMicros) / 1000000,
              ctr: row.metrics.impressions ? ((row.metrics.clicks/row.metrics.impressions)*100).toFixed(2) : 0,
              addToCarts: 0,
              costPerAddToCart: 0,
              purchases: Number(row.metrics.conversions),
              purchaseRoas: Number(row.metrics.costMicros) ? (Number(row.metrics.conversionsValue)/(Number(row.metrics.costMicros)/1000000)).toFixed(2) : 0,
              costPerResult: 0,
              purchaseConversionValue: Number(row.metrics.conversionsValue)
          }));
      }
      
      // Sort Chronologically
      finalTrend.sort((a, b) => new Date(a.dateObj) - new Date(b.dateObj));
  }

  return NextResponse.json({
    source,
    debug: debugLog,
    trend: finalTrend,
    campaigns: { facebook: fbCampaigns, google: googleCampaigns }
  });
}
