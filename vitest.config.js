import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    globals: true,
    coverage: {
      provider: 'v8',
      include: ['js/dominio.js', 'js/seguridad.js', 'js/servicios.js', 'js/db.js'],
      exclude: ['js/ui.js', 'js/seed.js']
    }
  }
});
