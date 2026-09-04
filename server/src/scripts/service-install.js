// Installs the app as an auto-starting Windows service using node-windows.
// Run from an ADMINISTRATOR terminal:  node src/scripts/service-install.js
// Uninstall with:                      node src/scripts/service-uninstall.js
//
// The service runs server/src/index.js, which serves both the API and the
// built React app on PORT (default 4000). Configure PORT/AUTH_SECRET in server/.env.
import pkg from 'node-windows';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const { Service } = pkg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const script = join(__dirname, '..', 'index.js');

const svc = new Service({
  name: 'FinaxisLOS',
  description: 'Finaxis Working Capital Loan Case Management System',
  script,
  nodeOptions: [],
  env: [{ name: 'NODE_ENV', value: 'production' }],
  wait: 2,
  grow: 0.5,
});

svc.on('install', () => {
  console.log('Service installed. Starting…');
  svc.start();
});
svc.on('alreadyinstalled', () => console.log('Service is already installed.'));
svc.on('start', () => console.log('FinaxisLOS service started. App is now running and will auto-start on boot.'));
svc.on('error', (e) => console.error('Service error:', e));

svc.install();
