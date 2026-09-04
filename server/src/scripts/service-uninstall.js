// Removes the FinaxisLOS Windows service.
// Run from an ADMINISTRATOR terminal:  node src/scripts/service-uninstall.js
import pkg from 'node-windows';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const { Service } = pkg;
const __dirname = dirname(fileURLToPath(import.meta.url));

const svc = new Service({
  name: 'FinaxisLOS',
  script: join(__dirname, '..', 'index.js'),
});

svc.on('uninstall', () => console.log('FinaxisLOS service uninstalled.'));
svc.on('error', (e) => console.error('Service error:', e));
svc.uninstall();
