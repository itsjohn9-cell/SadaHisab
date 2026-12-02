import { db } from '../db/db';

export interface GDriveBackupFile {
  id: string;
  name: string;
  createdTime: string;
  size?: string;
}

declare global {
  interface Window {
    google?: any;
  }
}

/**
 * Loads the Google Identity Services script dynamically if not present
 */
export async function loadGsiScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;

  return new Promise((resolve, reject) => {
    const existing = document.getElementById('google-gis-script');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Failed to load Google GIS script')));
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-gis-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google GIS script'));
    document.head.appendChild(script);
  });
}

const GDRIVE_AUTO_BACKUP_KEY = 'sada_gdrive_auto_backup_v1';
let cachedDriveToken: { token: string; expiresAt: number } | null = null;

export function getCachedGDriveAccessToken(): string | null {
  if (cachedDriveToken && Date.now() < cachedDriveToken.expiresAt - 60_000) {
    return cachedDriveToken.token;
  }
  return null;
}

export function getGDriveAutoBackupEnabled(): boolean {
  try {
    return localStorage.getItem(GDRIVE_AUTO_BACKUP_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setGDriveAutoBackupEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(GDRIVE_AUTO_BACKUP_KEY, enabled ? 'true' : 'false');
  } catch {}
}

/**
 * Requests an OAuth2 access token for Google Drive (drive.file scope)
 */
export async function requestGDriveToken(clientId: string): Promise<string> {
  await loadGsiScript();

  return new Promise((resolve, reject) => {
    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (response: any) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
          } else if (response.access_token) {
            const expiresInSec = Number(response.expires_in || 3600);
            cachedDriveToken = {
              token: response.access_token,
              expiresAt: Date.now() + expiresInSec * 1000
            };
            resolve(response.access_token);
          } else {
            reject(new Error('No access token received from Google Auth.'));
          }
        },
      });

      client.requestAccessToken();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Finds or creates the "SadaCash_Backups" folder in Google Drive
 */
async function getOrCreateBackupFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent("name = 'SadaCash_Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id, name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const data = await res.json();
  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  // Create folder
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'SadaCash_Backups',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  const folder = await createRes.json();
  return folder.id;
}

/**
 * Uploads a local JSON or encrypted database backup directly to Google Drive
 */
export async function uploadBackupToGDrive(
  accessToken: string,
  backupContent: string,
  fileName?: string
): Promise<{ success: boolean; fileId?: string; fileName?: string; error?: string }> {
  try {
    const folderId = await getOrCreateBackupFolder(accessToken);
    const dateStr = new Date().toISOString().replace(/[:.]/g, '-');
    const targetName = fileName || `sada_hisab_backup_${dateStr}.json`;

    const metadata = {
      name: targetName,
      parents: [folderId],
      mimeType: 'application/json',
    };

    const boundary = '-------314159265358979323846';
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      backupContent +
      closeDelimiter;

    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartRequestBody,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Google Drive API error: ${err}`);
    }

    const file = await res.json();
    return { success: true, fileId: file.id, fileName: targetName };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to upload backup to Google Drive' };
  }
}

/**
 * Lists backups in the "SadaCash_Backups" folder
 */
export async function listGDriveBackups(accessToken: string): Promise<GDriveBackupFile[]> {
  try {
    const folderId = await getOrCreateBackupFolder(accessToken);
    const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id, name, createdTime, size)&orderBy=createdTime desc`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!res.ok) return [];
    const data = await res.json();
    return data.files || [];
  } catch {
    return [];
  }
}

/**
 * Downloads a backup file's content from Google Drive by fileId
 */
export async function downloadGDriveBackup(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throw new Error('Failed to download backup from Google Drive.');
  }

  return await res.text();
}

const GDRIVE_CLIENT_ID_KEY = 'gdrive_client_id';
let cachedSheetsToken: { token: string; expiresAt: number } | null = null;

export function getSavedGoogleOAuthClientId(): string {
  try {
    const saved = localStorage.getItem(GDRIVE_CLIENT_ID_KEY) || '';
    if (saved.trim()) return saved.trim();
  } catch {}
  return ((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID as string) || '';
}

export function saveGoogleOAuthClientId(clientId: string): void {
  try {
    if (clientId.trim()) {
      localStorage.setItem(GDRIVE_CLIENT_ID_KEY, clientId.trim());
    }
  } catch {}
}

export function getCachedSheetsAccessToken(): string | null {
  if (cachedSheetsToken && Date.now() < cachedSheetsToken.expiresAt - 60_000) {
    return cachedSheetsToken.token;
  }
  return null;
}

/**
 * Requests an OAuth2 access token with Google Sheets + Drive file scope via GIS.
 */
export async function requestGSheetsToken(clientId: string): Promise<string> {
  if (!clientId.trim()) {
    throw new Error('Google OAuth Client ID is required for 1-click Google Sheets sync.');
  }
  saveGoogleOAuthClientId(clientId);
  await loadGsiScript();

  return new Promise((resolve, reject) => {
    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId.trim(),
        scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',
        callback: (response: any) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
          } else if (response.access_token) {
            const expiresSec = Number(response.expires_in || 3600);
            cachedSheetsToken = {
              token: response.access_token,
              expiresAt: Date.now() + expiresSec * 1000
            };
            resolve(response.access_token);
          } else {
            reject(new Error('No access token received from Google Auth.'));
          }
        }
      });
      client.requestAccessToken();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Creates a brand-new formatted Sada Hisab Personal Ledger spreadsheet via Sheets API.
 */
export async function createSadaHisabGoogleSheet(
  accessToken: string,
  title = `Sada Hisab Personal Ledger (${new Date().toISOString().slice(0, 10)})`
): Promise<{ sheetId: string; sheetUrl: string }> {
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: {
            title: 'Transactions',
            gridProperties: { frozenRowCount: 1 },
            tabColor: { red: 0.06, green: 0.72, blue: 0.5 }
          }
        },
        {
          properties: {
            title: 'Accounts_Live',
            gridProperties: { frozenRowCount: 1 },
            tabColor: { red: 0.06, green: 0.09, blue: 0.16 }
          }
        },
        {
          properties: {
            title: 'Monthly_Summary',
            gridProperties: { frozenRowCount: 1 },
            tabColor: { red: 0.02, green: 0.37, blue: 0.27 }
          }
        }
      ]
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sheets create failed: ${errText}`);
  }
  const data = await res.json();
  return {
    sheetId: data.spreadsheetId,
    sheetUrl: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`
  };
}

/**
 * Updates Transactions, Accounts_Live, and Monthly_Summary directly via Sheets API.
 */
export async function syncTabsViaSheetsRestApi(
  accessToken: string,
  sheetId: string,
  tabs: { transactions: any[][]; accounts: any[][]; monthlySummary: any[][] }
): Promise<void> {
  const ensureTabsRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (ensureTabsRes.ok) {
    const meta = await ensureTabsRes.json();
    const existing = new Set<string>((meta.sheets || []).map((s: any) => s.properties?.title));
    const missing = ['Transactions', 'Accounts_Live', 'Monthly_Summary'].filter(t => !existing.has(t));
    if (missing.length > 0) {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          requests: missing.map(title => ({
            addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } }
          }))
        })
      });
    }
  }

  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchClear`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      ranges: ['Transactions!A:Z', 'Accounts_Live!A:Z', 'Monthly_Summary!A:Z']
    })
  });

  const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        { range: 'Transactions!A1', values: tabs.transactions },
        { range: 'Accounts_Live!A1', values: tabs.accounts },
        { range: 'Monthly_Summary!A1', values: tabs.monthlySummary }
      ]
    })
  });

  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Sheets sync failed: ${errText}`);
  }
}

/**
 * Reads values from a sheet tab directly via Google Sheets REST API.
 */
export async function pullRowsViaSheetsRestApi(
  accessToken: string,
  sheetId: string,
  tabName = 'Transactions'
): Promise<any[][]> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(`${tabName}!A1:Z5000`)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sheets read failed: ${errText}`);
  }
  const data = await res.json();
  return Array.isArray(data.values) ? data.values : [];
}
