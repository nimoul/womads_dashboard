# Womads Dashboard - Complete Technical Documentation

> This document provides a full technical blueprint of the Womads Marketing Dashboard. It covers every API connection, payload, data schema, response format, and implementation detail needed to replicate the system from scratch. It also explains the Shopify data card filtering logic and the multi-channel attribution system.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Google Ads API - Complete Implementation](#2-google-ads-api---complete-implementation)
3. [Shopify Data Card - Order Filtering & Display Logic](#3-shopify-data-card---order-filtering--display-logic)
4. [Attribution System - How Each Channel Is Tracked](#4-attribution-system---how-each-channel-is-tracked)
5. [Attribution Reality Check - Matched vs Claimed](#5-attribution-reality-check---matched-vs-claimed)
6. [Facebook Ads API Reference](#6-facebook-ads-api-reference)
7. [Pinterest Ads API Reference](#7-pinterest-ads-api-reference)
8. [Klaviyo API Reference](#8-klaviyo-api-reference)
9. [Environment Variables](#9-environment-variables)
10. [API Response Schema](#10-api-response-schema)

---

## 1. Architecture Overview

### System Design

The dashboard is a single Next.js application with one API route (`/api/ads-performance`) that acts as a backend aggregator. The frontend calls this route, which in turn fans out to 5+ external APIs in parallel, normalizes the data, and returns a unified JSON response.

```
[Browser / page.js]
       |
       | GET /api/ads-performance?range=7D
       v
[route.js - API Route Handler]
       |
       |--- Promise.all([...])
       |       |
       |       |-- Facebook Graph API (v19.0)
       |       |-- Google Ads API (v19)
       |       |-- Pinterest API (v5)
       |       |-- Klaviyo API (revision 2024-02-15)
       |       |-- Shopify REST Admin API (2024-01)
       |       |-- Shopify GraphQL Admin API (2024-07)
       |
       v
[Normalized JSON Response] --> [Frontend renders cards, charts, tables]
```

### Authentication Flow

1. User submits credentials to `POST /api/login`
2. Server validates against `DASHBOARD_USER` and `DASHBOARD_PASSWORD` env vars
3. On success, returns a Base64 Bearer token: `Buffer.from('user:pass').toString('base64')`
4. Frontend stores token in `localStorage` with a 24-hour TTL
5. All subsequent API calls include `Authorization: Bearer <token>` header
6. The API route validates this token on every request

### Date Range System

All date calculations are anchored to the current date in **EST (America/New_York)** timezone. The system supports these ranges:

| Range     | Start Date                   | End Date                |
|-----------|------------------------------|-------------------------|
| Today     | Today                        | Today                   |
| Yesterday | Today - 1                    | Today - 1               |
| 7D        | Today - 7                    | Yesterday               |
| 14D       | Today - 14                   | Yesterday               |
| 30D       | Today - 30                   | Yesterday               |
| 90D       | Today - 90                   | Yesterday               |
| MTD       | 1st of current month         | Yesterday               |
| YTD       | Jan 1st of current year      | Yesterday               |
| Lifetime  | 2020-01-01                   | Yesterday               |
| Custom    | User-specified start         | User-specified end      |

**Important:** For ranges other than "Today" and "Yesterday", the end date is always **yesterday** (not today), ensuring only complete days are reported.

---

## 2. Google Ads API - Complete Implementation

### API Version

```
Google Ads API v19
Base URL: https://googleads.googleapis.com/v19/customers/{CUSTOMER_ID}/googleAds:search
```

### Required Environment Variables

| Variable                       | Description                              | Format                   |
|-------------------------------|------------------------------------------|--------------------------|
| `GOOGLE_ADS_CUSTOMER_ID`      | The Google Ads account ID                | `1234567890` (digits only, dashes stripped) |
| `GOOGLE_ADS_DEVELOPER_TOKEN`  | Developer token from Google Ads console  | String                   |
| `GOOGLE_ADS_CLIENT_ID`        | OAuth2 client ID                         | String                   |
| `GOOGLE_ADS_CLIENT_SECRET`    | OAuth2 client secret                     | String                   |
| `GOOGLE_ADS_REFRESH_TOKEN`    | OAuth2 refresh token                     | String                   |
| `GOOGLE_ADS_MANAGER_ID`       | (Optional) MCC Manager account ID        | `1234567890` (digits only) |

### Step 1: OAuth2 Token Refresh

Before every API call, the system refreshes the access token:

```
POST https://oauth2.googleapis.com/token
Content-Type: application/x-www-form-urlencoded

Body (URL-encoded):
  client_id=<GOOGLE_ADS_CLIENT_ID>
  client_secret=<GOOGLE_ADS_CLIENT_SECRET>
  refresh_token=<GOOGLE_ADS_REFRESH_TOKEN>
  grant_type=refresh_token
```

**Response:**
```json
{
  "access_token": "ya29.a0AfB_...",
  "expires_in": 3599,
  "scope": "https://www.googleapis.com/auth/adwords",
  "token_type": "Bearer"
}
```

**Implementation:**
```javascript
async function getGoogleAccessToken() {
  const refresh_token = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  const client_id = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const client_secret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  if (!refresh_token || !client_id || !client_secret) return null;
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id,
        client_secret,
        refresh_token,
        grant_type: 'refresh_token'
      }),
    });
    const data = await res.json();
    return data.access_token;
  } catch (e) { return null; }
}
```

### Step 2: Request Headers

```javascript
const headers = {
  'Authorization': `Bearer ${accessToken}`,
  'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN,
  'Content-Type': 'application/json'
};

// If using a Manager (MCC) account:
if (GOOGLE_ADS_MANAGER_ID) {
  headers['login-customer-id'] = GOOGLE_ADS_MANAGER_ID;
}
```

**Note on `login-customer-id`:** If the Google Ads account is managed under an MCC (My Client Center) account, you MUST include the `login-customer-id` header set to the Manager account ID. Without this, you will get a `NOT_ADS_USER` or authentication error.

### Step 3: GAQL Queries (Google Ads Query Language)

The system makes **two** separate GAQL queries:

#### Query 1: Daily Trend Data (Account-Level)

```sql
SELECT
  segments.date,
  metrics.cost_micros,
  metrics.conversions_value,
  metrics.conversions
FROM customer
WHERE segments.date BETWEEN '2026-02-01' AND '2026-02-18'
ORDER BY segments.date DESC
```

**Request:**
```
POST https://googleads.googleapis.com/v19/customers/{CUSTOMER_ID}/googleAds:search
Content-Type: application/json

{
  "query": "SELECT segments.date, metrics.cost_micros, metrics.conversions_value, metrics.conversions FROM customer WHERE segments.date BETWEEN '2026-02-01' AND '2026-02-18' ORDER BY segments.date DESC"
}
```

**Response Schema:**
```json
{
  "results": [
    {
      "customer": {
        "resourceName": "customers/1234567890"
      },
      "metrics": {
        "costMicros": "5230000",
        "conversionsValue": 142.5,
        "conversions": 3.0
      },
      "segments": {
        "date": "2026-02-18"
      }
    }
  ]
}
```

**Key Data Transformations:**
- `costMicros` is in **micros** (millionths of the currency unit). Divide by 1,000,000 to get actual dollar amount: `Number(row.metrics.costMicros) / 1000000`
- `conversionsValue` is already in currency units (dollars)
- `conversions` is a float (e.g., 3.0), representing the number of conversion actions

#### Query 2: Campaign-Level Breakdown

```sql
SELECT
  campaign.id,
  campaign.name,
  campaign.status,
  metrics.cost_micros,
  metrics.clicks,
  metrics.impressions,
  metrics.conversions,
  metrics.conversions_value
FROM campaign
WHERE segments.date BETWEEN '2026-02-01' AND '2026-02-18'
  AND campaign.status = 'ENABLED'
```

**Response Schema:**
```json
{
  "results": [
    {
      "campaign": {
        "resourceName": "customers/1234567890/campaigns/12345",
        "id": "12345",
        "name": "Brand - Search",
        "status": "ENABLED"
      },
      "metrics": {
        "costMicros": "2340000",
        "clicks": "56",
        "impressions": "1200",
        "conversions": 2.0,
        "conversionsValue": 98.5
      }
    }
  ]
}
```

### Step 4: Data Normalization for the Google Ads Card

After fetching, each campaign row is normalized into a unified format:

```javascript
googleCampaigns = googleData.campaigns.map(row => {
    const spend = Number(row.metrics.costMicros) / 1000000;
    const purchases = Number(row.metrics.conversions);
    const rev = Number(row.metrics.conversionsValue);

    return {
        id: row.campaign.id,
        name: row.campaign.name,
        status: row.campaign.status,          // "ENABLED", "PAUSED", etc.
        amountSpent: spend,                    // Dollars (spend in micros / 1M)
        ctr: row.metrics.impressions
          ? ((row.metrics.clicks / row.metrics.impressions) * 100).toFixed(2)
          : 0,
        addToCarts: 0,                        // Google Ads API doesn't provide ATC directly
        costPerAddToCart: 0,
        purchases: purchases,                  // Conversion count
        costPerResult: purchases > 0 ? (spend / purchases) : 0,
        purchaseConversionValue: rev,          // Revenue in dollars
        purchaseRoas: spend > 0 ? (rev / spend).toFixed(2) : 0
    };
});
```

### Step 5: Trend Data Merge

Daily trend data is merged into the global `finalTrend` array:

```javascript
googleData.trend.forEach(row => {
    const entry = getOrInitDate(row.segments.date);
    const s = Number(row.metrics.costMicros) / 1000000;
    const r = Number(row.metrics.conversionsValue);
    const c = Number(row.metrics.conversions);

    entry.google = { spend: s, revenue: r, conversions: c };
    entry.spend += s;
    entry.revenue += r;
    entry.conversions += c;
});
```

### Google Ads Card Display

The Google Ads card in the UI (`PlatformSummaryCard` component) shows:

- **Title:** "Google"
- **Revenue:** Sum of `purchaseConversionValue` across all campaigns
- **Orders:** Sum of `purchases` across all campaigns
- **Background color:** `#34A853` (Google Green)
- **Icon:** Search (magnifying glass)

The card aggregation logic:

```javascript
if (campaigns.google) {
    campaigns.google.forEach(c => {
        sums.google.revenue += c.purchaseConversionValue || 0;
        sums.google.orders += c.purchases || 0;
        sums.google.spend += c.amountSpent || 0;
    });
}
```

### Campaign Table Columns (Google Ads)

| Column      | Source Field              | Notes                                    |
|-------------|--------------------------|------------------------------------------|
| Campaign    | `name`                   | Campaign name from GAQL                  |
| Status      | `status`                 | ENABLED, PAUSED, etc. (color-coded)      |
| Spend       | `amountSpent`            | `costMicros / 1,000,000`                 |
| CTR         | `ctr`                    | `(clicks / impressions) * 100`           |
| ATC         | `addToCarts`             | Always 0 (not available from Google API) |
| Cost/ATC    | `costPerAddToCart`       | Always 0                                 |
| Purchases   | `purchases`              | `metrics.conversions`                    |
| Cost/Res    | `costPerResult`          | `spend / purchases`                      |
| ROAS        | `purchaseRoas`           | `revenue / spend`                        |
| Value       | `purchaseConversionValue`| `metrics.conversionsValue`               |

### Error Handling

- If `GOOGLE_ADS_CUSTOMER_ID` is missing, the entire Google fetch is skipped
- If the OAuth2 token refresh fails, returns `null`
- If the API returns HTML instead of JSON (common with auth errors), the content-type is checked: `if(cType && cType.includes("html")) { return null; }`
- If the API returns a JSON error object, the error is logged to `debugLog.google.status`

---

## 3. Shopify Data Card - Order Filtering & Display Logic

### API Connection

```
Shopify REST Admin API v2024-01
Base URL: https://{SHOPIFY_STORE_DOMAIN}/admin/api/2024-01/orders.json
```

### Required Environment Variables

| Variable                | Description                         |
|-------------------------|-------------------------------------|
| `SHOPIFY_ACCESS_TOKEN`  | Private app access token            |
| `SHOPIFY_STORE_DOMAIN`  | Store domain (e.g., `mystore.myshopify.com`) |

### Request Details

```
GET https://{domain}/admin/api/2024-01/orders.json
  ?status=any
  &created_at_min={startDate}T00:00:00-05:00
  &created_at_max={endDate}T23:59:59-05:00
  &limit=250
  &fields=id,name,created_at,total_price,customer,financial_status,test,
          landing_site,referring_site,note_attributes,discount_codes

Headers:
  X-Shopify-Access-Token: {SHOPIFY_ACCESS_TOKEN}
  Content-Type: application/json
```

**Key parameters:**
- `status=any` - Fetches all orders regardless of fulfillment status
- `created_at_min/max` - Date range with EST timezone offset (`-05:00`)
- `limit=250` - Maximum per page (Shopify's max)
- `fields=...` - Only request the specific fields needed (performance optimization)
- Includes `landing_site` and `referring_site` - Critical for attribution

### Pagination

Shopify uses **cursor-based pagination** via the `Link` header:

```javascript
while (nextUrl) {
    const res = await fetch(nextUrl, {
        headers: {
            'X-Shopify-Access-Token': shopifyToken,
            'Content-Type': 'application/json'
        }
    });
    const json = await res.json();
    const pageOrders = json.orders || [];
    allOrders.push(...pageOrders);

    // Check for next page
    const linkHeader = res.headers.get('Link');
    nextUrl = null;
    if (linkHeader && linkHeader.includes('rel="next"')) {
        const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
        if (match) nextUrl = match[1];
    }
}
```

### Order Filtering Logic (What Appears on the Shopify Card)

After fetching all orders, the system applies three strict filters:

```javascript
allOrders.forEach(order => {
    // FILTER 1: Skip test orders
    if (order.test) return;

    // FILTER 2: Skip voided orders
    if (order.financial_status === 'voided') return;

    // FILTER 3: Skip $0 orders (exchanges/returns that create new orders)
    const val = parseFloat(order.total_price) || 0;
    if (val === 0) return;

    // If it passes all 3 filters, count it
    totalRevenue += val;
    totalPurchases += 1;
    filteredOrders.push(order);
});
```

### What the Shopify Card Displays

The **Shopify card** (`PlatformSummaryCard` with `platform="shopify"`) displays:

```
Revenue: $2,943.02  <-- Sum of total_price from ALL filtered orders
Orders:  12         <-- Count of filtered orders
```

- **Revenue** = `apiData.shopify.summary.revenue` = Sum of `parseFloat(order.total_price)` for all non-test, non-voided, non-zero orders
- **Orders** = `apiData.shopify.summary.purchases` = Count of those same filtered orders
- **Card background:** `#95BF47` (Shopify Green)
- **Icon:** ShoppingBag

### Shopify Order Data Schema (Per Order, After Mapping)

Each order in `apiData.shopify.orders` has this shape:

```typescript
{
  id: number;                    // Shopify order ID
  order_number: string;          // Display name (e.g., "#1042")
  date: string;                  // ISO 8601 created_at
  total_price: number;           // Order value in dollars
  customer: string;              // "First Last" or "Guest"
  landing_site: string | null;   // Full landing page URL with UTMs
  referring_site: string | null; // Referring site URL
  attribution_channel: string;   // Determined channel (see Section 4)
  attribution_tier: number;      // 1=ClickID, 2=UTM, 3=Referrer, 4=Direct
  all_signals: string[];         // All detected attribution signals
  referrer_domain: string;       // Hostname of referring site
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  discount_codes: string;        // Comma-separated discount codes
  attributes: object[];          // Shopify note_attributes
}
```

---

## 4. Attribution System - How Each Channel Is Tracked

### Overview

The attribution system uses a **Waterfall (Priority-Based)** model. For each Shopify order, it examines the `landing_site` URL and `referring_site` URL to determine which marketing channel drove the sale. Signals are ranked in 4 tiers from strongest to weakest.

### The Waterfall Logic

```
For each Shopify order:
  1. Parse the landing_site URL for click IDs and UTM parameters
  2. Parse the referring_site URL for referrer domain
  3. Apply the waterfall:

     TIER 1 (Strongest): CLICK IDs in the landing URL
       - fbclid=        --> Facebook Ads
       - gclid=         --> Google Ads
       - gbraid=        --> Google Ads (app-based)
       - wbraid=        --> Google Ads (web-based cross-device)
       - _kx=           --> Email (Klaviyo)
       - epik=          --> Pinterest Ads

     TIER 2 (Medium): UTM TAGS
       - utm_medium = "paid" | "cpc" | "product_sync"
         - utm_source contains "face" / "insta" / "meta"  --> Facebook Ads
         - utm_source contains "google"                     --> Google Ads
         - utm_source contains "pinterest"                  --> Pinterest Ads
         - Otherwise                                        --> Other Paid

     TIER 3 (Weak): REFERRER DOMAIN
       - facebook.com / instagram.com / l.facebook.com  --> Organic Social (FB/IG)
       - google.com                                      --> Organic Search (Google)
       - pinterest.com                                   --> Organic Social (Pinterest)
       - Any other external domain                       --> Referral

     TIER 4 (Default): DIRECT/UNKNOWN
       - No signals found                                --> Direct/Unknown
```

### Implementation Code

```javascript
const mappedOrders = filteredOrders.map(o => {
    const landingUrl = o.landing_site || '';
    const referrerUrl = o.referring_site || '';
    const utms = parseUtms(landingUrl);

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
    if (landingUrl.includes('epik=')) {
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
    if (refLower.includes('facebook.com') || refLower.includes('instagram.com')) {
        signals.push('Organic Social (FB/IG)');
        if (attributionTier > 2) { primaryChannel = 'Organic Social'; attributionTier = 3; }
    } else if (refLower.includes('google.com')) {
        signals.push('Organic Search (Google)');
        if (attributionTier > 2) { primaryChannel = 'Organic Search'; attributionTier = 3; }
    } else if (refLower.includes('pinterest.com')) {
        signals.push('Organic Social (Pinterest)');
        if (attributionTier > 2) { primaryChannel = 'Organic Social'; attributionTier = 3; }
    } else if (refLower.length > 5) {
        signals.push(`Referral: ${new URL(referrerUrl).hostname}`);
        if (attributionTier > 2) { primaryChannel = 'Referral'; attributionTier = 3; }
    }

    return {
        ...order_fields,
        attribution_channel: primaryChannel,
        attribution_tier: attributionTier,
        all_signals: [...new Set(signals)],
        referrer_domain: referrerUrl ? (new URL(referrerUrl).hostname) : 'Direct',
        utm_source: utms.source,
        utm_medium: utms.medium,
        utm_campaign: utms.campaign,
    };
});
```

### UTM Parsing Helper

```javascript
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
```

### Multi-Signal Linear Attribution (UI Display)

When an order has multiple signals (e.g., both `fbclid` and a Google referrer), the UI renders a **linear attribution display**:

- **Primary signal** (highest tier): Gets **75%** credit
- **Secondary signals**: Get **25%** credit split among them
- This is purely a display concept; the `attribution_channel` is always the single strongest signal

```javascript
const renderAttributionLinear = (order) => {
    const primary = order.attribution_channel;
    const signals = order.all_signals || [];
    const isMulti = signals.length > 1;

    return (
        <div>
            {/* PRIMARY: 75% or 100% */}
            <span>{primary} {isMulti ? '75%' : '100%'}</span>

            {/* SECONDARY: 25% each */}
            {isMulti && signals.filter(s => s !== primary).map(sig => (
                <span>{sig} 25%</span>
            ))}
        </div>
    );
};
```

### Channel Classification Summary for Attribution Reality Check

When orders are counted per channel for the Attribution Reality Check donut chart, the `attribution_channel` value is mapped to buckets:

| `attribution_channel` contains | Bucket     |
|-------------------------------|------------|
| `facebook`                    | facebook   |
| `google`                      | google     |
| `pinterest`                   | pinterest  |
| `email` or `klaviyo`          | klaviyo    |
| `organic` or `referral`       | organic    |
| Everything else (Direct, etc.)| organic    |

```javascript
shopifyOrders.forEach(o => {
    const channel = o.attribution_channel || 'Direct';
    const lower = channel.toLowerCase();
    if (lower.includes('facebook'))       stats.facebook++;
    else if (lower.includes('google'))    stats.google++;
    else if (lower.includes('pinterest')) stats.pinterest++;
    else if (lower.includes('email') || lower.includes('klaviyo')) stats.klaviyo++;
    else if (lower.includes('organic') || lower.includes('referral')) stats.organic++;
    else stats.organic++; // Direct falls into Organic bucket
});
```

---

## 5. Attribution Reality Check - Matched vs Claimed

### Concept

The Attribution Reality Check compares two data sources:

1. **Matched (Reality):** Shopify orders attributed to each channel using the waterfall system (Shopify's actual `landing_site` and `referring_site` data)
2. **Claimed (Platform Self-Report):** What each ad platform says it generated via its own API conversions data

### Data Sources

| Channel        | Matched Source                          | Claimed Source                                    |
|----------------|-----------------------------------------|---------------------------------------------------|
| Facebook Ads   | Shopify orders with `fbclid` in URL     | Facebook API `actions.offsite_conversion.fb_pixel_purchase` |
| Google Ads     | Shopify orders with `gclid` in URL      | Google Ads API `metrics.conversions`              |
| Pinterest Ads  | Shopify orders with `epik` in URL       | Pinterest API `TOTAL_CHECKOUT`                    |
| Klaviyo Email  | Shopify orders with `_kx` in URL        | Klaviyo Metric Aggregates API `count`             |
| Organic/Direct | Shopify orders with no ad click signals | N/A (always 0 claimed - free traffic)             |

### Claims Calculation

```javascript
const claims = {
    facebook: platformTotals?.facebook?.orders || 0,
    google: platformTotals?.google?.orders || 0,
    pinterest: platformTotals?.pinterest?.orders || 0,
    klaviyo: (platformTotals?.klaviyoCampaigns?.orders || 0)
           + (platformTotals?.klaviyoFlows?.orders || 0),
    organic: 0  // Organic doesn't "claim" orders
};
```

### Discrepancy Calculation

```javascript
const getDiscrepancy = (platformKey) => {
    const matched = matchedStats[platformKey];   // From Shopify waterfall
    const claimed = claims[platformKey];          // From platform API

    if (platformKey === 'organic') {
        return { diff: 0, percent: 0, status: 'Bonus' };
    }
    if (claimed === 0) return { diff: 0, label: 'No Data' };

    const diff = claimed - matched;
    return {
        diff,
        percent: Math.round((diff / claimed) * 100),
        status: diff > 0 ? 'Over-reporting' : 'Under-reporting'
    };
};
```

### Progress Bar Visualization

- **Bar fill:** `(matched / claimed) * 100` capped at 100%
- **Color:** Blue if matched < claimed, Green if matched >= claimed
- **Organic row:** Always 100% green (free traffic)
- **Verdict badges:**
  - `+29% Over` = Platform claims 29% more orders than Shopify can verify
  - `+80% Over` = Platform heavily over-reporting
  - `100% Match` = Perfect alignment
  - `No Ads Data` = Platform returned 0 conversions (no spend data connected)

---

## 6. Facebook Ads API Reference

### API Version

```
Facebook Marketing API v19.0
Base URL: https://graph.facebook.com/v19.0/act_{AD_ACCOUNT_ID}/
```

### Required Environment Variables

| Variable                   | Description                |
|---------------------------|----------------------------|
| `FACEBOOK_ACCESS_TOKEN`    | Long-lived access token    |
| `FACEBOOK_AD_ACCOUNT_ID`  | Ad account ID (without `act_` prefix) |

### Three Parallel Requests

**1. Daily Trend:**
```
GET /act_{ID}/insights
  ?level=campaign
  &time_increment=1
  &time_range={"since":"2026-02-01","until":"2026-02-18"}
  &limit=1000
  &fields=spend,action_values,actions
  &access_token={TOKEN}
```

**2. Campaign Breakdown:**
```
GET /act_{ID}/insights
  ?level=campaign
  &time_range={"since":"2026-02-01","until":"2026-02-18"}
  &limit=1000
  &fields=campaign_id,campaign_name,spend,inline_link_clicks,impressions,actions,action_values
  &access_token={TOKEN}
```

**3. Campaign Status:**
```
GET /act_{ID}/campaigns
  ?fields=id,effective_status
  &limit=1000
  &access_token={TOKEN}
```

### Key Helper - Extracting Action Values

Facebook nests conversion data inside `actions` and `action_values` arrays:

```javascript
const getActionValue = (actions, actionType) => {
  if (!actions) return 0;
  const action = actions.find(a => a.action_type === actionType);
  return action ? Number(action.value) : 0;
};

// Usage:
const purchases = getActionValue(c.actions, 'offsite_conversion.fb_pixel_purchase');
const revenue = getActionValue(c.action_values, 'offsite_conversion.fb_pixel_purchase');
const atc = getActionValue(c.actions, 'add_to_cart')
          || getActionValue(c.actions, 'omni_add_to_cart');
```

### Campaign Status Merge

The status from the campaigns endpoint is merged with insights data to get `effective_status` (ACTIVE, PAUSED, DELETED, etc.):

```javascript
const statusMap = {};
statusJson.data.forEach(c => statusMap[c.id] = c.effective_status);

const mergedCampaigns = campJson.data.map(c => ({
    ...c,
    effective_status: statusMap[c.campaign_id] || 'Unknown'
}));
```

---

## 7. Pinterest Ads API Reference

### API Version

```
Pinterest API v5
Base URL: https://api.pinterest.com/v5/ad_accounts/{AD_ACCOUNT_ID}/
```

### Required Environment Variables

| Variable                    | Description              |
|----------------------------|--------------------------|
| `PINTEREST_ACCESS_TOKEN`    | OAuth2 access token      |
| `PINTEREST_AD_ACCOUNT_ID`  | Pinterest Ad account ID  |

### Three-Step Fetch Process

**Step 1: Account-Level Trend**
```
GET /ad_accounts/{ID}/analytics
  ?start_date=2026-02-01
  &end_date=2026-02-18
  &columns=SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,
           TOTAL_CHECKOUT,TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR
  &granularity=DAY
```

**Step 2: List All Campaign IDs**
```
GET /ad_accounts/{ID}/campaigns
  ?page_size=50
  &entity_statuses=ACTIVE,PAUSED,ARCHIVED
```

**Step 3: Campaign Analytics (using discovered IDs)**
```
GET /ad_accounts/{ID}/campaigns/analytics
  ?start_date=2026-02-01
  &end_date=2026-02-18
  &campaign_ids={comma-separated IDs}
  &columns=CAMPAIGN_NAME,CAMPAIGN_ID,CAMPAIGN_ENTITY_STATUS,
           SPEND_IN_MICRO_DOLLAR,TOTAL_CLICKTHROUGH,TOTAL_IMPRESSION,
           TOTAL_CHECKOUT,TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR
  &granularity=TOTAL
```

### Data Transformations

- `SPEND_IN_MICRO_DOLLAR / 1,000,000` = Spend in dollars
- `TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR / 1,000,000` = Revenue in dollars
- `CAMPAIGN_ENTITY_STATUS`: `1 = Active`, `0 = Paused`, `2 = Archived`

---

## 8. Klaviyo API Reference

### API Version

```
Klaviyo API revision 2024-02-15
Base URL: https://a.klaviyo.com/api/
```

### Required Environment Variables

| Variable         | Description         |
|-----------------|---------------------|
| `KLAVIYO_API_KEY` | Private API key     |

### Request Headers

```javascript
const kHeaders = {
    'Authorization': `Klaviyo-API-Key ${KLAVIYO_API_KEY}`,
    'revision': '2024-02-15',
    'accept': 'application/json',
    'content-type': 'application/json'
};
```

### Multi-Step Data Collection

**Step 1: Find the "Placed Order" Metric ID**
```
GET /api/metrics/
```
Search through results for `attributes.name === "Placed Order"` (fallback: `"Ordered Product"`).

**Step 2: Fetch Campaign List**
```
GET /api/campaigns/?filter=equals(messages.channel,'email')&sort=-updated_at&fields[campaign]=name,status,send_time,scheduled_at,updated_at
GET /api/campaigns/?filter=equals(messages.channel,'sms')&sort=-updated_at&fields[campaign]=name,status,send_time,scheduled_at,updated_at
```

**Step 3: Fetch Flow List**
```
GET /api/flows/?fields[flow]=name,status,updated
```

**Step 4: Campaign Attribution Aggregates**
```
POST /api/metric-aggregates/
{
  "data": {
    "type": "metric-aggregate",
    "attributes": {
      "metric_id": "{PLACED_ORDER_METRIC_ID}",
      "interval": "day",
      "measurements": ["count", "sum_value"],
      "filter": [
        "greater-or-equal(datetime,2026-02-01T00:00:00)",
        "less-than(datetime,2026-02-18T23:59:59)"
      ],
      "by": ["$attributed_message"]
    }
  }
}
```

**Step 5: Flow Attribution Aggregates**
```
POST /api/metric-aggregates/
{
  "data": {
    "type": "metric-aggregate",
    "attributes": {
      "metric_id": "{PLACED_ORDER_METRIC_ID}",
      "interval": "day",
      "measurements": ["count", "sum_value"],
      "filter": [
        "greater-or-equal(datetime,2026-02-01T00:00:00)",
        "less-than(datetime,2026-02-18T23:59:59)"
      ],
      "by": ["$attributed_flow"]
    }
  }
}
```

**Step 6: Message-to-Campaign Mapping**

The `$attributed_message` dimension returns message IDs, not campaign IDs. A lookup is needed:

```
GET /api/campaign-messages/{MESSAGE_ID}/?include=campaign
```

Extract: `response.data.relationships.campaign.data.id` to map back to the parent campaign.

### Klaviyo Pagination

Uses JSON:API `links.next` for cursor pagination:

```javascript
async function fetchAllKlaviyoItems(url, headers) {
    let allItems = [];
    let nextLink = url;
    let pageCount = 0;
    while (nextLink && pageCount < 10) {
        const res = await fetch(nextLink, { headers });
        const json = await res.json();
        if (json.data) allItems = [...allItems, ...json.data];
        nextLink = json.links?.next;
        pageCount++;
    }
    return allItems;
}
```

---

## 9. Environment Variables

Complete list of all environment variables required to run the dashboard:

| Variable                        | Required | Platform  | Description                              |
|---------------------------------|----------|-----------|------------------------------------------|
| `DASHBOARD_USER`                | Yes      | Auth      | Login username                           |
| `DASHBOARD_PASSWORD`            | Yes      | Auth      | Login password                           |
| `FACEBOOK_ACCESS_TOKEN`         | No       | Facebook  | Long-lived user access token             |
| `FACEBOOK_AD_ACCOUNT_ID`       | No       | Facebook  | Ad account ID (without `act_` prefix)    |
| `GOOGLE_ADS_CUSTOMER_ID`       | No       | Google    | Google Ads customer ID (digits only)     |
| `GOOGLE_ADS_DEVELOPER_TOKEN`   | No       | Google    | API developer token                      |
| `GOOGLE_ADS_CLIENT_ID`         | No       | Google    | OAuth2 client ID                         |
| `GOOGLE_ADS_CLIENT_SECRET`     | No       | Google    | OAuth2 client secret                     |
| `GOOGLE_ADS_REFRESH_TOKEN`     | No       | Google    | OAuth2 refresh token                     |
| `GOOGLE_ADS_MANAGER_ID`        | No       | Google    | MCC Manager ID (if applicable)           |
| `PINTEREST_ACCESS_TOKEN`       | No       | Pinterest | OAuth2 access token                      |
| `PINTEREST_AD_ACCOUNT_ID`      | No       | Pinterest | Pinterest Ad account ID                  |
| `KLAVIYO_API_KEY`               | No       | Klaviyo   | Private API key                          |
| `SHOPIFY_ACCESS_TOKEN`         | No       | Shopify   | Private app access token                 |
| `SHOPIFY_STORE_DOMAIN`         | No       | Shopify   | Store domain (e.g., `store.myshopify.com`) |

Each platform is independently optional. If env vars are missing, that platform is silently skipped and its section shows empty/zero data.

---

## 10. API Response Schema

The unified response from `GET /api/ads-performance` has this structure:

```typescript
{
  source: "real" | "mock" | "error",
  debug: {
    facebook: { status: string },
    google: { status: string },
    pinterest: { status: string },
    klaviyo: { status: string, logs: string[] },
    shopify: { status: string, orderCount: number },
    returns: { status: string },
    env: { fb: boolean, google: boolean, pinterest: boolean, klaviyo: boolean, shopify: boolean },
    dateRange: { start: string, end: string, timezone: string }
  },
  trend: [
    {
      dateObj: "2026-02-18",
      name: "Feb 18",
      spend: number,
      revenue: number,
      conversions: number,
      roas: number,
      facebook: { spend, revenue, conversions, roas },
      google: { spend, revenue, conversions, roas },
      pinterest: { spend, revenue, conversions, roas },
      klaviyo: { revenue, conversions, roas },
      returnsCount: number,
      exchangesCount: number
    }
  ],
  campaigns: {
    facebook: [
      {
        id: string, name: string, status: string,
        amountSpent: number, ctr: number,
        addToCarts: number, costPerAddToCart: number,
        purchases: number, costPerResult: number,
        purchaseConversionValue: number, purchaseRoas: number
      }
    ],
    google: [ /* same schema as facebook */ ],
    pinterest: [ /* same schema as facebook */ ],
    klaviyoCampaigns: [
      {
        id: string, name: string, status: string,
        sendDate: string,
        purchases: number, purchaseConversionValue: number
      }
    ],
    klaviyoFlows: [
      {
        id: string, name: string, status: string,
        updated: string,
        purchases: number, purchaseConversionValue: number
      }
    ],
    klaviyoDiagnostics: object
  },
  shopify: {
    summary: {
      sessions: number,
      purchases: number,    // <-- This is what shows as "Orders" on the card
      revenue: number,      // <-- This is what shows as "Revenue" on the card
      atc: number
    },
    orders: [
      {
        id: number,
        order_number: string,
        date: string,
        total_price: number,
        customer: string,
        attribution_channel: string,
        attribution_tier: number,
        all_signals: string[],
        referrer_domain: string,
        utm_source: string | null,
        utm_medium: string | null,
        utm_campaign: string | null,
        discount_codes: string,
        landing_site: string | null,
        referring_site: string | null,
        attributes: object[]
      }
    ],
    returns: [
      {
        id: string,
        orderName: string,
        customer: string,
        date: string,
        status: string,
        quantity: number,
        reasons: string
      }
    ],
    exchanges: [
      {
        id: string,
        orderName: string,
        customer: string,
        date: string,
        status: string,
        quantity: number,
        reasons: string,
        exchangeItems: string
      }
    ]
  },
  dateRange: {
    start: "2026-02-01",
    end: "2026-02-18"
  }
}
```

---

## Quick Reference: Click ID Detection Table

| Click ID Parameter | Platform       | Example URL Fragment                  |
|-------------------|----------------|---------------------------------------|
| `fbclid`          | Facebook Ads   | `?fbclid=IwAR3abc...`                |
| `gclid`           | Google Ads     | `?gclid=CjwKCAjw...`                |
| `gbraid`          | Google Ads     | `?gbraid=0AAAAAo...`                |
| `wbraid`          | Google Ads     | `?wbraid=0AAAAAo...`                |
| `_kx`             | Klaviyo Email  | `?_kx=abc123...`                     |
| `epik`            | Pinterest Ads  | `?epik=dj0yJnU9...`                 |

---

## Quick Reference: UTM Source/Medium Mapping

| utm_medium              | utm_source contains       | Attribution         |
|------------------------|---------------------------|---------------------|
| `paid` / `cpc` / `product_sync` | `face` / `insta` / `meta` | Facebook Ads |
| `paid` / `cpc` / `product_sync` | `google`                  | Google Ads   |
| `paid` / `cpc` / `product_sync` | `pinterest`               | Pinterest Ads|
| `paid` / `cpc` / `product_sync` | anything else             | Other Paid   |
| `email`                | `klaviyo`                  | Email (Klaviyo) |

---

*Document generated from codebase analysis of the Womads Marketing Dashboard (nimoul/womads_dashboard).*
