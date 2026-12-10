import { defineConfig } from 'vite';
import { landmarkApi } from './dev/landmark-api.ts';

export default defineConfig({
  plugins: [landmarkApi()],
});
