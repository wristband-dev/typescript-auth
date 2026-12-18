import typescript from '@rollup/plugin-typescript';
import { dts } from 'rollup-plugin-dts';

// The SDK has no runtime dependencies. Node built-ins are only referenced as types.
const external = [/^node:/];

export default [
  {
    input: 'src/index.ts',
    output: [
      { file: 'dist/index.js', format: 'es', sourcemap: true },
      { file: 'dist/index.cjs', format: 'cjs', exports: 'named', sourcemap: true },
    ],
    external,
    plugins: [typescript({ tsconfig: './tsconfig.build.json', declaration: false, noEmitOnError: true })],
  },
  {
    input: 'src/index.ts',
    output: [
      { file: 'dist/index.d.ts', format: 'es' },
      { file: 'dist/index.d.cts', format: 'es' },
    ],
    external,
    plugins: [dts({ tsconfig: './tsconfig.build.json' })],
  },
];
