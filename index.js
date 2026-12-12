#!/usr/bin/env node
'use strict';
/*
 * Play Rockets MCP stdio bridge.
 *
 * Reads newline-delimited JSON-RPC 2.0 messages on stdin (the MCP stdio transport), forwards each one to the
 * live Streamable HTTP endpoint configured in package.json ("playrockets.endpoint"), and writes every JSON-RPC
 * response back to stdout, one message per line. stdout carries protocol messages only; diagnostics go to stderr.
 *
 * Zero dependencies. Requires Node.js 18+ (global fetch).
 *
 * Environment:
 *   PLAYROCKETS_API_KEY      optional, sent as X-API-Key (paid tools, closed-loop Stripe key)
 *   X_PAYMENT_PROOF          optional, x402 proof (Base USDC tx hash or Solana signature), sent in the
 *                            service's payment header (package.json "playrockets.paymentHeader")
 *   PLAYROCKETS_MCP_URL      optional, override the endpoint (testing / staging)
 *   PLAYROCKETS_MCP_TIMEOUT_MS  optional, per-request timeout in ms (default 120000)
 *   PLAYROCKETS_MCP_DEBUG    optional, "1" logs traffic summaries to stderr
 */

const path = require('path');
const pkg = require(path.join(__dirname, 'package.json'));

const CONFIG = pkg.playrockets || {};
const ENDPOINT = process.env.PLAYROCKETS_MCP_URL || CONFIG.endpoint;
const PAYMENT_HEADER = CONFIG.paymentHeader || 'X-Payment-Proof';
const USER_AGENT = 'PlayRockets-MCP-Bridge/1.0';
const TIMEOUT_MS = Number(process.env.PLAYROCKETS_MCP_TIMEOUT_MS) > 0 ? Number(process.env.PLAYROCKETS_MCP_TIMEOUT_MS) : 120000;
const DEBUG = process.env.PLAYROCKETS_MCP_DEBUG === '1';

let sessionId = null;
let protocolVersion = null;
let initGate = null; // resolves once an in-flight initialize has finished (session id captured)
const inflight = new Set();

function log(...args) {
  process.stderr.write(`[${pkg.name}] ${args.join(' ')}\n`);
}

function debug(...args) {
  if (DEBUG) log(...args);
}

function emit(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function isRequest(msg) {
  return msg && typeof msg === 'object' && typeof msg.method === 'string' && msg.id !== undefined && msg.id !== null;
}

function requestIds(payload) {
  const list = Array.isArray(payload) ? payload : [payload];
  return list.filter(isRequest).map((m) => m.id);
}

function errorFor(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id, error };
}

function buildHeaders() {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'User-Agent': USER_AGENT,
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  if (protocolVersion) headers['MCP-Protocol-Version'] = protocolVersion;
  const apiKey = (process.env.PLAYROCKETS_API_KEY || '').trim();
  if (apiKey) headers['X-API-Key'] = apiKey;
  const proof = (process.env.X_PAYMENT_PROOF || '').trim();
  if (proof) headers[PAYMENT_HEADER] = proof;
  return headers;
}

function emitParsed(value, pendingIds) {
  const list = Array.isArray(value) ? value : [value];
  for (const item of list) {
    if (!item || typeof item !== 'object' || item.jsonrpc !== '2.0') continue;
    if (item.id !== undefined && item.id !== null) pendingIds.delete(item.id);
    if (item.result && typeof item.result.protocolVersion === 'string') protocolVersion = item.result.protocolVersion;
    emit(item);
  }
}

async function readSse(response, pendingIds) {
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  const flush = () => {
    if (!data.length) return;
    const text = data.join('\n');
    data = [];
    try {
      emitParsed(JSON.parse(text), pendingIds);
    } catch (err) {
      debug('ignoring non-JSON SSE event:', text.slice(0, 200));
    }
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.search(/\r?\n/)) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + (buffer[idx] === '\r' ? 2 : 1));
      if (line === '') flush();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!pendingIds.size && !data.length) break; // every request answered; do not hold the stream open
  }
  if (buffer.startsWith('data:')) data.push(buffer.slice(5).replace(/^ /, ''));
  flush();
}

async function forward(payload) {
  const pendingIds = new Set(requestIds(payload));
  const isInit = !Array.isArray(payload) && payload.method === 'initialize';
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err && err.name === 'TimeoutError' ? `timed out after ${TIMEOUT_MS} ms` : String(err && err.message || err);
    for (const id of pendingIds) emit(errorFor(id, -32603, `Upstream ${ENDPOINT} unreachable: ${reason}`));
    return;
  }

  const sid = response.headers.get('mcp-session-id');
  if (sid && (isInit || !sessionId)) sessionId = sid;
  if (response.status === 404 && sessionId && !isInit) {
    debug('session expired upstream; the client must re-initialize');
    sessionId = null;
  }
  debug(`${response.status} ${response.headers.get('content-type') || '-'} for`, JSON.stringify(payload).slice(0, 120));

  const type = (response.headers.get('content-type') || '').toLowerCase();
  if (type.includes('text/event-stream') && response.body) {
    await readSse(response, pendingIds);
  } else {
    const text = await response.text();
    if (text.trim()) {
      try {
        emitParsed(JSON.parse(text), pendingIds);
      } catch (err) {
        debug('non-JSON body:', text.slice(0, 200));
      }
    }
    if (pendingIds.size) {
      const data = { status: response.status, body: text.slice(0, 2000) };
      const paymentRequired = response.headers.get('x-payment-required');
      if (paymentRequired) data.paymentRequired = paymentRequired;
      const message = response.status === 402
        ? 'Payment required: set PLAYROCKETS_API_KEY or X_PAYMENT_PROOF and retry'
        : `Upstream HTTP ${response.status}`;
      for (const id of pendingIds) emit(errorFor(id, response.status === 402 ? -32002 : -32603, message, data));
      pendingIds.clear();
    }
  }
  for (const id of pendingIds) emit(errorFor(id, -32603, 'Upstream stream ended without a response'));
}

function dispatch(payload) {
  const isInit = !Array.isArray(payload) && payload && payload.method === 'initialize';
  let task;
  if (isInit) {
    task = forward(payload);
    initGate = task.catch(() => {});
  } else {
    const gate = initGate;
    task = gate ? gate.then(() => forward(payload)) : forward(payload);
  }
  const tracked = task.catch((err) => log('forward failed:', err && err.stack || err));
  inflight.add(tracked);
  tracked.finally(() => inflight.delete(tracked));
}

function handleLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch (err) {
    emit(errorFor(null, -32700, 'Parse error: stdin line is not valid JSON'));
    return;
  }
  if (payload === null || typeof payload !== 'object' || (Array.isArray(payload) && !payload.length)) {
    emit(errorFor(null, -32600, 'Invalid Request'));
    return;
  }
  dispatch(payload);
}

function usage() {
  return [
    `${pkg.name} ${pkg.version} - stdio bridge to ${CONFIG.endpoint}`,
    '',
    'Usage: npx -y ' + pkg.name + '   (speaks MCP over stdio; configure it as a stdio server in your MCP client)',
    '',
    'Environment:',
    '  PLAYROCKETS_API_KEY        optional X-API-Key for paid tools',
    `  X_PAYMENT_PROOF            optional x402 proof, sent as ${PAYMENT_HEADER}`,
    '  PLAYROCKETS_MCP_URL        optional endpoint override',
    '  PLAYROCKETS_MCP_TIMEOUT_MS optional per-request timeout (default 120000)',
    '  PLAYROCKETS_MCP_DEBUG=1    log traffic summaries to stderr',
  ].join('\n');
}

function main() {
  const arg = process.argv[2];
  if (arg === '--version' || arg === '-v') {
    process.stdout.write(pkg.version + '\n');
    return;
  }
  if (arg === '--help' || arg === '-h') {
    process.stdout.write(usage() + '\n');
    return;
  }
  if (!ENDPOINT || !/^https?:\/\//.test(ENDPOINT)) {
    log('no valid endpoint configured');
    process.exit(2);
  }
  if (typeof fetch !== 'function') {
    log('Node.js 18 or newer is required (global fetch missing)');
    process.exit(2);
  }
  debug('bridging stdio to', ENDPOINT);

  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      handleLine(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
    }
  });
  process.stdin.on('end', async () => {
    if (buffer.trim()) handleLine(buffer);
    buffer = '';
    while (inflight.size) await Promise.all([...inflight]);
    process.exit(0);
  });
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

main();
