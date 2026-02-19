# Klaviyo Integration - Complete Technical Specification

> **Purpose**: This document is the single source of truth for rebuilding the Klaviyo integration in the WOMADS Marketing Dashboard. It covers every API call, payload, response schema, data processing pipeline, and UI rendering detail.

---

## Table of Contents

1. [Environment & Authentication](#1-environment--authentication)
2. [API Revision & Headers](#2-api-revision--headers)
3. [Pagination Helper](#3-pagination-helper)
4. [Step-by-Step Data Fetching Pipeline](#4-step-by-step-data-fetching-pipeline)
   - 4.1 [Step 1: Fetch Metrics (Find "Placed Order" Metric ID)](#41-step-1-fetch-metrics)
   - 4.2 [Step 2: Fetch Campaign Aggregates (Revenue by Message)](#42-step-2-fetch-campaign-aggregates)
   - 4.3 [Step 3: Fetch Flow Aggregates (Revenue by Flow)](#43-step-3-fetch-flow-aggregates)
   - 4.4 [Step 4: Fetch All Campaigns (Email + SMS)](#44-step-4-fetch-all-campaigns)
   - 4.5 [Step 5: Fetch All Flows](#45-step-5-fetch-all-flows)
   - 4.6 [Step 6: Resolve Message IDs to Campaign IDs](#46-step-6-resolve-message-ids-to-campaign-ids)
5. [Data Processing Pipeline](#5-data-processing-pipeline)
   - 5.1 [Campaign Processing](#51-campaign-processing)
   - 5.2 [Flow Processing](#52-flow-processing)
   - 5.3 [Daily Trend Aggregation](#53-daily-trend-aggregation)
6. [Final API Response Schema](#6-final-api-response-schema)
7. [Frontend Data Processing](#7-frontend-data-processing)
   - 7.1 [Platform Totals Calculation](#71-platform-totals-calculation)
   - 7.2 [Klaviyo Report Card (PlatformSummaryCard)](#72-klaviyo-report-card)
   - 7.3 [Campaigns Table](#73-campaigns-table)
   - 7.4 [Flows Table](#74-flows-table)
   - 7.5 [Chart Integration (Toggle)](#75-chart-integration)
8. [Debug Mode: Single Campaign Trace](#8-debug-mode-single-campaign-trace)
9. [Known Issues & Edge Cases](#9-known-issues--edge-cases)

---

## 1. Environment & Authentication

### Required Environment Variable

| Variable | Description |
|---|---|
| `KLAVIYO_API_KEY` | Private API Key from Klaviyo account. Found at: Klaviyo > Settings > API Keys. Must be a **Private** key (not public/site ID). |

### How It's Read

```js
const klaviyoKey = process.env.KLAVIYO_API_KEY?.trim();
```

The key is trimmed to prevent whitespace issues. If missing/empty, the entire Klaviyo fetch is skipped and returns `null`.

---

## 2. API Revision & Headers

All Klaviyo API calls use the **v2024-02-15 revision** of the Klaviyo API.

### Standard Headers Object

```js
const kHeaders = {
  'Authorization': `Klaviyo-API-Key ${klaviyoKey}`,
  'revision': '2024-02-15',
  'accept': 'application/json',
  'content-type': 'application/json'
};
```

### Key Points
- **Auth Format**: `Klaviyo-API-Key <key>` (NOT `Bearer`).
- **Revision Header**: `'revision': '2024-02-15'` -- this is MANDATORY. Klaviyo uses this header to version their API. Without it, requests may fail or return unexpected schemas.
- **Base URL**: All API calls go to `https://a.klaviyo.com/api/`.

---

## 3. Pagination Helper

Klaviyo uses cursor-based pagination. The system has a reusable helper:

```js
async function fetchAllKlaviyoItems(url, headers, debugLogArray) {
    let allItems = [];
    let nextLink = url;
    let pageCount = 0;

    while (nextLink && pageCount < 10) {  // Max 10 pages safety limit
        try {
            const res = await fetch(nextLink, { headers });
            if (!res.ok) {
                const errText = await res.text();
                if (debugLogArray) debugLogArray.push(`API Error (${res.status}): ${errText}`);
                break;
            }
            const json = await res.json();
            if (json.data) allItems = [...allItems, ...json.data];
            nextLink = json.links?.next;  // Klaviyo provides full next URL
            pageCount++;
        } catch (e) {
            if (debugLogArray) debugLogArray.push(`Network Error: ${e.message}`);
            break;
        }
    }
    return allItems;
}
```

### How Pagination Works
- Klaviyo returns `json.links.next` as a **full URL** (not a cursor token).
- Each page contains `json.data` (array of items).
- Safety cap of 10 pages prevents infinite loops.
- Used for: Metrics, Campaigns (email), Campaigns (SMS), Flows.

---

## 4. Step-by-Step Data Fetching Pipeline

All 5 fetches happen concurrently via `Promise.all()`. Here is exactly what each one does:

### 4.1 Step 1: Fetch Metrics

**Goal**: Find the internal ID of the "Placed Order" metric (needed for revenue aggregation).

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/metrics/` |
| **Pagination** | Yes (uses `fetchAllKlaviyoItems`) |

**Response Schema** (each item in `data[]`):
```json
{
  "type": "metric",
  "id": "AbC123",
  "attributes": {
    "name": "Placed Order",
    "created": "2023-01-01T00:00:00+00:00",
    "updated": "2024-01-01T00:00:00+00:00",
    "integration": { "object": "integration", "id": "shopify", "name": "Shopify" }
  }
}
```

**Processing Logic**:
```js
// Priority 1: Find "Placed Order"
let candidate = allMetrics.find(m => m.attributes.name === "Placed Order");
// Priority 2: Fallback to "Ordered Product" (some Shopify integrations use this name)
if (!candidate) candidate = allMetrics.find(m => m.attributes.name === "Ordered Product");
// Extract the ID
const salesId = candidate.id; // e.g., "AbC123"
```

**If metric not found**: The entire Klaviyo section returns `{ diagnosticData, error: "Metric not found" }` and no further processing happens.

---

### 4.2 Step 2: Fetch Campaign Aggregates (Revenue by Message)

**Goal**: Get revenue and order count for each campaign MESSAGE within the date range.

| Detail | Value |
|---|---|
| **Method** | `POST` |
| **Endpoint** | `https://a.klaviyo.com/api/metric-aggregates/` |

**Request Payload**:
```json
{
  "data": {
    "type": "metric-aggregate",
    "attributes": {
      "metric_id": "<salesId from Step 1>",
      "interval": "day",
      "measurements": ["count", "sum_value"],
      "filter": [
        "greater-or-equal(datetime,<startDate>T00:00:00)",
        "less-than(datetime,<endDate>T23:59:59)"
      ],
      "by": ["$attributed_message"]
    }
  }
}
```

**Key Parameters Explained**:
- `metric_id`: The "Placed Order" metric ID from Step 1.
- `interval`: `"day"` -- returns data bucketed by day (needed for daily trend chart).
- `measurements`: `["count", "sum_value"]` -- `count` = number of orders, `sum_value` = total revenue.
- `filter`: Date range filter using Klaviyo's filter syntax.
- `by`: `["$attributed_message"]` -- groups results by the **message ID** that was attributed the conversion. This is a MESSAGE ID, NOT a campaign ID.

**Response Schema**:
```json
{
  "data": {
    "type": "metric-aggregate",
    "attributes": {
      "dates": ["2024-01-01T00:00:00", "2024-01-02T00:00:00", "..."],
      "data": [
        {
          "dimensions": ["<message_id>"],
          "measurements": {
            "count": [3, 5, 2, "...one per date"],
            "sum_value": [150.00, 280.50, 95.00, "...one per date"]
          }
        },
        {
          "dimensions": ["<another_message_id>"],
          "measurements": {
            "count": [1, 0, 4],
            "sum_value": [50.00, 0, 200.00]
          }
        }
      ]
    }
  }
}
```

**CRITICAL**: The `dimensions[0]` is a **message ID**, not a campaign ID. A single campaign can have multiple messages. This is why Step 6 (message-to-campaign resolution) is necessary.

---

### 4.3 Step 3: Fetch Flow Aggregates (Revenue by Flow)

**Goal**: Get revenue and order count for each FLOW within the date range.

| Detail | Value |
|---|---|
| **Method** | `POST` |
| **Endpoint** | `https://a.klaviyo.com/api/metric-aggregates/` |

**Request Payload**:
```json
{
  "data": {
    "type": "metric-aggregate",
    "attributes": {
      "metric_id": "<salesId from Step 1>",
      "interval": "day",
      "measurements": ["count", "sum_value"],
      "filter": [
        "greater-or-equal(datetime,<startDate>T00:00:00)",
        "less-than(datetime,<endDate>T23:59:59)"
      ],
      "by": ["$attributed_flow"]
    }
  }
}
```

**Only difference from Campaign Aggregates**: `"by": ["$attributed_flow"]` instead of `"$attributed_message"`. This groups by Flow ID directly (no message resolution needed).

**Response Schema**: Same structure as campaign aggregates, but `dimensions[0]` is a **flow ID**.

---

### 4.4 Step 4: Fetch All Campaigns (Email + SMS)

**Goal**: Get campaign metadata (name, status, send date) for mapping message IDs to campaigns.

Two separate paginated fetches run in parallel:

#### Email Campaigns

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,'email')&sort=-updated_at&fields[campaign]=name,status,send_time,scheduled_at,updated_at` |
| **Pagination** | Yes |

#### SMS Campaigns

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/campaigns/?filter=equals(messages.channel,'sms')&sort=-updated_at&fields[campaign]=name,status,send_time,scheduled_at,updated_at` |
| **Pagination** | Yes |

**Response Schema** (each item in `data[]`):
```json
{
  "type": "campaign",
  "id": "01ABC123",
  "attributes": {
    "name": "Welcome Email - January 2024",
    "status": "Sent",
    "send_time": "2024-01-15T10:00:00+00:00",
    "scheduled_at": null,
    "updated_at": "2024-01-15T10:05:00+00:00"
  }
}
```

**Fields Explained**:
- `name`: Campaign display name.
- `status`: One of `"Draft"`, `"Scheduled"`, `"Sending"`, `"Sent"`, `"Cancelled"`.
- `send_time`: Actual send timestamp (null if not yet sent).
- `scheduled_at`: Scheduled timestamp (null if already sent).
- `updated_at`: Last modification timestamp (fallback for date).

Both email and SMS results are merged into one array: `allCampaignsRaw`.

---

### 4.5 Step 5: Fetch All Flows

**Goal**: Get flow metadata (name, status) for mapping flow IDs from aggregates.

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/flows/?fields[flow]=name,status,updated` |
| **Pagination** | Yes |

**Response Schema** (each item in `data[]`):
```json
{
  "type": "flow",
  "id": "FlowABC",
  "attributes": {
    "name": "Abandoned Cart Reminder",
    "status": "live",
    "updated": "2024-01-10T00:00:00+00:00"
  }
}
```

---

### 4.6 Step 6: Resolve Message IDs to Campaign IDs

**Goal**: The aggregate API (Step 2) returns MESSAGE IDs, but we need CAMPAIGN IDs to display campaign names. This step resolves the mapping.

**When it runs**: After aggregates return. Only for message IDs that have revenue (`moneyMessageIds`).

**How it works**:

1. Collect all unique message IDs from campaign aggregates that have non-zero revenue:
```js
const moneyMessageIds = new Set();
campAggJson.data.attributes.data.forEach(group => {
    const messageId = group.dimensions[0];
    if (messageId && messageId.length > 10) moneyMessageIds.add(messageId);
});
```

2. For each message ID, call the **Campaign Messages** endpoint:

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/campaign-messages/<messageId>/?include=campaign` |

3. Extract the parent campaign ID:
```js
const parentId = lookupJson.data?.relationships?.campaign?.data?.id;
messageToCampaignIdMap[msgId] = parentId;
```

**Response Schema**:
```json
{
  "data": {
    "type": "campaign-message",
    "id": "<messageId>",
    "relationships": {
      "campaign": {
        "data": {
          "type": "campaign",
          "id": "<parentCampaignId>"
        }
      }
    }
  }
}
```

All message-to-campaign lookups happen **concurrently** via `Promise.all()`.

---

## 5. Data Processing Pipeline

### 5.1 Campaign Processing

This is the most complex part. Here's the exact flow:

#### Phase A: Build Campaign Metadata Map

```js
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
```

**Date priority**: `send_time` > `scheduled_at` > `updated_at`.

#### Phase B: Assign Revenue to Campaigns

For each aggregate group (message):
1. Look up the parent campaign ID from `messageToCampaignIdMap`.
2. If found AND the campaign exists in `campaignMap`, add the revenue and order count.
3. If not found but the message ID itself is a valid campaign ID, use it directly.
4. If still unmapped but looks like a valid ID (26 chars), create an "Unmapped Campaign" entry.

```js
campAggJson.data.attributes.data.forEach(group => {
    const messageId = group.dimensions[0];
    const totalRev = group.measurements.sum_value.reduce((a,b) => a+b, 0);
    const totalCount = group.measurements.count.reduce((a,b) => a+b, 0);

    if (totalRev > 0 || totalCount > 0) {
        let parentId = messageToCampaignIdMap[messageId];

        // Fallback: message ID might BE the campaign ID
        if (!parentId && campaignMap[messageId]) {
            parentId = messageId;
        }

        if (parentId && campaignMap[parentId]) {
            campaignMap[parentId].purchases += totalCount;
            campaignMap[parentId].purchaseConversionValue += totalRev;
            processedCampaignIds.add(parentId);
        } else if (messageId && messageId.length === 26) {
            // Unmapped campaign fallback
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
```

#### Phase C: Include Campaigns Without Revenue

Add campaigns with status "Sent" or "Sending" even if they have zero attributed revenue (so they appear in the table):

```js
Object.values(campaignMap).forEach(c => {
    if (processedCampaignIds.has(c.id) || c.status === 'Sent' || c.status === 'Sending') {
        if (!finalCampaignsList.includes(c)) finalCampaignsList.push(c);
    }
});
```

#### Phase D: Deduplicate

Merge any duplicate campaign IDs (can happen from Phase B + C overlap):

```js
const mergedMap = {};
finalCampaignsList.forEach(c => {
    if (!mergedMap[c.id]) { mergedMap[c.id] = c; }
    else {
        mergedMap[c.id].purchases += c.purchases || 0;
        mergedMap[c.id].purchaseConversionValue += c.purchaseConversionValue || 0;
    }
});
finalCampaignsList = Object.values(mergedMap);
```

#### Phase E: Sort

```js
finalCampaignsList.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);
```

### Final Campaign Object Schema

```json
{
  "id": "01ABC123",
  "name": "Welcome Email - January 2024",
  "status": "Sent",
  "sendDate": "2024-01-15T10:00:00+00:00",
  "purchases": 15,
  "purchaseConversionValue": 1250.50
}
```

---

### 5.2 Flow Processing

Simpler than campaigns because flow aggregates use flow IDs directly (no message resolution needed).

```js
const flowStatsMap = {};
flowAggJson.data.attributes.data.forEach(group => {
    const flowId = group.dimensions[0];
    const totalRev = group.measurements.sum_value.reduce((a,b) => a+b, 0);
    const totalCount = group.measurements.count.reduce((a,b) => a+b, 0);
    flowStatsMap[flowId] = { rev: totalRev, count: totalCount };
});

const finalFlows = [];
allFlows.forEach(f => {
    const fStatus = f.attributes.status || 'Draft';
    // Include if: flow is "live" OR has attributed revenue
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

finalFlows.sort((a,b) => b.purchaseConversionValue - a.purchaseConversionValue);
```

### Final Flow Object Schema

```json
{
  "id": "FlowABC",
  "name": "Abandoned Cart Reminder",
  "status": "Live",
  "updated": "2024-01-10T00:00:00+00:00",
  "purchases": 42,
  "purchaseConversionValue": 3500.00
}
```

---

### 5.3 Daily Trend Aggregation

Both campaign and flow aggregate responses include a `dates` array. Revenue is summed per day for the trend chart:

```js
const dailyTrend = {};

// From Campaign Aggregates
const dates = campAggJson.data.attributes.dates;
campAggJson.data.attributes.data.forEach(item => {
    item.measurements.sum_value.forEach((val, idx) => {
        const dateKey = dates[idx].split('T')[0]; // "2024-01-15"
        if (!dailyTrend[dateKey]) dailyTrend[dateKey] = { rev: 0, count: 0 };
        dailyTrend[dateKey].rev += val;
        dailyTrend[dateKey].count += item.measurements.count[idx];
    });
});

// From Flow Aggregates (same dates array)
flowAggJson.data.attributes.data.forEach(item => {
    item.measurements.sum_value.forEach((val, idx) => {
        const dateKey = dates[idx].split('T')[0];
        if (!dailyTrend[dateKey]) dailyTrend[dateKey] = { rev: 0, count: 0 };
        dailyTrend[dateKey].rev += val;
        dailyTrend[dateKey].count += item.measurements.count[idx];
    });
});
```

### Daily Trend Object Schema

```json
{
  "2024-01-15": { "rev": 450.50, "count": 8 },
  "2024-01-16": { "rev": 320.00, "count": 5 }
}
```

---

## 6. Final API Response Schema

The backend `/api/ads-performance` endpoint returns this structure. Here are the Klaviyo-relevant fields:

```json
{
  "source": "real",
  "trend": [
    {
      "dateObj": "2024-01-15",
      "name": "Jan 15",
      "spend": 500,
      "revenue": 2000,
      "conversions": 25,
      "facebook": { "spend": 300, "revenue": 1200, "conversions": 15 },
      "google": { "spend": 200, "revenue": 600, "conversions": 8 },
      "pinterest": { "spend": 0, "revenue": 0, "conversions": 0 },
      "klaviyo": { "revenue": 200, "conversions": 2, "roas": 0 },
      "roas": "4.00"
    }
  ],
  "campaigns": {
    "facebook": [],
    "google": [],
    "pinterest": [],
    "klaviyoCampaigns": [
      {
        "id": "01ABC123",
        "name": "Welcome Email - January 2024",
        "status": "Sent",
        "sendDate": "2024-01-15T10:00:00+00:00",
        "purchases": 15,
        "purchaseConversionValue": 1250.50
      }
    ],
    "klaviyoFlows": [
      {
        "id": "FlowABC",
        "name": "Abandoned Cart Reminder",
        "status": "Live",
        "updated": "2024-01-10T00:00:00+00:00",
        "purchases": 42,
        "purchaseConversionValue": 3500.00
      }
    ],
    "klaviyoDiagnostics": {}
  },
  "dateRange": { "start": "2024-01-08", "end": "2024-01-14" }
}
```

### Key Notes
- `klaviyo` in the `trend` array has NO `spend` field (email marketing has no "ad spend").
- `klaviyo.roas` is always `0` (no spend to calculate ROAS against).
- `klaviyoCampaigns` and `klaviyoFlows` are separate top-level arrays under `campaigns`.
- `klaviyoDiagnostics` contains any error data for debugging.

---

## 7. Frontend Data Processing

### 7.1 Platform Totals Calculation

The frontend aggregates all campaign/flow data into summary totals:

```js
const platformTotals = useMemo(() => {
    const sums = {
        klaviyoCampaigns: { revenue: 0, orders: 0, spend: 0 },
        klaviyoFlows: { revenue: 0, orders: 0, spend: 0 }
    };

    const campaigns = apiData.campaigns || {};

    if (campaigns.klaviyoCampaigns) {
        campaigns.klaviyoCampaigns.forEach(c => {
            sums.klaviyoCampaigns.revenue += c.purchaseConversionValue || 0;
            sums.klaviyoCampaigns.orders += c.purchases || 0;
        });
    }
    if (campaigns.klaviyoFlows) {
        campaigns.klaviyoFlows.forEach(c => {
            sums.klaviyoFlows.revenue += c.purchaseConversionValue || 0;
            sums.klaviyoFlows.orders += c.purchases || 0;
        });
    }

    return sums;
}, [apiData]);
```

---

### 7.2 Klaviyo Report Card

The Klaviyo report card uses the `PlatformSummaryCard` component with a special `breakdown` prop.

**Props passed to the card**:
```jsx
<PlatformSummaryCard
  title="Klaviyo"
  revenue={platformTotals.klaviyoCampaigns.revenue + platformTotals.klaviyoFlows.revenue}
  orders={platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoFlows.orders}
  icon={Mail}
  theme={theme}
  platform="klaviyo"
  breakdown={{
      campaigns: platformTotals.klaviyoCampaigns,
      flows: platformTotals.klaviyoFlows
  }}
/>
```

**Card Visual Structure** (when `platform === 'klaviyo'`):
```
+----------------------------------+
| [Mail Icon]  Klaviyo             |
|                                  |
| TOTAL REVENUE                    |
| $4,750.50                        |
|                                  |
| -------------------------------- |
| Flows          $3,500.00         |
|                42 orders          |
| Campaigns      $1,250.50         |
|                15 orders          |
+----------------------------------+
```

**Styling**:
- Background: `bg-[#4B5563]` (gray-600, Klaviyo's brand gray)
- Border: `border-gray-600`
- Icon box: `bg-white/20`
- All text: white
- Labels: `text-gray-300`

**The card conditionally renders the split view only when `platform === 'klaviyo' && breakdown` is truthy**. Other platforms show a simpler Revenue + Orders layout.

---

### 7.3 Campaigns Table

Rendered using the shared `CampaignTable` component with `isKlaviyo={true}`:

```jsx
<CampaignTable
  data={apiData.campaigns.klaviyoCampaigns}
  theme={theme}
  isKlaviyo={true}
/>
```

**Columns for Klaviyo Campaigns** (`isKlaviyo && !isFlow`):
| Column | Data Key | Sortable | Default Sort |
|---|---|---|---|
| Campaign | `name` | Yes | - |
| Status | `status` | Yes | - |
| Send Date | `sendDate` | Yes | **Default: desc** |
| Orders | `purchases` | Yes | - |
| Revenue | `purchaseConversionValue` | Yes | - |

**Filtering**: Only rows where `purchaseConversionValue > 0 || purchases > 0` are shown:
```js
const filteredData = useMemo(() => {
    if (!data) return [];
    return isKlaviyo
       ? data.filter(row => row.purchaseConversionValue > 0 || row.purchases > 0)
       : data;
}, [data, isKlaviyo]);
```

**Status Rendering**:
- `"Sent"` -> blue badge
- `"Live"` / `"Active"` / `"Enabled"` -> green badge
- `"Paused"` -> yellow badge
- `"Archived"` -> gray badge

---

### 7.4 Flows Table

```jsx
<CampaignTable
  data={apiData.campaigns.klaviyoFlows}
  theme={theme}
  isKlaviyo={true}
  isFlow={true}
/>
```

**Columns for Flows** (`isKlaviyo && isFlow`):
| Column | Data Key | Sortable | Default Sort |
|---|---|---|---|
| Flow Name | `name` | Yes | - |
| Status | `status` | Yes | - |
| Updated | `updated` | Yes | **Default: desc** |
| Orders | `purchases` | Yes | - |
| Revenue | `purchaseConversionValue` | Yes | - |

Same filtering logic as campaigns (only rows with revenue or orders).

---

### 7.5 Chart Integration

Klaviyo data integrates into the "Performance Trends" chart via a toggle:

**Toggle State**:
```js
const [toggles, setToggles] = useState({
    facebook: true,
    google: false,
    pinterest: false,
    klaviyo: false  // Off by default
});
```

**When Klaviyo toggle is ON**:
- Revenue from `day.klaviyo.revenue` is added to the chart's revenue line.
- Conversions from `day.klaviyo.conversions` are added to the conversions bar.
- There is NO spend contribution (Klaviyo has no ad spend).
- ROAS is calculated using only paid platform spend (Klaviyo spend is excluded from ROAS calculation).

```js
if (toggles.klaviyo) {
    r += day.klaviyo?.revenue || 0;
    c += day.klaviyo?.conversions || 0;
}
```

**For the top-level totals** (header cards):
```js
if (toggles.klaviyo) {
    r += (platformTotals.klaviyoCampaigns.revenue + platformTotals.klaviyoFlows.revenue);
    c += (platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoCampaigns.orders);
    // NOTE: Known bug - second term should be klaviyoFlows.orders, not klaviyoCampaigns.orders again
}
```

---

## 8. Debug Mode: Single Campaign Trace

When `debug_campaign_id` query parameter is present, the API enters a special debug mode that traces revenue for a single campaign using the **Campaign Values Reports** API (different from the aggregate API).

### Step 1: Get Metrics (same as main flow)

### Step 2: Get Campaign Details

| Detail | Value |
|---|---|
| **Method** | `GET` |
| **Endpoint** | `https://a.klaviyo.com/api/campaigns/<campaignId>/` |

### Step 3: Get Revenue Report

| Detail | Value |
|---|---|
| **Method** | `POST` |
| **Endpoint** | `https://a.klaviyo.com/api/campaign-values-reports/` |

**Request Payload**:
```json
{
  "data": {
    "type": "campaign-values-report",
    "attributes": {
      "filter": "equals(campaign_id,'<campaignId>')",
      "timeframe": { "key": "all" },
      "statistics": ["conversion_value", "count"],
      "conversion_metric_id": "<salesId>"
    }
  }
}
```

**Response Schema**:
```json
{
  "data": {
    "attributes": {
      "results": [
        {
          "statistics": {
            "conversion_value": 1250.50,
            "count": 15
          }
        }
      ]
    }
  }
}
```

**Extracted Data**:
```js
const results = reportJson.data?.attributes?.results?.[0]?.statistics || {};
const revenue = results.conversion_value || 0;
const orders = results.count || 0;
```

---

## 9. Known Issues & Edge Cases

### Bug: Duplicate Order Count in Totals
In `page.js` line ~1799, the totals calculation has a copy-paste bug:
```js
c += (platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoCampaigns.orders);
// Should be:
c += (platformTotals.klaviyoCampaigns.orders + platformTotals.klaviyoFlows.orders);
```

### Message ID vs Campaign ID Confusion
The `$attributed_message` dimension returns MESSAGE IDs, which are different from campaign IDs. The resolution step (4.6) is critical. Without it, revenue cannot be mapped back to campaign names.

### 26-Character ID Heuristic
Unmapped message IDs are only created as "Unmapped Campaign" entries if `messageId.length === 26`. This is a heuristic based on Klaviyo's ID format and may break if Klaviyo changes their ID length.

### No Spend for Klaviyo
Klaviyo is treated as a zero-spend channel. It contributes to revenue and conversions but never to spend or ROAS calculations. The `klaviyo.roas` field in the trend data is always set to `0`.

### Campaign Status Normalization
Raw Klaviyo statuses are normalized with `charAt(0).toUpperCase() + slice(1).toLowerCase()`. This means `"SENT"` becomes `"Sent"`, `"draft"` becomes `"Draft"`, etc.

### Date Range Filtering
The metric aggregate filter uses:
- `greater-or-equal(datetime,<startDate>T00:00:00)` (inclusive start)
- `less-than(datetime,<endDate>T23:59:59)` (exclusive end, but effectively inclusive since it's 23:59:59)

### Safety Limit on Pagination
Maximum 10 pages per paginated request. For accounts with >1000 campaigns, some older campaigns may be missed. The aggregate API still captures their revenue, but the campaign metadata (name/status) would be unavailable, resulting in "Unmapped Campaign" entries.

### Flow Status Override
All flows that appear in the final list get `status: 'Live'` hardcoded, regardless of their actual Klaviyo status. This is because only "live" flows or flows with attributed revenue are included.

---

## Summary of All Klaviyo API Endpoints Used

| # | Method | Endpoint | Purpose |
|---|---|---|---|
| 1 | GET | `/api/metrics/` | Find "Placed Order" metric ID |
| 2 | POST | `/api/metric-aggregates/` | Campaign revenue (by `$attributed_message`) |
| 3 | POST | `/api/metric-aggregates/` | Flow revenue (by `$attributed_flow`) |
| 4 | GET | `/api/campaigns/?filter=equals(messages.channel,'email')` | Email campaign metadata |
| 5 | GET | `/api/campaigns/?filter=equals(messages.channel,'sms')` | SMS campaign metadata |
| 6 | GET | `/api/flows/?fields[flow]=name,status,updated` | Flow metadata |
| 7 | GET | `/api/campaign-messages/<id>/?include=campaign` | Resolve message ID -> campaign ID |
| 8 | GET | `/api/campaigns/<id>/` | Single campaign details (debug mode) |
| 9 | POST | `/api/campaign-values-reports/` | Single campaign revenue report (debug mode) |
