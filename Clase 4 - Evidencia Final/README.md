# API Estudiantes — Proyecto Integrador (Clase 4: Middlewares)

API REST con Express.js que implementa Middlewares globales y locales.

## Instalación

```bash
npm install
npm start
```

Servidor en `http://localhost:3000`.

## Modelo

```json
{
  "id": 1,
  "nombre": "Juan Pérez",
  "correo": "juan@correo.com",
  "edad": 20
}
```

## Middlewares

| Middleware | Tipo | Descripción |
|---|---|---|
| `log.middleware.js` | Global | Registra método, URL y fecha/hora de cada petición |
| `validarNombre.js` | Local | Verifica que `nombre` exista y no esté vacío |
| `validarCorreo.js` | Local | Verifica que `correo` exista y tenga formato válido |
| `validarEdad.js` | Local | Verifica que `edad` exista y sea mayor o igual a 18 |

## Endpoints

| Método | Ruta | Middlewares aplicados | Descripción |
|---|---|---|---|
| GET | /estudiantes | log | Listar estudiantes |
| POST | /estudiantes | log, validarNombre, validarCorreo, validarEdad | Registrar estudiante |
| PUT | /estudiantes/:id | log, validarNombre, validarCorreo, validarEdad | Actualizar estudiante |
| DELETE | /estudiantes/:id | log | Eliminar estudiante |

Si una validación falla, la API responde `400` con un mensaje descriptivo, por ejemplo:

```json
{ "mensaje": "Nombre requerido" }
```
