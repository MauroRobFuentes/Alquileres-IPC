# Alquileres IPC

App de escritorio para Windows para gestionar alquileres de locales comerciales con aumentos por IPC (INDEC).

- Aumentos calculados con los índices oficiales del IPC Nivel General Nacional (serie `148.3_INIVELNAL_DICI_M_26` de datos.gob.ar, con respaldo en la serie publicada por el INDEC).
- Inquilinos, cobros por mes, facturas, contratos adjuntos, renovaciones y rescisiones.
- Avisos de Windows, resumen de ingresos, copia mensual por Gmail y copias diarias locales.

## Qué hay en este repositorio

Solo el código del programa. **No contiene datos**: los inquilinos, cobros, facturas, contratos y la configuración de cada computadora se guardan en `%APPDATA%\Alquileres IPC\` y nunca se suben acá.

| Ruta | Contenido |
|---|---|
| `main.js` | Proceso principal: archivos, IPC, avisos, segundo plano, copias y mail |
| `preload.js` | Puente seguro entre la interfaz y el proceso principal (`window.api`) |
| `renderer/` | Interfaz: `index.html` (estructura y estilos), `app.js` (lógica), `ipc-base.js` (serie IPC incluida) y fuentes |
| `assets/` | Íconos |
| `vendor/mail.js` | nodemailer + fflate empaquetados (se regenera con `npm run build:vendor`) |
| `vendor-src/` | Origen de `vendor/mail.js` |

## Instalar o actualizar en la computadora

El programa base (`Alquileres IPC.exe` y sus archivos de Electron 45.3.1) va en una carpeta, por ejemplo `Escritorio\Alquileres`. El código de este repositorio va en `Escritorio\Alquileres\resources\app\`:

1. Cerrá la app por completo: clic derecho en el ícono junto al reloj › Salir.
2. Copiá `main.js`, `preload.js`, `package.json`, `renderer/`, `assets/` y `vendor/` a `resources\app\` (reemplazando lo que haya).
3. Volvé a abrir `Alquileres IPC.exe`.

## Versiones listas para instalar

Cada vez que se sube una etiqueta de versión (por ejemplo `v1.3.0`), GitHub arma solo el programa para Windows (ver `.github/workflows/armar-windows.yml`) y lo publica en **Releases**:

- `Alquileres-IPC-instalador-X.Y.Z.exe`: instalador normal de Windows, con ícono propio y accesos directos en el Escritorio y el menú Inicio. Se instala para el usuario actual (no pide permisos de administrador).
- `Alquileres-IPC-portable-X.Y.Z.zip`: la misma app sin instalar, para descomprimir en cualquier carpeta.

El armado también se puede lanzar a mano desde la pestaña **Actions › Armar programa para Windows › Run workflow**; en ese caso los archivos quedan para descargar en la ejecución durante 30 días.

Para publicar una versión nueva: cambiar `version` en `package.json` y hacer commit; después, en GitHub, **Releases › Draft a new release**, escribir la etiqueta (por ejemplo `v1.3.1`), tocar **Publish release** y esperar unos 10 minutos a que el armado adjunte el instalador y el zip.

**Actualización automática:** la versión instalada revisa estas Releases al abrirse y cada 6 horas. Si encuentra una más nueva (según `latest.yml`, que el armado adjunta), la descarga en segundo plano y muestra "Actualizar ahora". La etiqueta tiene que coincidir con la versión de `package.json` (`v1.4.0` ↔ `1.4.0`). La versión portable (.zip) solo avisa y lleva a la página de descarga. El repositorio tiene que ser público para que la app pueda ver las versiones.

### Pasar de la carpeta del Escritorio al programa instalado

Los datos están en `%APPDATA%\Alquileres IPC` y los usan las dos versiones, así que no se pierde nada:

1. Cerrá la app por completo (clic derecho en el ícono junto al reloj › Salir).
2. Ejecutá el instalador y abrí la app desde el acceso directo nuevo.
3. Comprobá que estén tus inquilinos y borrá la carpeta vieja del Escritorio.

## Armar el programa completo desde cero

Requiere Node.js 20 o superior.

```bash
npm install
npm run build:vendor   # solo si cambian nodemailer o fflate
npm run build:win      # genera dist/Alquileres IPC-win32-x64
```

Para probarlo en modo desarrollo: `npm start`.
