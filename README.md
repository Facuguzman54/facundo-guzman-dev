# Facu — Web Personal 3D

Web personal interactiva en 3D con **Vite + TypeScript + Three.js + Tailwind CSS**, optimizada para escritorio y móviles, lista para publicar en **Vercel** con persistencia de puntajes en JSON (sin base de datos).

## Desarrollo local

```bash
npm install
npm run dev
```

En modo desarrollo, Vite levanta un endpoint local `GET/POST /api/scores` que lee y escribe directamente en `data/scores.json`.

## Build de producción

```bash
npm run build
npm run preview
```

## Deploy en Vercel + Ranking JSON persistente

1. Subí el proyecto a GitHub e importalo en [Vercel](https://vercel.com) (detecta Vite automáticamente y despliega `api/scores.ts` como serverless function).
2. Para persistir los puntajes entre deploys sin base de datos:
   - Creá una cuenta gratuita en [JSONBin.io](https://jsonbin.io) y un Bin nuevo con contenido inicial `[]`.
   - En Vercel → **Settings → Environment Variables**, agregá:
     - `JSONBIN_BIN_ID` = ID del bin
     - `JSONBIN_API_KEY` = tu Master Key o Access Key
   - Re-deployá. Si no configurás las variables, la API usa un fallback en memoria/temporal y el navegador guarda un respaldo en `localStorage`.

## Editar textos / copy

Todo el texto de la app está centralizado en `src/config/copy.ts`.

## Controles

- **Escritorio:** `WASD` / Flechas para manejar, `ESPACIO` saltar, `SHIFT` turbo, `R` reset, `T` día/atardecer, `M` sonido.
- **Móvil:** Joystick izquierdo + botones multitouch (`GAS`, `REV`, `SALTO`).
