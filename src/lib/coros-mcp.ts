import { dbQuery, dbQueryOne } from './db';
import { decryptToken, encryptToken, generatePkcePair, randomId } from './crypto';
import { ingestActivities, type IncomingActivityInput } from './activity-sync';
import { toTaipeiDateFromIso } from './timezone';
import type { OAuthConnectionSummary } from './types';

export const DEFAULT_COROS_MCP_URL = 'https://mcp.coros.com/mcp';
const PROVIDER = 'coros_mcp';
const COROS_SCOPES = 'openid mcp.tools offline_access';

// Explicitly allow-list READ-ONLY COROS MCP tool patterns; NEVER invoke write/push workout tools!
const READ_ONLY_TOOL_PATTERN =
  /(get|list|fetch|read|query|history|activit|workout|training|health|sleep|summary|profile|metric|status)/i;
const FORBIDDEN_WRITE_TOOL_PATTERN =
  /(create|write|push|update|delete|save|plan|schedule|modify|upload|add|remove|set|edit)/i;

interface OAuthConnectionRow {
  id: string;
  owner_id: string;
  provider: string;
  encrypted_access_token: string | null;
  encrypted_refresh_token: string | null;
  token_expires_at: string | null;
  scopes: string | null;
  available_tools: string[];
  pkce_verifier_enc: string | null;
  oauth_state: string | null;
  dynamic_client_enc: string | null;
  status: 'disconnected' | 'connected' | 'expired' | 'error';
  last_sync_at: string | null;
  last_error: string | null;
}

interface DynamicClientRecord {
  client_id: string;
  client_secret?: string;
  redirect_uri: string;
  resource: string;
  mcp_endpoint: string;
  token_endpoint: string;
  authorization_endpoint: string;
  registered_at: string;
}

export function getCorosConfig() {
  const mcpUrl = process.env.COROS_MCP_URL?.trim() || DEFAULT_COROS_MCP_URL;
  const clientId = process.env.COROS_OAUTH_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.COROS_OAUTH_CLIENT_SECRET?.trim() || '';
  const redirectUri =
    process.env.COROS_OAUTH_REDIRECT_URI?.trim() ||
    `${process.env.NEXT_PUBLIC_APP_URL?.trim() || 'http://localhost:3000'}/api/coros/callback`;
  const authorizeUrl = process.env.COROS_OAUTH_AUTHORIZE_URL?.trim() || '';
  const tokenUrl = process.env.COROS_OAUTH_TOKEN_URL?.trim() || '';

  return {
    mcpUrl,
    clientId,
    clientSecret,
    redirectUri,
    authorizeUrl,
    tokenUrl,
    // COROS MCP supports RFC 7591 Dynamic Client Registration out of the box
    isConfigured: true,
  };
}

export function isReadOnlyCorosTool(toolName: string): boolean {
  if (FORBIDDEN_WRITE_TOOL_PATTERN.test(toolName)) return false;
  return READ_ONLY_TOOL_PATTERN.test(toolName);
}

export async function getCorosConnectionSummary(ownerId: string): Promise<OAuthConnectionSummary> {
  const cfg = getCorosConfig();
  const row = await dbQueryOne<OAuthConnectionRow>(
    `SELECT * FROM oauth_connections WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );

  if (!row) {
    return {
      provider: PROVIDER,
      status: 'disconnected',
      scopes: null,
      available_tools: [],
      token_expires_at: null,
      last_sync_at: null,
      last_error: null,
      oauth_configured: cfg.isConfigured,
      mcp_endpoint: cfg.mcpUrl,
    };
  }

  let status = row.status;
  if (status === 'connected' && row.token_expires_at) {
    const exp = new Date(row.token_expires_at).getTime();
    if (!Number.isNaN(exp) && exp < Date.now() && !row.encrypted_refresh_token) {
      status = 'expired';
    }
  }

  return {
    provider: PROVIDER,
    status,
    scopes: row.scopes,
    available_tools: Array.isArray(row.available_tools) ? row.available_tools : [],
    token_expires_at: row.token_expires_at,
    last_sync_at: row.last_sync_at,
    last_error: row.last_error,
    oauth_configured: cfg.isConfigured,
    mcp_endpoint: cfg.mcpUrl,
  };
}

export interface CorosOAuthMetadata {
  resource: string;
  mcp_endpoint: string;
  authorization_endpoint: string | null;
  token_endpoint: string | null;
  registration_endpoint: string | null;
  scopes_supported: string[];
  error?: string;
}

/**
 * Discovers OAuth 2.0 metadata from the COROS MCP origin (RFC 9728 / RFC 8414).
 */
export async function discoverCorosOAuthMetadata(): Promise<CorosOAuthMetadata> {
  const cfg = getCorosConfig();
  if (cfg.authorizeUrl && cfg.tokenUrl) {
    return {
      resource: cfg.mcpUrl,
      mcp_endpoint: cfg.mcpUrl,
      authorization_endpoint: cfg.authorizeUrl,
      token_endpoint: cfg.tokenUrl,
      registration_endpoint: null,
      scopes_supported: COROS_SCOPES.split(' '),
    };
  }

  try {
    const mcpOrigin = new URL(cfg.mcpUrl).origin;
    const mcpPath = new URL(cfg.mcpUrl).pathname.replace(/\/$/, '');

    // RFC 9728 protected resource discovery (try path-specific first, then origin root)
    let resource = cfg.mcpUrl;
    let authServerOrigin = mcpOrigin;
    let scopesSupported = COROS_SCOPES.split(' ');

    for (const prPath of [
      `${mcpOrigin}/.well-known/oauth-protected-resource${mcpPath}`,
      `${mcpOrigin}/.well-known/oauth-protected-resource`,
    ]) {
      const prRes = await fetch(prPath, { signal: AbortSignal.timeout(8000) });
      if (prRes.ok) {
        const prData = (await prRes.json()) as {
          resource?: string;
          authorization_servers?: string[];
          scopes_supported?: string[];
        };
        if (prData.resource) resource = prData.resource;
        if (prData.authorization_servers?.[0]) {
          authServerOrigin = prData.authorization_servers[0].replace(/\/$/, '');
        }
        if (Array.isArray(prData.scopes_supported) && prData.scopes_supported.length > 0) {
          scopesSupported = prData.scopes_supported;
        }
        break;
      }
    }

    const asRes = await fetch(`${authServerOrigin}/.well-known/oauth-authorization-server`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!asRes.ok) {
      return {
        resource,
        mcp_endpoint: resource.endsWith('/mcp') ? resource : cfg.mcpUrl,
        authorization_endpoint: null,
        token_endpoint: null,
        registration_endpoint: null,
        scopes_supported: scopesSupported,
        error: `無法自動探索 COROS OAuth 端點（HTTP ${asRes.status}）`,
      };
    }

    const asData = (await asRes.json()) as {
      authorization_endpoint?: string;
      token_endpoint?: string;
      registration_endpoint?: string;
      scopes_supported?: string[];
    };

    return {
      resource,
      mcp_endpoint: resource.endsWith('/mcp') ? resource : `${authServerOrigin}/mcp`,
      authorization_endpoint: asData.authorization_endpoint ?? null,
      token_endpoint: asData.token_endpoint ?? null,
      registration_endpoint: asData.registration_endpoint ?? null,
      scopes_supported: asData.scopes_supported ?? scopesSupported,
    };
  } catch (err) {
    return {
      resource: cfg.mcpUrl,
      mcp_endpoint: cfg.mcpUrl,
      authorization_endpoint: null,
      token_endpoint: null,
      registration_endpoint: null,
      scopes_supported: COROS_SCOPES.split(' '),
      error: err instanceof Error ? err.message : '連線至 COROS MCP 探索端點失敗',
    };
  }
}

function readDynamicClient(row: OAuthConnectionRow | null): DynamicClientRecord | null {
  if (!row?.dynamic_client_enc) return null;
  try {
    return JSON.parse(decryptToken(row.dynamic_client_enc)) as DynamicClientRecord;
  } catch {
    return null;
  }
}

/**
 * Resolves OAuth client credentials: uses explicit env vars if configured,
 * otherwise performs RFC 7591 Dynamic Client Registration against COROS MCP.
 */
async function ensureCorosClient(
  ownerId: string,
  meta: CorosOAuthMetadata
): Promise<{ client: DynamicClientRecord } | { error: string }> {
  const cfg = getCorosConfig();
  if (!meta.authorization_endpoint || !meta.token_endpoint) {
    return { error: meta.error || '無法取得 COROS OAuth 授權端點' };
  }

  if (cfg.clientId) {
    return {
      client: {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret || undefined,
        redirect_uri: cfg.redirectUri,
        resource: meta.resource,
        mcp_endpoint: meta.mcp_endpoint,
        token_endpoint: meta.token_endpoint,
        authorization_endpoint: meta.authorization_endpoint,
        registered_at: new Date().toISOString(),
      },
    };
  }

  const row = await dbQueryOne<OAuthConnectionRow>(
    `SELECT * FROM oauth_connections WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );
  const existing = readDynamicClient(row);
  if (
    existing &&
    existing.redirect_uri === cfg.redirectUri &&
    existing.authorization_endpoint === meta.authorization_endpoint
  ) {
    return { client: existing };
  }

  if (!meta.registration_endpoint) {
    return {
      error:
        'COROS OAuth 端點未提供動態註冊，請於環境變數設定 COROS_OAUTH_CLIENT_ID。',
    };
  }

  try {
    const regRes = await fetch(meta.registration_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_name: 'Personal Triathlon Training Log',
        redirect_uris: [cfg.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: COROS_SCOPES,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!regRes.ok) {
      const errBody = await regRes.text().catch(() => '');
      return {
        error: `COROS 動態註冊 OAuth 用戶端失敗（HTTP ${regRes.status}）${errBody ? `：${errBody.slice(0, 120)}` : ''}`,
      };
    }

    const regJson = (await regRes.json()) as {
      client_id?: string;
      client_secret?: string;
    };
    if (!regJson.client_id) {
      return { error: 'COROS 動態註冊未回傳 client_id' };
    }

    const client: DynamicClientRecord = {
      client_id: regJson.client_id,
      client_secret: regJson.client_secret || undefined,
      redirect_uri: cfg.redirectUri,
      resource: meta.resource,
      mcp_endpoint: meta.mcp_endpoint,
      token_endpoint: meta.token_endpoint,
      authorization_endpoint: meta.authorization_endpoint,
      registered_at: new Date().toISOString(),
    };
    return { client };
  } catch (err) {
    return {
      error: `COROS 動態註冊連線失敗：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function startCorosOAuthFlow(ownerId: string): Promise<{
  authorizeUrl?: string;
  error?: string;
}> {
  const meta = await discoverCorosOAuthMetadata();
  const resolved = await ensureCorosClient(ownerId, meta);
  if ('error' in resolved) {
    return { error: resolved.error };
  }

  const { client } = resolved;
  const { verifier, challenge } = generatePkcePair();
  const state = randomId('coros_st');
  const encryptedVerifier = encryptToken(verifier);
  const encryptedClient = encryptToken(JSON.stringify(client));

  await dbQuery(
    `INSERT INTO oauth_connections (id, owner_id, provider, pkce_verifier_enc, oauth_state, dynamic_client_enc, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'disconnected')
     ON CONFLICT (owner_id, provider)
     DO UPDATE SET pkce_verifier_enc = $4, oauth_state = $5, dynamic_client_enc = $6, last_error = NULL, updated_at = NOW()`,
    [randomId('oauth'), ownerId, PROVIDER, encryptedVerifier, state, encryptedClient]
  );

  const scopeStr = meta.scopes_supported.length > 0 ? meta.scopes_supported.join(' ') : COROS_SCOPES;
  const url = new URL(client.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', client.client_id);
  url.searchParams.set('redirect_uri', client.redirect_uri);
  url.searchParams.set('scope', scopeStr);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('resource', client.resource);

  return { authorizeUrl: url.toString() };
}

/**
 * Parses either application/json or text/event-stream (Streamable HTTP SSE) MCP response.
 */
async function parseMcpResponse(res: Response): Promise<Record<string, unknown>> {
  const ct = res.headers.get('content-type') || '';
  const text = await res.text();
  if (ct.includes('text/event-stream') || text.startsWith('event:') || text.startsWith('data:')) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]) as Record<string, unknown>;
      } catch {
        continue;
      }
    }
    return {};
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function openMcpSession(mcpEndpoint: string, accessToken: string): Promise<string | null> {
  const res = await fetch(mcpEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'triathlon-training-log', version: '1.0.0' },
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`MCP initialize 失敗（HTTP ${res.status}）`);
  }
  const sessionId = res.headers.get('mcp-session-id');

  // Send notifications/initialized per MCP Streamable HTTP spec
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${accessToken}`,
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;

  await fetch(mcpEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});

  return sessionId;
}

async function listCorosReadOnlyTools(
  mcpEndpoint: string,
  accessToken: string
): Promise<{ readOnlyTools: string[]; sessionId: string | null }> {
  try {
    const sessionId = await openMcpSession(mcpEndpoint, accessToken);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;

    const res = await fetch(mcpEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { readOnlyTools: [], sessionId };

    const data = (await parseMcpResponse(res)) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const allTools = data.result?.tools?.map((t) => t.name) ?? [];
    return {
      readOnlyTools: allTools.filter(isReadOnlyCorosTool),
      sessionId,
    };
  } catch {
    return { readOnlyTools: [], sessionId: null };
  }
}

export async function completeCorosOAuthCallback(
  ownerId: string,
  code: string,
  state: string
): Promise<{ ok: boolean; error?: string }> {
  const row = await dbQueryOne<OAuthConnectionRow>(
    `SELECT * FROM oauth_connections WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );

  if (!row || !row.oauth_state || row.oauth_state !== state || !row.pkce_verifier_enc) {
    return { ok: false, error: 'OAuth state 驗證失敗，請重新發起授權' };
  }

  const client = readDynamicClient(row);
  if (!client) {
    return { ok: false, error: '找不到暫存的 OAuth 用戶端資訊，請重新授權' };
  }

  const verifier = decryptToken(row.pkce_verifier_enc);
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: client.redirect_uri,
    client_id: client.client_id,
    code_verifier: verifier,
    resource: client.resource,
  });
  if (client.client_secret) {
    body.set('client_secret', client.client_secret);
  }

  try {
    const res = await fetch(client.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const msg = `COROS OAuth 交換權杖失敗（HTTP ${res.status}）${errText ? `：${errText.slice(0, 100)}` : ''}`;
      await dbQuery(
        `UPDATE oauth_connections SET status = 'error', last_error = $1, updated_at = NOW()
         WHERE owner_id = $2 AND provider = $3`,
        [msg, ownerId, PROVIDER]
      );
      return { ok: false, error: msg };
    }

    const tokenJson = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    const expiresAt = tokenJson.expires_in
      ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const { readOnlyTools } = await listCorosReadOnlyTools(
      client.mcp_endpoint,
      tokenJson.access_token
    );

    await dbQuery(
      `UPDATE oauth_connections
       SET encrypted_access_token = $1,
           encrypted_refresh_token = $2,
           token_expires_at = $3,
           scopes = $4,
           available_tools = $5::jsonb,
           pkce_verifier_enc = NULL,
           oauth_state = NULL,
           status = 'connected',
           last_error = NULL,
           updated_at = NOW()
       WHERE owner_id = $6 AND provider = $7`,
      [
        encryptToken(tokenJson.access_token),
        tokenJson.refresh_token ? encryptToken(tokenJson.refresh_token) : null,
        expiresAt,
        tokenJson.scope ?? COROS_SCOPES,
        JSON.stringify(readOnlyTools),
        ownerId,
        PROVIDER,
      ]
    );

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OAuth 授權過程發生錯誤';
    await dbQuery(
      `UPDATE oauth_connections SET status = 'error', last_error = $1, updated_at = NOW()
       WHERE owner_id = $2 AND provider = $3`,
      [msg, ownerId, PROVIDER]
    );
    return { ok: false, error: msg };
  }
}

async function refreshCorosAccessToken(
  ownerId: string,
  row: OAuthConnectionRow
): Promise<string | null> {
  if (!row.encrypted_refresh_token) return null;
  const client = readDynamicClient(row);
  if (!client) return null;

  try {
    const refreshToken = decryptToken(row.encrypted_refresh_token);
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: client.client_id,
      resource: client.resource,
    });
    if (client.client_secret) {
      body.set('client_secret', client.client_secret);
    }

    const res = await fetch(client.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const expiresAt = new Date(Date.now() + (json.expires_in ?? 2592000) * 1000).toISOString();

    await dbQuery(
      `UPDATE oauth_connections
       SET encrypted_access_token = $1,
           encrypted_refresh_token = COALESCE($2, encrypted_refresh_token),
           token_expires_at = $3,
           status = 'connected',
           last_error = NULL,
           updated_at = NOW()
       WHERE owner_id = $4 AND provider = $5`,
      [
        encryptToken(json.access_token),
        json.refresh_token ? encryptToken(json.refresh_token) : null,
        expiresAt,
        ownerId,
        PROVIDER,
      ]
    );
    return json.access_token;
  } catch {
    return null;
  }
}

export function mapCorosSportTypeCode(code: number | null, labelText = ''): string {
  if (code !== null) {
    if (code >= 100 && code <= 106) return 'run';
    if ((code >= 200 && code <= 205) || code === 299) return 'bike';
    if (code === 300) return 'pool';
    if (code === 301) return 'open_water';
    if ((code >= 400 && code <= 402) || code === 9901) return 'strength';
    if (code >= 10000 && code <= 10003) return 'triathlon';
  }
  const low = labelText.toLowerCase();
  if (low.includes('open water')) return 'open_water';
  if (low.includes('swim') || low.includes('pool')) return 'pool';
  if (low.includes('bike') || low.includes('cycling') || low.includes('ride')) return 'bike';
  if (low.includes('run') || low.includes('track')) return 'run';
  if (low.includes('strength') || low.includes('gym')) return 'strength';
  if (low.includes('triathlon') || low.includes('multisport')) return 'triathlon';
  return 'other';
}

function parseDurationToMinutes(text: string): number | null {
  const parts = text.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) {
    return Math.round(parts[0] * 60 + parts[1] + parts[2] / 60);
  }
  if (parts.length === 2) {
    return Math.round(parts[0] + parts[1] / 60);
  }
  return null;
}

/**
 * Parses COROS MCP `querySportRecords` text output into de-identified IncomingActivityInput records.
 * Explicitly strips GPS coordinates and location text for privacy.
 */
export function parseCorosSportRecordsText(rawContent: string, fallbackDate: string): IncomingActivityInput[] {
  let text = rawContent.trim();
  // Unwrap JSON-quoted text if COROS returns a JSON string inside text content
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const unwrapped = JSON.parse(text);
      if (typeof unwrapped === 'string') text = unwrapped;
    } catch {
      // keep raw text
    }
  }

  // Also support structured JSON arrays if COROS ever returns JSON directly
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown> | Array<Record<string, unknown>>;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.activities)
          ? (parsed.activities as Array<Record<string, unknown>>)
          : Array.isArray(parsed.workouts)
            ? (parsed.workouts as Array<Record<string, unknown>>)
            : Array.isArray(parsed.data)
              ? (parsed.data as Array<Record<string, unknown>>)
              : [];
      if (list.length > 0) {
        return list
          .filter((item) => item.id || item.external_id || item.labelId)
          .map((item) => {
            const extId = String(item.external_id ?? item.labelId ?? item.id);
            const sportCode = typeof item.sportType === 'number' ? item.sportType : null;
            const startTs = Number(item.startTimestamp ?? 0);
            const endTs = Number(item.endTimestamp ?? 0);
            const startIso =
              startTs > 0
                ? new Date(startTs * 1000).toISOString()
                : typeof item.start_time === 'string'
                  ? item.start_time
                  : null;
            const endIso =
              endTs > 0
                ? new Date(endTs * 1000).toISOString()
                : typeof item.end_time === 'string'
                  ? item.end_time
                  : null;
            const dateStr =
              typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
                ? item.date
                : startIso
                  ? toTaipeiDateFromIso(startIso)
                  : fallbackDate;
            const durSec = Number(item.duration_seconds ?? item.totalTime ?? item.total_time ?? 0);
            const minutes =
              typeof item.minutes === 'number'
                ? Math.round(item.minutes)
                : durSec > 0
                  ? Math.round(durSec / 60)
                  : null;
            return {
              external_id: extId,
              parent_external_id: item.parent_id ? String(item.parent_id) : null,
              is_multisport_parent: sportCode !== null && sportCode >= 10000 && sportCode <= 10003,
              date: dateStr,
              started_at: startIso,
              ended_at: endIso,
              type: mapCorosSportTypeCode(sportCode, String(item.sport_type ?? item.type ?? '')),
              title: typeof item.name === 'string' ? item.name : null,
              minutes,
              distance_m:
                typeof item.distance_m === 'number'
                  ? Math.round(item.distance_m)
                  : typeof item.distance === 'number'
                    ? Math.round(item.distance)
                    : null,
              avg_hr: typeof item.avg_hr === 'number' ? Math.round(item.avg_hr) : null,
              avg_power: typeof item.avg_power === 'number' ? Math.round(item.avg_power) : null,
              rpe: typeof item.rpe === 'number' ? Math.round(item.rpe) : null,
              raw_summary: {
                sport_type_code: sportCode,
                source_tool: 'querySportRecords',
              },
            };
          });
      }
    } catch {
      // fall through to text block parser
    }
  }

  // Parse COROS numbered text records:
  // "1. Cycling — 2026-12-30\n   ...\n   LabelId: 123 | SportType: 200"
  const blocks = text.split(/\n(?=\d+\.\s+)/);
  const results: IncomingActivityInput[] = [];

  for (const block of blocks) {
    const headerMatch = block.match(/^\d+\.\s+(.+?)\s+[—–-]\s+(\d{4}-\d{2}-\d{2})/);
    if (!headerMatch) continue;

    const sportLabel = headerMatch[1].trim();
    const headerDate = headerMatch[2];

    const labelIdMatch = block.match(/LabelId:\s*([A-Za-z0-9_-]+)/i);
    if (!labelIdMatch) continue;
    const externalId = labelIdMatch[1];

    const sportTypeMatch = block.match(/SportType:\s*(\d+)/i);
    const sportCode = sportTypeMatch ? Number(sportTypeMatch[1]) : null;
    const normalizedType = mapCorosSportTypeCode(sportCode, sportLabel);

    const startTsMatch = block.match(/startTimestamp=(\d+)/i);
    const endTsMatch = block.match(/endTimestamp=(\d+)/i);
    const startedAt = startTsMatch ? new Date(Number(startTsMatch[1]) * 1000).toISOString() : null;
    const endedAt = endTsMatch ? new Date(Number(endTsMatch[1]) * 1000).toISOString() : null;

    const activityDate = startedAt ? toTaipeiDateFromIso(startedAt) : headerDate || fallbackDate;

    const durMatch = block.match(/Duration:\s*([0-9:]+)/i);
    let minutes = durMatch ? parseDurationToMinutes(durMatch[1]) : null;
    if (minutes === null && startTsMatch && endTsMatch) {
      const diffSec = Number(endTsMatch[1]) - Number(startTsMatch[1]);
      if (diffSec > 0) minutes = Math.round(diffSec / 60);
    }

    let distanceM: number | null = null;
    const distKmMatch = block.match(/Distance:\s*([0-9.]+)\s*km\b/i);
    const distMMatch = block.match(/Distance:\s*([0-9.]+)\s*m\b/i);
    if (distKmMatch) {
      distanceM = Math.round(Number(distKmMatch[1]) * 1000);
    } else if (distMMatch) {
      distanceM = Math.round(Number(distMMatch[1]));
    }

    const hrMatch = block.match(/Avg HR:\s*(\d+)\s*bpm/i);
    const avgHr = hrMatch ? Number(hrMatch[1]) : null;

    const powerMatch = block.match(/(?:Avg\s*)?Power:\s*(\d+)\s*W\b/i);
    const avgPower = powerMatch ? Number(powerMatch[1]) : null;

    results.push({
      external_id: externalId,
      parent_external_id: null,
      is_multisport_parent: sportCode !== null && sportCode >= 10000 && sportCode <= 10003,
      date: activityDate,
      started_at: startedAt,
      ended_at: endedAt,
      type: normalizedType,
      title: sportLabel,
      minutes,
      distance_m: distanceM,
      avg_hr: avgHr,
      avg_power: avgPower,
      rpe: null,
      // Explicitly omit Location & Start Coordinates (GPS) from stored summary
      raw_summary: {
        sport_label: sportLabel,
        sport_type_code: sportCode,
        source_tool: 'querySportRecords',
      },
    });
  }

  return results;
}

export interface CorosSyncResult {
  status: 'synced' | 'not_connected' | 'expired' | 'failed';
  inserted: number;
  skippedDuplicates: number;
  message: string;
}

/**
 * Pulls recent workouts from COROS MCP in strictly read-only mode.
 * If COROS is disconnected, expired, or unreachable, returns cleanly so daily analysis can still run!
 */
export async function syncCorosActivities(
  ownerId: string,
  startDate: string,
  endDate: string,
  options?: { simulateFailure?: boolean }
): Promise<CorosSyncResult> {
  if (options?.simulateFailure) {
    return {
      status: 'failed',
      inserted: 0,
      skippedDuplicates: 0,
      message: '模擬同步中斷：COROS MCP 服務暫時無回應，系統將改以已存紀錄進行分析。',
    };
  }

  const row = await dbQueryOne<OAuthConnectionRow>(
    `SELECT * FROM oauth_connections WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );

  if (!row || !row.encrypted_access_token || row.status === 'disconnected') {
    return {
      status: 'not_connected',
      inserted: 0,
      skippedDuplicates: 0,
      message: '尚未授權 COROS MCP，維持以已存紀錄與 CSV／手填資料分析。',
    };
  }

  let accessToken: string;
  try {
    accessToken = decryptToken(row.encrypted_access_token);
  } catch {
    await dbQuery(
      `UPDATE oauth_connections SET status = 'expired', last_error = '憑證解密失敗，請重新授權', updated_at = NOW()
       WHERE owner_id = $1 AND provider = $2`,
      [ownerId, PROVIDER]
    );
    return {
      status: 'expired',
      inserted: 0,
      skippedDuplicates: 0,
      message: 'COROS 憑證無效或已過期，請至同步頁重新授權。',
    };
  }

  if (
    row.token_expires_at &&
    new Date(row.token_expires_at).getTime() < Date.now() + 5 * 60 * 1000
  ) {
    const refreshed = await refreshCorosAccessToken(ownerId, row);
    if (!refreshed) {
      await dbQuery(
        `UPDATE oauth_connections SET status = 'expired', last_error = '權杖已到期且自動續期失敗，請重新連接 COROS', updated_at = NOW()
         WHERE owner_id = $1 AND provider = $2`,
        [ownerId, PROVIDER]
      );
      return {
        status: 'expired',
        inserted: 0,
        skippedDuplicates: 0,
        message: 'COROS 授權已到期，請重新登入授權；系統將照常分析已存紀錄。',
      };
    }
    accessToken = refreshed;
  }

  const client = readDynamicClient(row);
  const mcpEndpoint = client?.mcp_endpoint || getCorosConfig().mcpUrl;

  try {
    const { readOnlyTools, sessionId } = await listCorosReadOnlyTools(mcpEndpoint, accessToken);
    if (readOnlyTools.length > 0) {
      await dbQuery(
        `UPDATE oauth_connections SET available_tools = $1::jsonb, updated_at = NOW()
         WHERE owner_id = $2 AND provider = $3`,
        [JSON.stringify(readOnlyTools), ownerId, PROVIDER]
      );
    }

    const candidateTools =
      readOnlyTools.length > 0
        ? readOnlyTools
        : (Array.isArray(row.available_tools) ? row.available_tools : []).filter(isReadOnlyCorosTool);

    const workoutTool =
      candidateTools.find((t) => t === 'querySportRecords') ??
      candidateTools.find((t) => /(sportrecords|activit|workout|history)/i.test(t)) ??
      'querySportRecords';

    if (!isReadOnlyCorosTool(workoutTool)) {
      return {
        status: 'failed',
        inserted: 0,
        skippedDuplicates: 0,
        message: '安全檢查拒絕非唯讀工具呼叫。',
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;

    const toolArgs =
      workoutTool === 'querySportRecords'
        ? {
            startDate: startDate.replace(/-/g, ''),
            endDate: endDate.replace(/-/g, ''),
            limit: 30,
          }
        : { start_date: startDate, end_date: endDate };

    const res = await fetch(mcpEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: workoutTool,
          arguments: toolArgs,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 401) {
      await dbQuery(
        `UPDATE oauth_connections SET status = 'expired', last_error = 'COROS 回傳 401，請重新授權', updated_at = NOW()
         WHERE owner_id = $1 AND provider = $2`,
        [ownerId, PROVIDER]
      );
      return {
        status: 'expired',
        inserted: 0,
        skippedDuplicates: 0,
        message: 'COROS 授權已失效，請重新連線。',
      };
    }

    if (!res.ok) {
      throw new Error(`COROS MCP 回傳錯誤狀態 HTTP ${res.status}`);
    }

    const payload = (await parseMcpResponse(res)) as {
      result?: { content?: Array<{ type: string; text?: string }>; structuredContent?: unknown };
    };

    const rawText = payload.result?.content?.find((c) => c.type === 'text')?.text ?? '';
    const incoming = rawText ? parseCorosSportRecordsText(rawText, endDate) : [];

    const ingest = await ingestActivities(ownerId, 'coros_mcp', incoming);

    await dbQuery(
      `UPDATE oauth_connections SET last_sync_at = NOW(), last_error = NULL, updated_at = NOW()
       WHERE owner_id = $1 AND provider = $2`,
      [ownerId, PROVIDER]
    );

    return {
      status: 'synced',
      inserted: ingest.inserted,
      skippedDuplicates: ingest.skippedDuplicates,
      message: `COROS 同步完成（使用工具 ${workoutTool}）：新增 ${ingest.inserted} 筆待確認活動，略過 ${ingest.skippedDuplicates} 筆重複活動。`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'COROS 同步中斷';
    await dbQuery(
      `UPDATE oauth_connections SET last_error = $1, updated_at = NOW()
       WHERE owner_id = $2 AND provider = $3`,
      [msg, ownerId, PROVIDER]
    );
    return {
      status: 'failed',
      inserted: 0,
      skippedDuplicates: 0,
      message: `COROS 同步中斷（${msg}），系統將改以已存紀錄繼續分析。`,
    };
  }
}

export async function inspectCorosReadOnlyTools(ownerId: string): Promise<
  Array<{ name: string; description?: string; inputSchema?: unknown }>
> {
  const row = await dbQueryOne<OAuthConnectionRow>(
    `SELECT * FROM oauth_connections WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );
  if (!row || !row.encrypted_access_token) return [];
  const accessToken = decryptToken(row.encrypted_access_token);
  const client = readDynamicClient(row);
  const mcpEndpoint = client?.mcp_endpoint || getCorosConfig().mcpUrl;
  const sessionId = await openMcpSession(mcpEndpoint, accessToken);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${accessToken}`,
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;

  const res = await fetch(mcpEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return [];
  const data = (await parseMcpResponse(res)) as {
    result?: { tools?: Array<{ name: string; description?: string; inputSchema?: unknown }> };
  };
  return (data.result?.tools ?? []).filter((t) => isReadOnlyCorosTool(t.name));
}

export async function disconnectCoros(ownerId: string): Promise<void> {
  await dbQuery(
    `UPDATE oauth_connections
     SET encrypted_access_token = NULL,
         encrypted_refresh_token = NULL,
         token_expires_at = NULL,
         pkce_verifier_enc = NULL,
         oauth_state = NULL,
         status = 'disconnected',
         last_error = NULL,
         updated_at = NOW()
     WHERE owner_id = $1 AND provider = $2`,
    [ownerId, PROVIDER]
  );
}
