import { defineConfig } from 'vitest/config';

// The physics and bake tests solve whole planets; give them room on a slow or busy machine.
export default defineConfig({ test: { testTimeout: 30000 } });
