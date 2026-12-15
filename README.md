# sophia lino — portfólio

Vite + React 19 + TypeScript. Site estático, deploy automático no Fly.io a cada push na `main`.

## Rodar

```bash
npm install
npm run dev        # http://localhost:5173  (modo edição: /admin)
npm run build      # gera dist/
npm run typecheck
```

## Fotos e cartazes: modo edição (`/admin`)

As pilhas de **fotografia** e **design** são editadas no próprio site, em
`https://portifolio-soph.fly.dev/admin` (não tem link no site). Entra com Google e dá pra:
criar/renomear/reordenar/apagar pilhas, arrastar fotos pra dentro, escrever legendas, mudar a
ordem arrastando (no celular, pelas setas ← →) e remover. **[ver no site]** mostra as páginas
de verdade com o rascunho; **publicar** grava tudo num commit só na `main` e o GitHub Actions
publica o site em ~2–3 min.

- A foto é reduzida no navegador antes de subir (máx. 2000px, WebP), então pode subir o arquivo
  direto da câmera. HEIC do iPhone só funciona no Safari; nos outros, exporte em JPEG.
- Login: Google via Firebase (`src/editor/config.ts`). Quem pode entrar e quem grava no
  repositório é decidido pelo worker em `cms-auth/` (Cloudflare), que usa um GitHub App:
  o secret `ALLOWED_EMAILS` do worker (lista separada por vírgula; não fica no repositório,
  que é público). Para mudar quem entra: `cd cms-auth && npx wrangler secret put ALLOWED_EMAILS`
  e cole a lista nova. O efeito é imediato.

Arquivos:

```
content/fotografia.json    pilhas de fotos (nome pt/en, 4 por linha?, fotos + banda/local)
content/design.json        pilhas de cartazes (nome pt/en, cartazes + título/evento/descrição)
public/images/uploads/     imagens enviadas pelo modo edição
src/content.ts             formato dos JSONs e montagem das pilhas
src/editor/                modo edição (carregado só em /admin)
cms-auth/                  worker do login (Cloudflare)
```

## Estrutura

```
public/
  favicon.svg
  brand/doodle.png          doodle branco (home, sobre mim)
  images/…                  fotos e cartazes (uploads/ = enviados pelo modo edição)
content/                    pilhas (editadas em /admin)
src/
  App.tsx                   rotas por hash + idioma [pt / en]
  content.ts                pilhas a partir de content/
  portfolioContent.ts       textos (pt/en)
  editor/                   modo edição
  index.css                 estilos
  components/
    TopNavigation.tsx       menu + seletor de idioma
    HomeCanvas.tsx          doodle + emaranhado de cabos P10
    PhotographyGallery.tsx  pilhas de fotos → grid
    CommunicationPage.tsx   duas colunas
    DesignPage.tsx          pilhas de cartazes que se espalham, arrastáveis
    ContactPage.tsx         credencial de imprensa + copiar e-mail
    AboutPage.tsx           retrato + bio
    CursorTooltip.tsx       caixinha que segue o cursor
```

## Rotas

| Hash            | Página       |
| --------------- | ------------ |
| (vazio)         | home         |
| `#/fotografia`  | fotografia   |
| `#/comunicacao` | comunicação  |
| `#/design`      | design       |
| `#/contato`     | contato      |
| `#/sobre`       | sobre mim    |
| `/admin`        | modo edição  |
