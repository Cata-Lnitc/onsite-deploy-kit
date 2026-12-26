import { serve } from './server.ts';
const [action, expected, token] = process.argv.slice(2);
if (!expected || !token || !['deploy', 'start'].includes(action ?? '')) throw new Error('Use the toolkit entry point');
await serve(action === 'deploy', expected, token);
