// A2 - run after `npx cap add android` / `npx cap sync android` (build_apk.bat does it for you).
// 1. Lets the app call the laptop's http:// address (Android blocks plain http by default).
// 2. Replaces Capacitor's default icons and splash with ProofGraph's (resources/android/res).
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

if (!existsSync(manifest)) {
  console.error('android/ is missing. Run: npx cap add android');
  process.exit(1);
}

let xml = readFileSync(manifest, 'utf8');
if (!xml.includes('android:usesCleartextTraffic')) {
  xml = xml.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
  writeFileSync(manifest, xml);
  console.log('Manifest: allowed http:// calls to the ProofGraph server');
} else {
  console.log('Manifest: http:// already allowed');
}

cpSync(join(root, 'resources', 'android', 'res'), join(root, 'android', 'app', 'src', 'main', 'res'), { recursive: true });
console.log('Icons and splash screen: ProofGraph');
