/**
 * Edit mode (/admin) settings. These values are public: the Firebase web
 * config identifies the project, and the worker URL is where the site sends
 * its edits. Who may edit is decided by the worker (ALLOWED_EMAILS in
 * cms-auth/wrangler.toml), never here.
 */
export const editorConfig = {
  /** URL printed by `cd cms-auth && npx wrangler deploy` */
  apiBase: "https://sophia-cms-auth.arthur-cvnha.workers.dev",
  repo: "arthcc/portifolio-soph",
  branch: "main",
  /** Firebase console → Project settings → Your apps → Web app */
  firebase: {
    apiKey: "AIzaSyA-1kjeU2PFVVUPrP7Fl4OWqUHEgpJbAm0",
    authDomain: "sophia-lino-portfolio.firebaseapp.com",
    projectId: "sophia-lino-portfolio",
  },
}

export const isEditorConfigured = () =>
  Boolean(editorConfig.apiBase && editorConfig.firebase.apiKey && editorConfig.firebase.projectId)
