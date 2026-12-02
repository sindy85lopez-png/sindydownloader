---
title: Sindy Cobalt API
emoji: 📥
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Backend propio de Cobalt (gratis) para Sindy Downloader

Las instancias públicas de Cobalt (`api.cobalt.tools`, etc.) bloquean apps externas con verificación anti-bot (Turnstile) y los directorios públicos abiertos fueron restringidos por abuso. Por eso, la forma gratuita y estable de usar Cobalt en **Sindy Downloader** es levantar tu propia instancia privada con esta carpeta.

## Opción 1: Render (gratis, sin tarjeta de crédito)

Este repositorio ya incluye [`render.yaml`](../render.yaml) en la raíz para desplegar Cobalt con un par de clics:

### Opción A — Blueprint automático (más fácil)
1. Entra a [dashboard.render.com](https://dashboard.render.com/) con tu cuenta (puedes iniciar sesión con GitHub).
2. Ve a **New + -> Blueprint** y conecta el repositorio `sindy85lopez-png/sindydownloader`.
3. Render detectará `render.yaml` (`sindy-cobalt-api`, plan `free`, Docker en `cobalt-backend/`) y lo desplegará automáticamente.

### Opción B — Web Service manual
1. Ve a **New + -> Web Service** y conecta `sindy85lopez-png/sindydownloader`.
2. Configura:
   - **Language / Runtime**: `Docker`
   - **Root Directory**: `cobalt-backend`
   - **Instance Type**: `Free`
3. Haz clic en **Deploy Web Service**.

### Seguridad opcional (recomendado si la web es pública)
En Render -> tu servicio -> **Environment**, puedes agregar:
- `COBALT_API_KEY`: un UUID v4 cualquiera (ej. generado con `node -e "console.log(crypto.randomUUID())"`). Con esto solo quienes tengan esa clave podrán usar tu servidor.
- `COOKIES_JSON`: contenido JSON de una sola línea con tus cookies de Instagram (ver `cookies.example.json`) si quieres habilitar **Estados de Instagram** (`/stories/...`).

> **Nota sobre Render Free:** Si nadie usa la API durante 15 minutos, Render la suspende; la próxima descarga tarda ~30–50 segundos en despertar el contenedor.

---

## Opción 2: Hugging Face Spaces (gratis, sin tarjeta de crédito)

1. Crea una cuenta gratuita en [huggingface.co](https://huggingface.co/).
2. Ve a **Spaces -> Create new Space**:
   - **Space name**: por ejemplo `sindy-cobalt`
   - **Space SDK**: **Docker** -> **Blank**
   - **Visibility**: **Public** (protege el acceso con el Secret `COBALT_API_KEY`).
3. Sube dentro del Space los archivos `Dockerfile`, `entrypoint.sh` y `README.md` de esta carpeta `cobalt-backend/`.
4. En **Settings -> Variables and secrets** del Space, agrega el Secret `COBALT_API_KEY` (UUID v4).
5. Tu URL quedará como `https://<tu-usuario>-sindy-cobalt.hf.space`.

---

## Opción 3: Docker local o VPS

```bash
cd cobalt-backend
docker compose up -d
```

Luego configura la URL (`https://tu-servicio.onrender.com`, `https://usuario-space.hf.space` o `http://localhost:9000`) desde **⚙️ Configurar API** en la app o en `config.js`.
