// Run node tests/editor/serve.mjs and open /tests/editor/editor-e2e.html on the printed URL.
import { createServer } from 'vite';
process.env.VITE_APP_ENV = 'local-emulator';
process.env.VITE_USE_FIREBASE_EMULATOR = 'true';
const server = await createServer({
  mode: 'local-emulator',
  server: { host: '127.0.0.1', port: 4195, strictPort: true },
  cacheDir: '.local/editor-vite',
  plugins: [{
    name: 'editor-auth-fixture',
    enforce: 'pre',
    transform(_, id) {
      // Signed in for theme selection, no UID for remote data access.
      if (id.endsWith('/src/context/AuthContext.jsx')) {
        return 'export const useAuth = () => ({ currentUser: {} }); export const AuthProvider = ({ children }) => children;';
      }
    }
  }]
});
await server.listen();
server.printUrls();
