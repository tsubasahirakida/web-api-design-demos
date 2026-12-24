import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

// type-check/ は、型エラーになることを見せるファイルなので、検査しない
export default defineConfig(globalIgnores(['dist/', 'type-check/']), {
  files: ['**/*.ts'],
  extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
  languageOptions: {
    // 型の情報を使うルールのために、tsconfig.json を読ませる
    parserOptions: { projectService: true },
  },
})
