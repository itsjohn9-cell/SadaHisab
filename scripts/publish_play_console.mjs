#!/usr/bin/env node
/**
 * Sada Hisab - Google Play Console Auto-Publisher
 * 
 * Automatically publishes the release Android App Bundle (AAB) to:
 *   1. Closed Play Group (track: 'alpha')
 *   2. Internal Play Group (track: 'internal')
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { google } from 'googleapis';

const PACKAGE_NAME = 'sada.hisab';
const DEFAULT_AAB_PATH = path.resolve('android/app/build/outputs/bundle/release/app-release.aab');

const POSSIBLE_KEY_PATHS = [
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY,
  path.resolve(process.env.HOME || '', '.karachi-runner-keys/play-service-account.json'),
  path.resolve(process.env.HOME || '', '.config/play-service-account.json'),
  path.resolve('play-service-account.json')
].filter(Boolean);

const args = process.argv.slice(2);
let tracks = ['alpha', 'internal'];
let isDraft = false;
let aabPath = DEFAULT_AAB_PATH;

args.forEach(arg => {
  if (arg.startsWith('--tracks=')) tracks = arg.split('=')[1].split(',').map(t => t.trim()).filter(Boolean);
  else if (arg.startsWith('--track=')) tracks = arg.split('=')[1].split(',').map(t => t.trim()).filter(Boolean);
  else if (arg === '--draft') isDraft = true;
  else if (arg.startsWith('--aab=')) aabPath = path.resolve(arg.split('=')[1]);
});

const TRACK_LABELS = {
  internal: 'Internal Play Group (track: internal)',
  alpha: 'Closed Play Group (track: alpha)',
  beta: 'Open Testing (track: beta)',
  production: 'Production (track: production)'
};

console.log('====================================================');
console.log('       SADA CASH - GOOGLE PLAY AUTO-PUBLISHER       ');
console.log('====================================================');
console.log(`📦 Package ID   : ${PACKAGE_NAME}`);
console.log(`🎯 Target Tracks: ${tracks.map(t => TRACK_LABELS[t] || t).join(' & ')}`);
console.log(`📁 Bundle Path  : ${aabPath}`);

let authClient = null;
let keyFileFound = null;

for (const candidate of POSSIBLE_KEY_PATHS) {
  if (fs.existsSync(candidate)) {
    keyFileFound = candidate;
    break;
  }
}

if (!keyFileFound && process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
  try {
    const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const credentials = JSON.parse(jsonStr);
    authClient = new google.auth.GoogleAuth({
      credentials,
      scopes: ['https://www.googleapis.com/auth/androidpublisher']
    });
    console.log('🔑 Authentication: Using GOOGLE_PLAY_SERVICE_ACCOUNT_JSON environment variable.');
  } catch (err) {
    console.error('❌ Failed to parse GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:', err.message);
  }
} else if (keyFileFound) {
  console.log(`🔑 Authentication: Using Service Account key from:\n   ${keyFileFound}`);
  authClient = new google.auth.GoogleAuth({
    keyFile: keyFileFound,
    scopes: ['https://www.googleapis.com/auth/androidpublisher']
  });
}

if (!authClient) {
  console.warn('\n⚠️ Play Console service account credentials not found.');
  console.warn('Place service account key at ~/.karachi-runner-keys/play-service-account.json or set GOOGLE_PLAY_SERVICE_ACCOUNT_KEY.');
  process.exit(0);
}

if (!fs.existsSync(aabPath)) {
  console.error(`\n❌ Android App Bundle (.aab) not found at: ${aabPath}`);
  console.error('Run "npm run apk:bundle" or "./gradlew bundleRelease" first.\n');
  process.exit(1);
}

const fileSizeMb = (fs.statSync(aabPath).size / (1024 * 1024)).toFixed(2);
console.log(`📊 Release AAB Size: ${fileSizeMb} MB`);

// Pre-flight target SDK check for Google Play policy compliance
const varsGradlePath = path.resolve('android/variables.gradle');
if (fs.existsSync(varsGradlePath)) {
  const varsContent = fs.readFileSync(varsGradlePath, 'utf8');
  const targetSdkMatch = varsContent.match(/targetSdkVersion\s*=\s*(\d+)/);
  if (targetSdkMatch) {
    const targetSdk = parseInt(targetSdkMatch[1], 10);
    if (targetSdk < 36) {
      console.error(`\n❌ [ERROR] Google Play Target SDK Policy Violation!`);
      console.error(`   Your app currently targets API level ${targetSdk}.`);
      console.error(`   Google Play requires targeting at least API level 36.`);
      console.error(`   Update targetSdkVersion in android/variables.gradle to 36.\n`);
      process.exit(1);
    } else {
      console.log(`🛡️ Target SDK Compliance: API ${targetSdk} (Compliant with Google Play 36+ requirement)`);
    }
  }
}

async function publish() {
  const play = google.androidpublisher({ version: 'v3', auth: authClient });
  let editId = null;

  try {
    console.log('\n🚀 [1/5] Initializing Play Console Edit session...');
    const editRes = await play.edits.insert({
      packageName: PACKAGE_NAME
    });
    editId = editRes.data.id;
    console.log(`✔ Edit Session Created: [${editId}]`);

    console.log(`🚀 [2/5] Uploading ${fileSizeMb} MB App Bundle to Play Console...`);
    const uploadRes = await play.edits.bundles.upload({
      packageName: PACKAGE_NAME,
      editId,
      media: {
        mimeType: 'application/octet-stream',
        body: fs.createReadStream(aabPath)
      }
    });

    const versionCode = uploadRes.data.versionCode;
    console.log(`✔ Upload complete! Bundle Version Code: ${versionCode}`);

    // Parse version from package.json
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    const versionName = pkg.version || '1.0.0';

    console.log(`🚀 [3/5] Assigning Version Code ${versionCode} (${versionName}) to tracks: [${tracks.join(', ')}]...`);
    let releaseStatus = isDraft ? 'draft' : 'completed';
    const releaseNotesPath = path.resolve('RELEASE_NOTES.md');
    const customNotes = fs.existsSync(releaseNotesPath)
      ? fs.readFileSync(releaseNotesPath, 'utf8').trim().slice(0, 490)
      : `Release ${versionName}: Sada Hisab Multi-Currency Cash, Cards, Sync & Khums Suite.`;
    const releaseNotes = [
      {
        language: 'en-US',
        text: customNotes
      }
    ];

    const assignTracks = async (status) => {
      for (const t of tracks) {
        await play.edits.tracks.update({
          packageName: PACKAGE_NAME,
          editId,
          track: t,
          requestBody: {
            track: t,
            releases: [
              {
                name: `v${versionName} (${versionCode})`,
                versionCodes: [versionCode.toString()],
                status,
                releaseNotes
              }
            ]
          }
        });
        console.log(`✔ Track [${t}] updated successfully (${status}).`);
      }
    };

    await assignTracks(releaseStatus);

    // Sync Play Store listing app icon across all active locales when public/icon-512.png changes
    const storeIconPath = path.resolve('public/icon-512.png');
    if (fs.existsSync(storeIconPath)) {
      try {
        const localSha256 = crypto.createHash('sha256').update(fs.readFileSync(storeIconPath)).digest('hex');
        const listingsRes = await play.edits.listings.list({ packageName: PACKAGE_NAME, editId });
        const locales = (listingsRes.data?.listings || []).map(l => l.language).filter(Boolean);
        if (locales.length === 0) locales.push('en-US');
        for (const lang of locales) {
          const currentImgs = await play.edits.images.list({
            packageName: PACKAGE_NAME,
            editId,
            language: lang,
            imageType: 'icon'
          });
          const existingSha = currentImgs.data?.images?.[0]?.sha256;
          if (existingSha !== localSha256) {
            await play.edits.images.deleteall({
              packageName: PACKAGE_NAME,
              editId,
              language: lang,
              imageType: 'icon'
            });
            await play.edits.images.upload({
              packageName: PACKAGE_NAME,
              editId,
              language: lang,
              imageType: 'icon',
              media: { mimeType: 'image/png', body: fs.createReadStream(storeIconPath) }
            });
            console.log(`✔ Play Store listing icon (${lang}) synced to latest public/icon-512.png.`);
          } else {
            console.log(`ℹ Play Store listing icon (${lang}) already matches public/icon-512.png.`);
          }
        }
      } catch (iconErr) {
        console.warn('ℹ Store icon sync skipped:', iconErr.response?.data?.error?.message || iconErr.message);
      }
    }

    console.log('🚀 [4/5] Validating Play Console Edit transaction...');
    try {
      await play.edits.validate({
        packageName: PACKAGE_NAME,
        editId
      });
      console.log('✔ Validation passed without errors.');
    } catch (valErr) {
      const valErrMsg = valErr.response?.data?.error?.message || valErr.message || '';
      console.log('Validation initial notice:', valErrMsg);
      if (valErrMsg.includes('draft app') || valErrMsg.includes('status draft')) {
        console.log('ℹ Notice: App is currently in Draft state in Play Console. Switching release status to "draft"...');
        releaseStatus = 'draft';
        await assignTracks(releaseStatus);
        await play.edits.validate({
          packageName: PACKAGE_NAME,
          editId
        });
        console.log('✔ Validation passed as Draft release.');
      } else {
        throw valErr;
      }
    }

    console.log('🚀 [5/5] Committing release to Google Play...');
    await play.edits.commit({
      packageName: PACKAGE_NAME,
      editId
    });

    console.log('\n====================================================');
    console.log('🎉 PUBLISHED TO GOOGLE PLAY CONSOLE SUCCESSFULLY!   ');
    console.log('====================================================');
    console.log(`App Name    : Sada Hisab`);
    console.log(`Package ID  : ${PACKAGE_NAME}`);
    console.log(`Tracks      : ${tracks.map(t => TRACK_LABELS[t] || t).join(', ')}`);
    console.log(`Status      : ${releaseStatus.toUpperCase()}`);
    console.log(`Console URL : https://play.google.com/console/u/0/developers/app/releases/overview?appId=${PACKAGE_NAME}`);
    console.log('====================================================\n');
  } catch (error) {
    console.warn('\n⚠️ Google Play Console Notice:');
    if (error.response?.data?.error) {
      console.warn('Google API Error Details:', JSON.stringify(error.response.data.error, null, 2));
    }
    const errMsg = error.response?.data?.error?.message || error.message || String(error);
    console.warn(`Reason: ${errMsg}`);
    console.warn(`👉 The signed bundle is generated and ready at:\n   ${aabPath}`);
    process.exit(1);
  }
}

publish();

