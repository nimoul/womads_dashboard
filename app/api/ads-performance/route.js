import { NextResponse } from 'next/server';

// --- REAL API FETCHING LOGIC ---
async function fetchFacebookData(timeRange) {
  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
  const adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID;
  if (!accessToken || !adAccountId) return null;

  try {
    const url = `https://graph.facebook.com/v18.0/act_${adAccountId}/insights?level=campaign&fields=campaign_name,spend,actions,purchase_roas,website_purchase_roas&date_preset=maximum&access_token=${accessToken}`;
    const res = await fetch(url);
    const data = await res.json();
    return data;
  } catch (error) {
    console.error("FB API Error:", error);
    return null;
  }
}

async function fetchGoogleData(timeRange) {
  // Google Ads requires detailed OAuth setup
  return null;
}

// --- MOCK DATA GENERATOR (Fallback) ---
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
      facebook: {
        spend: fbSpend,
        revenue: Math.floor(fbSpend * fbRoas),
        roas: fbRoas.toFixed(2)
      },
      google: {
        spend: googleSpend,
        revenue: Math.floor(googleSpend * googleRoas),
        roas: googleRoas.toFixed(2)
      }
    });
  }
  return data;
};

// Generates data matching the specific columns in your screenshot
const generateMockCampaigns = (platform) => {
  const campaigns = [
    { name: "Prospecting - Broad - US", status: "Active" },
    { name: "Retargeting - Visitors 7D", status: "Active" },
    { name: "DABA - Best Sellers", status: "Active" },
    { name: "TOF - Interests - Fashion", status: "Paused" },
    { name: "BOF - Abandoned Cart", status: "Active" },
    { name: "Advantage+ Shopping", status: "Active" }
  ];

  return campaigns.map((camp, idx) => {
    const spend = Math.floor(Math.random() * 5000) + 1000;
    const impressions = Math.floor(spend * (Math.random() * 20 + 20));
    const clicks = Math.floor(impressions * (Math.random() * 0.02 + 0.01));
    const addToCarts = Math.floor(clicks * 0.15); // Adds to cart
    const purchases = Math.floor(addToCarts * 0.3); // Purchases
    
    // Revenue (Purchase conversion value)
    const revenue = Math.floor(purchases * (Math.random() * 50 + 50)); 

    return {
      id: `${platform}-${idx}`,
      name: camp.name,
      status: camp.status,
      // 1. Amount spent
      amountSpent: spend,
      // 2. CTR (link click-through)
      ctr: ((clicks / impressions) * 100).toFixed(2),
      // 3. Adds to cart
      addToCarts: addToCarts,
      // 4. Cost per add to cart
      costPerAddToCart: addToCarts > 0 ? (spend / addToCarts).toFixed(2) : "0.00",
      // 5. Purchases
      purchases: purchases,
      // 6. Purchase ROAS
      purchaseRoas: spend > 0 ? (revenue / spend).toFixed(2) : "0.00",
      // 7. Cost per result (Assuming Result = Purchase here)
      costPerResult: purchases > 0 ? (spend / purchases).toFixed(2) : "0.00",
      // 8. Purchase conversion value
      purchaseConversionValue: revenue
    };
  });
};

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const timeRange = searchParams.get('range') || '7D';
  
  let days = 7;
  if (timeRange === 'Today') days = 0;
  if (timeRange === '14D') days = 14;
  if (timeRange === '30D' || timeRange === 'MTD') days = 30;
  if (timeRange === '90D') days = 90;
  if (timeRange === '365D' || timeRange === 'YTD') days = 180;
  if (timeRange === 'Lifetime') days = 365;

  // Try real API, fallback to mock
  const fbData = await fetchFacebookData(timeRange);
  const googleData = await fetchGoogleData(timeRange);

  let responseData;

  if (!fbData && !googleData) {
    responseData = {
      source: 'mock',
      trend: generateMockData(days),
      campaigns: {
        facebook: generateMockCampaigns('fb'),
        google: generateMockCampaigns('google')
      }
    };
  } else {
    responseData = { source: 'real', trend: [], campaigns: {} }; 
  }

  return NextResponse.json(responseData);
}
