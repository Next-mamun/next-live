# Next Control Console (Standalone Admin Panel)

This folder is a completely standalone admin panel for managing both the **Next website** and **Android app** live without rebuilding APKs or redeploying the main website.

## How to Deploy on Vercel (2 minutes)

1. Push this repository to GitHub.
2. In Vercel, click **Add New → Project** and import the same repository.
3. Under **Root Directory**, click **Edit** and select **`admin-panel`**.
4. Framework Preset will auto-detect **Vite**.
5. **No secret environment variables are required.** Click **Deploy**.
6. Once deployed, attach your custom subdomain (e.g. `admin.yourdomain.com`) under **Settings → Domains**.
7. Add your Vercel admin domain (e.g. `next-admin.vercel.app` or `admin.yourdomain.com`) to **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works.

## Keeping It Private vs Public

- Editing and publishing live settings ALWAYS requires verified Google Sign-In matching the owner (`nextstudyappme@gmail.com`) or a member added under **Team & Status**.
- To lock even the login page from the public internet, enable **Vercel Deployment Protection (Password Protection)** on the `admin-panel` Vercel project.
- Publicly readable configuration lives at `/app_config/live` in Firestore and contains **zero** server secrets. Keep `NEXT_INTEGRITY_SECRET`, `GEMINI_API_KEY`, `NEXT_SSO_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY` exclusively in the **main website's** Vercel environment variables.
