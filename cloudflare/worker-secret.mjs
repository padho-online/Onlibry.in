#!/usr/bin/env node
// Shared Cloudflare Worker secret helpers for the rotation runbook.
//
// Values are generated in memory, never printed, and mirrored into a
// CurrentUser DPAPI store under %LOCALAPPDATA%\Onlibry\WorkerCredentials so the
// owner can recover them on this machine. Nothing here is committed or logged.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ACCOUNT = 'a0e2edd139e0eeab58b621aaf7d60c3b';
export const CALLER = 'onlibry-web';
export const STORE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'Onlibry', 'WorkerCredentials',
);

export function accountToken() {
  const config = path.join(process.env.APPDATA, 'xdg.config', '.wrangler', 'config', 'default.toml');
  const text = fs.readFileSync(config, 'utf8');
  const found = text.match(/oauth_token\s*=\s*"([^"]+)"/);
  if (!found) throw new Error('No authenticated Wrangler OAuth token is available');
  return found[1];
}

export async function putSecret(worker, name, value, token) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${worker}/secrets`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token || accountToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, text: value, type: 'secret_text' }),
    });
  const body = await response.json();
  if (!response.ok || !body.success) {
    throw new Error(`Binding update failed for ${worker}/${name}: HTTP ${response.status} ${body.errors?.[0]?.code || ''}`);
  }
  return response.status;
}

export function storeSecret(label, value, suffix = '20261210') {
  fs.mkdirSync(STORE, { recursive: true });
  const target = path.join(STORE, `${label}-${suffix}.dpapi`);
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$s = ConvertTo-SecureString $env:ONLIBRY_SECRET -AsPlainText -Force; ' +
    '$s | ConvertFrom-SecureString | Set-Content -LiteralPath $env:ONLIBRY_TARGET -Encoding ascii'],
  { env: { ...process.env, ONLIBRY_SECRET: value, ONLIBRY_TARGET: target }, stdio: 'pipe' });
  return target;
}
