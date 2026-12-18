import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { localWorkspacePlugin } from './server/vite-workspace.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), localWorkspacePlugin()],
  server: { host: 'localhost', cors: false, fs: { strict: true, deny: ['.env','.env.*','*.{crt,pem,key,p12,pfx,cer,der}','.npmrc','.yarnrc.yml','**/.git/**','**/.local-data/**','**/*.sqlite*','**/server/**'] } },
  preview: { host: 'localhost', cors: false },
})
