// 1. FORCE DYNAMIC IS MANDATORY
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';

// --- HELPERS ---
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

export async function GET(request) {
  // INITIALIZE DEBUG LOG
  const debugLog = {
    timestamp: new Date().toISOString(),
    facebook: { status: 'Not Attempted', logs: [] },
    google: { status: 'Not Attempted', logs: [] },
    env: {}
  };

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') || '7D';

  // 1. CHECK ENV VARS
  const fbToken = process.env.FACEBOOK_ACCESS_TOKEN;
  const fbId = process.env.FACEBOOK_AD_ACCOUNT_ID;
  
  // Google Keys - Trim whitespace to be safe
  const gRefresh = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  const gClientId = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const gSecret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  const gDevToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  let gCustId = process.env.GOOGLE_ADS_CUSTOMER_ID?.toString().replace(/\D/g, ''); // Remove dashes
  let gManagerId = process.env.GOOGLE_ADS_MANAGER_ID?.toString().replace(/\D/g, ''); // Remove dashes

  debugLog.env = {
    hasFbToken: !!fbToken,
    hasFbId: !!fbId,
    hasGRefresh: !!gRefresh,
    hasGClientId: !!gClientId,
    hasGSecret: !!gSecret,
    hasGDevToken: !!gDevToken,
    googleCustId: gCustId || 'MISSING',
    googleManagerId: gManagerId || 'NONE'
  };

  // --- GOOGLE TOKEN SWAP ---
  let googleAccessToken = null;
  if (gRefresh && gClientId && gSecret) {
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: gClientId,
          client_secret: gSecret,
          refresh_token: gRefresh,
          grant_type: 'refresh_token',
        }),
      });
      const tokenData = await tokenRes.json();
      if (tokenData.access_token) {
        googleAccessToken = tokenData.access_token;
        debugLog.google.logs.push("OAuth Token Swap Success");
      } else {
        debugLog.google.logs.push(`OAuth Failed: ${JSON.stringify(tokenData)}`);
      }
    } catch (e) {
      debugLog.google.logs.push(`OAuth Net Error: ${e.message}`);
    }
  }

  // --- DATA FETCHING ---
  const [fbData, googleData] = await Promise.all([
    // FACEBOOK
    (async () => {
      if (!fbToken || !fbId) return null;
      try {
        let datePreset = 'last_7d';
        if (range === 'Today') datePreset = 'today';
        if (range === '14D') datePreset = 'last_14d';
        if (range === '30D') datePreset = 'last_30d';
        if (range === '90D') datePreset = 'last_90d';
        if (range === 'Lifetime') datePreset = 'maximum';

        const url = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=account&time_increment=1&date_preset=${datePreset}&fields=spend,action_values,actions&access_token=${fbToken}`;
        const res = await fetch(url);
        const json = await res.json();
        
        if (json.error) {
          debugLog.facebook.status = 'Error';
          debugLog.facebook.logs.push(json.error.message);
          return null;
        }
        
        // Campaigns
        const campUrl = `https://graph.facebook.com/v19.0/act_${fbId}/insights?level=campaign&date_preset=${datePreset}&fields=campaign_name,spend,inline_link_clicks,impressions,actions,action_values&access_token=${fbToken}`;
        const campRes = await fetch(campUrl);
        const campJson = await campRes.json();

        debugLog.facebook.status = 'Success';
        return { trend: json.data || [], campaigns: campJson.data || [] };
      } catch (e) {
        debugLog.facebook.status = 'Net Error';
        debugLog.facebook.logs.push(e.message);
        return null;
      }
    })(),

    // GOOGLE
    (async () => {
      if (!googleAccessToken || !gCustId || !gDevToken) {
        debugLog.google.logs.push("Skipping: Missing Token, Cust ID or Dev Token");
        return null;
      }

      try {
        // v17 is the current LTS. 
        const baseUrl = `https://googleads.googleapis.com/v17/customers/${gCustId}/googleAds:search`;
        debugLog.google.targetUrl = baseUrl; // Log the exact URL for debugging

        const headers = {
          'Authorization': `Bearer ${googleAccessToken}`,
          'developer-token': gDevToken,
          'Content-Type': 'application/json'
        };
        
        // Add Manager ID header if it exists
        if (gManagerId) {
          headers['login-customer-id'] = gManagerId;
          debugLog.google.logs.push(`Using Manager ID: ${gManagerId}`);
        }

        let dateQuery = "segments.date DURING LAST_7_DAYS";
        if (range === 'Today') dateQuery = "segments.date DURING TODAY";
        if (range === '14D') dateQuery = "segments.date DURING LAST_14_DAYS";
        if (range === '30D') dateQuery = "segments.date DURING LAST_30_DAYS";
        if (range === '90D') dateQuery = "segments.date DURING LAST_90_DAYS";

        const query = `SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE ${dateQuery} ORDER BY segments.date DESC`;
        
        const res = await fetch(baseUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ query })
        });

        // HTML/404 Check
        const contentType = res.headers.get("content-type");
        if (contentType && contentType.includes("html")) {
           const text = await res.text();
           debugLog.google.status = `HTML Error (${res.status})`;
           debugLog.google.logs.push(`Server returned HTML. Check permissions or ID. Preview: ${text.substring(0, 200)}`);
           return null;
        }

        const json = await res.json();
        
        if (json.error) {
          debugLog.google.status = 'API Error';
          debugLog.google.logs.push(JSON.stringify(json.error));
          return null;
        }

        // Campaigns
        const campQuery = `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM campaign WHERE ${dateQuery} AND campaign.status = 'ENABLED'`;
        const campRes = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify({ query: campQuery }) });
        const campJson = await campRes.json();

        debugLog.google.status = 'Success';
        return { trend: json.results || [], campaigns: campJson.results || [] };

      } catch (e) {
        debugLog.google.status = 'Crash';
        debugLog.google.logs.push(e.message);
        return null;
      }
    })()
  ]);

  // --- MERGE LOGIC ---
  let finalTrend = [];
  let fbCampaigns = [];
  let googleCampaigns = [];
  let source = (fbData || googleData) ? 'real' : 'mock';

  // If both failed, generate mock data to keep UI alive (with warning)
  if (!fbData && !googleData) {
     // Generate fallback data
     const today = new Date();
     for(let i=7; i>=0; i--) {
        const d = new Date(today); d.setDate(d.getDate()-i);
        finalTrend.push({
            name: d.toLocaleDateString('en-US', {month:'short', day:'numeric'}),
            spend: 0, revenue: 0, conversions: 0, roas: 0,
            facebook: {spend:0, revenue:0, roas:0},
            google: {spend:0, revenue:0, roas:0}
        });
     }
  } else {
     // Process Facebook
     if (fbData) {
        fbData.trend.forEach(d => {
            const s = Number(d.spend);
            const r = getActionValue(d.action_values, 'offsite_conversion.fb_pixel_purchase');
            const c = getActionValue(d.actions, 'offsite_conversion.fb_pixel_purchase');
            
            finalTrend.push({
                dateObj: d.date_start,
                name: new Date(d.date_start).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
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
            costPerAddToCart: 0, 
            purchases: getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase'),
            purchaseRoas: Number(c.spend) ? (getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')/c.spend).toFixed(2) : 0,
            costPerResult: 0,
            purchaseConversionValue: getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase')
        }));
     }

     // Process Google
     if (googleData) {
        googleData.trend.forEach(row => {
            const dateKey = row.segments.date;
            const s = Number(row.metrics.costMicros)/1000000;
            const r = Number(row.metrics.conversionsValue);
            const c = Number(row.metrics.conversions);
            
            const existing = finalTrend.find(f => f.dateObj === dateKey);
            if (existing) {
                existing.google = { spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0 };
                existing.spend += s;
                existing.revenue += r;
                existing.conversions += c;
            } else {
                finalTrend.push({
                    dateObj: dateKey,
                    name: new Date(dateKey).toLocaleDateString('en-US', {month:'short', day:'numeric'}),
                    spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0,
                    facebook: { spend: 0, revenue: 0, conversions: 0, roas: 0 },
                    google: { spend: s, revenue: r, conversions: c, roas: s ? (r/s).toFixed(2) : 0 }
                });
            }
        });

        googleCampaigns = googleData.campaigns.map(row => ({
            id: row.campaign.id, name: row.campaign.name, status: row.campaign.status,
            amountSpent: Number(row.metrics.costMicros)/1000000,
            ctr: row.metrics.impressions ? ((row.metrics.clicks/row.metrics.impressions)*100).toFixed(2) : 0,
            addToCarts: 0,
            costPerAddToCart: 0,
            purchases: Number(row.metrics.conversions),
            purchaseRoas: Number(row.metrics.costMicros) ? (Number(row.metrics.conversionsValue)/(Number(row.metrics.costMicros)/1000000)).toFixed(2) : 0,
            costPerResult: 0,
            purchaseConversionValue: Number(row.metrics.conversionsValue)
        }));
     }
     
     finalTrend.sort((a,b) => new Date(a.dateObj) - new Date(b.dateObj));
  }

  return NextResponse.json({
    source,
    debug: debugLog,
    trend: finalTrend,
    campaigns: { facebook: fbCampaigns, google: googleCampaigns }
  });
}
