import { defineConfig } from 'vite';
import { landmarkApi } from './dev/landmark-api.ts';
import { quitApi } from './dev/quit-api.ts';

export default defineConfig({
  plugins: [landmarkApi(), quitApi()],
});
