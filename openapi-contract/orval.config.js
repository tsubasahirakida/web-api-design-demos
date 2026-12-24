import { defineConfig } from 'orval'

// target を書かず schemas だけを指定すると、型だけが作られる
// clean は schemas のフォルダの中身をすべて消す。生成専用のフォルダを指定する
export default defineConfig({
  api: {
    input: './openapi.yaml',
    output: { schemas: './src/generated', clean: true },
  },
})
