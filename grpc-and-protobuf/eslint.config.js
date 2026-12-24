import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

// src/gen/ と src/gen-variants/ は buf generate が作るので、検査しない
export default defineConfig(
  globalIgnores(['dist/', 'src/gen/', 'src/gen-variants/']),
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      // 型の情報を使うルールのために、tsconfig.json を読ませる
      parserOptions: { projectService: true },
    },
  },
)
