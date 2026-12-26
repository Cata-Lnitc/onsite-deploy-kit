import { windows } from './windows.ts';
import { unixAdapter } from './unix.ts';

export function hostAdapter(platform: NodeJS.Platform) {
  if (platform === 'win32') return windows;
  if (platform === 'linux' || platform === 'darwin') return unixAdapter(platform);
  throw new Error('Unsupported host / 不支持的主机平台');
}
