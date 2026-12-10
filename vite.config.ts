import { defineConfig } from 'vite';
import { landmarkApi } from './dev/landmark-api.ts';
import { quitApi } from './dev/quit-api.ts';

export default defineConfig({
  // Relative asset paths, so the same build works at github.io/anatomy-trainer/ or from a folder.
  base: './',
  plugins: [landmarkApi(), quitApi()],
});
